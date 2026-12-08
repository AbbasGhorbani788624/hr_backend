import {
  extractJsonObject,
  normalizeUsage,
  parseSSE,
  requireApiKey,
} from "./shared.js";

function getMessagesURL(baseURL) {
  const normalized = baseURL.replace(/\/+$/, "");
  if (normalized.endsWith("/messages")) return normalized;
  if (normalized.endsWith("/v1")) return `${normalized}/messages`;
  return `${normalized}/v1/messages`;
}

function extractText(content) {
  return content
    .filter((part) => part?.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
}

export const anthropicAdapter = {
  id: "anthropic",
  resolveConfig(env) {
    return {
      apiKey: requireApiKey(env.ANTHROPIC_API_KEY, "Anthropic"),
      baseURL:
        env.ANTHROPIC_BASE_URL?.trim().replace(/\/+$/, "") ||
        "https://api.anthropic.com",
      model: env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5.5",
    };
  },
  createRequest(config, input, { stream }) {
    return {
      url: getMessagesURL(config.baseURL),
      headers: {
        "Content-Type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": config.apiKey,
      },
      body: {
        model: config.model,
        max_tokens: input.maxOutputTokens,
        system: input.systemPrompt,
        messages: input.messages,
        tools: [
          {
            name: input.structuredOutput.name,
            description: input.structuredOutput.description,
            input_schema: input.structuredOutput.inputSchema,
          },
        ],
        tool_choice: { type: "tool", name: input.structuredOutput.name },
        stream,
      },
    };
  },
  parseResponse(body) {
    if (!Array.isArray(body?.content)) {
      throw new Error("Missing assistant content.");
    }
    const tool = body.content.find(
      (part) =>
        part?.type === "tool_use" &&
        part.name === "submit_content_blocks",
    );
    const text = extractText(body.content);
    return {
      structuredOutput: tool?.input ?? extractJsonObject(text),
      parts: body.content.flatMap((part) => {
        if (part?.type === "text" && typeof part.text === "string") {
          return [{ kind: "text", text: part.text }];
        }
        if (
          part?.type === "tool_use" &&
          part.name === "submit_content_blocks"
        ) {
          return [{
            kind: "structured_output",
            name: part.name,
            arguments: part.input,
          }];
        }
        return [];
      }),
      model: typeof body.model === "string" ? body.model : undefined,
      usage: normalizeUsage(body.usage, "input_tokens", "output_tokens"),
    };
  },
  async *parseStream(response, { signal } = {}) {
    const tools = new Map();
    let finished = false;
    let stopReason;

    for await (const { event, data } of parseSSE(response, { signal })) {
      if (event === "message_start") {
        const usage = normalizeUsage(data?.message?.usage, "input_tokens", "output_tokens");
        if (usage) yield { type: "usage", usage };
      }
      if (event === "content_block_start" && data?.content_block?.type === "tool_use") {
        const index = data.index ?? 0;
        const tool = {
          index,
          callId: data.content_block.id,
          toolName: data.content_block.name,
          initialInput: data.content_block.input ?? {},
          arguments: "",
        };
        tools.set(index, tool);
      }
      if (event === "content_block_delta") {
        const delta = data?.delta;
        if (delta?.type === "text_delta" && typeof delta.text === "string") {
          yield { type: "text_delta", text: delta.text };
        }
        if (
          delta?.type === "input_json_delta" &&
          typeof delta.partial_json === "string"
        ) {
          const tool = tools.get(data.index ?? 0);
          if (!tool) continue;
          tool.arguments += delta.partial_json;
        }
      }
      if (event === "message_delta") {
        const usage = normalizeUsage(data?.usage, "input_tokens", "output_tokens");
        if (usage) yield { type: "usage", usage };
        if (data?.delta?.stop_reason) stopReason = data.delta.stop_reason;
      }
      if (event === "content_block_stop") {
        const tool = tools.get(data?.index ?? 0);
        if (!tool) continue;
        let argumentsValue = tool.initialInput;
        if (tool.arguments) {
          argumentsValue = tool.arguments;
          try {
            argumentsValue = JSON.parse(tool.arguments);
          } catch {
            // Keep the incomplete JSON for block-level validation.
          }
        }
        yield {
          type: "structured_output_completed",
          index: tool.index,
          callId: tool.callId,
          name: tool.toolName,
          arguments: argumentsValue,
        };
        tools.delete(tool.index);
      }
      if (event === "message_stop" && !finished) {
        finished = true;
        yield { type: "finish", reason: stopReason ?? "stop" };
      }
    }
  },
};
