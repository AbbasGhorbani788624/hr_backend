import {
  extractJsonObject,
  normalizeUsage,
  parseSSE,
  requireApiKey,
} from "./shared.js";

function getChatCompletionsURL(baseURL) {
  const normalized = baseURL.replace(/\/+$/, "");
  if (normalized.endsWith("/chat/completions")) return normalized;
  if (normalized.endsWith("/v1")) return `${normalized}/chat/completions`;
  return `${normalized}/v1/chat/completions`;
}

function readToolInput(message, toolName) {
  const call = message?.tool_calls?.find(
    (item) =>
      item.type === "function" && item.function?.name === toolName,
  );
  if (!call) return null;
  if (typeof call.function.arguments === "string") {
    try {
      return JSON.parse(call.function.arguments);
    } catch {
      return null;
    }
  }
  return call.function.arguments ?? null;
}

function readText(message) {
  if (typeof message?.content === "string") return message.content;
  if (!Array.isArray(message?.content)) return "";
  return message.content
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
}

function getParts(message) {
  const parts = [];
  const text = readText(message);
  if (text) parts.push({ kind: "text", text });
  for (const call of message?.tool_calls ?? []) {
    if (call.function?.name !== "submit_content_blocks") continue;
    let args = call.function?.arguments ?? null;
    if (typeof args === "string") {
      try {
        args = JSON.parse(args);
      } catch {
        args = call.function.arguments;
      }
    }
    parts.push({
      kind: "structured_output",
      name: call.function?.name,
      arguments: args,
    });
  }
  return parts;
}

export function createOpenAICompatibleAdapter({
  id,
  defaultBaseURL,
  defaultModel,
  keyEnv,
  baseUrlEnv,
  modelEnv,
  fallbackKeyEnv,
  fallbackBaseUrlEnv,
  fallbackModelEnv,
}) {
  return {
    id,
    resolveConfig(env) {
      const apiKey = requireApiKey(
        env[keyEnv] ?? (fallbackKeyEnv ? env[fallbackKeyEnv] : undefined),
        id,
      );
      return {
        apiKey,
        baseURL:
          (env[baseUrlEnv] ?? (fallbackBaseUrlEnv ? env[fallbackBaseUrlEnv] : undefined))
            ?.trim()
            .replace(/\/+$/, "") || defaultBaseURL,
        model:
          (env[modelEnv] ?? (fallbackModelEnv ? env[fallbackModelEnv] : undefined))
            ?.trim() || defaultModel,
      };
    },
    createRequest(config, input, { stream }) {
      return {
        url: getChatCompletionsURL(config.baseURL),
        headers: {
          Authorization: `Bearer ${config.apiKey}`,
          "Content-Type": "application/json",
        },
        body: {
          model: config.model,
          max_tokens: input.maxOutputTokens,
          stream,
          ...(stream ? { stream_options: { include_usage: true } } : {}),
          messages: [
            { role: "system", content: input.systemPrompt },
            ...input.messages,
          ],
          tools: [
            {
              type: "function",
              function: {
                name: input.structuredOutput.name,
                description: input.structuredOutput.description,
                parameters: input.structuredOutput.inputSchema,
              },
            },
          ],
          tool_choice: {
            type: "function",
            function: { name: input.structuredOutput.name },
          },
        },
      };
    },
    parseResponse(body, input) {
      const choice = body?.choices?.[0];
      const message = choice?.message;
      if (!message || typeof message !== "object") {
        throw new Error("Missing assistant message.");
      }
      return {
        structuredOutput:
          readToolInput(message, input.structuredOutput.name) ??
          extractJsonObject(readText(message)),
        parts: getParts(message),
        model: typeof body.model === "string" ? body.model : undefined,
        usage: normalizeUsage(body.usage, "prompt_tokens", "completion_tokens"),
      };
    },
    async *parseStream(response, { signal } = {}) {
      const toolCalls = new Map();
      let finishReason;
      for await (const { event, data } of parseSSE(response, { signal })) {
        if (event === "stream_done") {
          yield { type: "finish", reason: finishReason ?? "done" };
          continue;
        }
        const choice = data?.choices?.[0];
        const delta = choice?.delta;
        if (typeof delta?.content === "string" && delta.content) {
          yield { type: "text_delta", text: delta.content };
        }
        for (const call of delta?.tool_calls ?? []) {
          const index = call.index ?? 0;
          const previous = toolCalls.get(index) ?? {
            callId: "",
            toolName: "",
            arguments: "",
          };
          if (typeof call.id === "string") previous.callId = call.id;
          if (typeof call.function?.name === "string") {
            previous.toolName = call.function.name;
          }
          if (typeof call.function?.arguments === "string") {
            previous.arguments += call.function.arguments;
          }
          toolCalls.set(index, previous);
        }
        if (data?.usage) {
          yield {
            type: "usage",
            usage: normalizeUsage(data.usage, "prompt_tokens", "completion_tokens"),
          };
        }
        if (choice?.finish_reason) {
          finishReason = choice.finish_reason;
        }
      }
      for (const [index, call] of toolCalls) {
        let argumentsValue = call.arguments;
        try {
          argumentsValue = JSON.parse(call.arguments);
        } catch {
          // Keep the incomplete JSON so the normalizer can report it safely.
        }
        yield {
          type: "structured_output_completed",
          index,
          callId: call.callId || undefined,
          name: call.toolName || undefined,
          arguments: argumentsValue,
        };
      }
    },
  };
}
