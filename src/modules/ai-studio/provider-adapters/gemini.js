import {
  extractJsonObject,
  normalizeUsage,
  parseSSE,
  requireApiKey,
} from "./shared.js";

function getGenerateURL(baseURL, model, stream) {
  const normalized = baseURL.replace(/\/+$/, "");
  const action = stream ? "streamGenerateContent?alt=sse" : "generateContent";
  return `${normalized}/v1beta/models/${encodeURIComponent(model)}:${action}`;
}

function getText(parts) {
  return (parts ?? [])
    .filter((part) => typeof part?.text === "string")
    .map((part) => part.text)
    .join("\n");
}

function extractCandidate(body, toolName) {
  const parts = body?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) throw new Error("Missing candidate content.");
  const call = parts.find((part) => part?.functionCall?.name === toolName);
  return {
    structuredOutput: call?.functionCall?.args ?? extractJsonObject(getText(parts)),
    parts: parts.flatMap((part) => {
      if (typeof part?.text === "string") {
        return [{ kind: "text", text: part.text }];
      }
      if (part?.functionCall?.name === "submit_content_blocks") {
        return [{
          kind: "structured_output",
          name: part.functionCall.name,
          arguments: part.functionCall.args,
        }];
      }
      return [];
    }),
    model: typeof body.modelVersion === "string" ? body.modelVersion : undefined,
    usage: normalizeUsage(
      body.usageMetadata,
      "promptTokenCount",
      "candidatesTokenCount",
    ),
  };
}

export const geminiAdapter = {
  id: "gemini",
  resolveConfig(env) {
    return {
      apiKey: requireApiKey(env.GEMINI_API_KEY ?? env.GOOGLE_API_KEY, "Gemini"),
      baseURL:
        env.GEMINI_BASE_URL?.trim().replace(/\/+$/, "") ||
        "https://generativelanguage.googleapis.com",
      model: env.GEMINI_MODEL?.trim() || "gemini-2.5-flash",
    };
  },
  createRequest(config, input, { stream }) {
    return {
      url: getGenerateURL(config.baseURL, config.model, stream),
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": config.apiKey,
      },
      body: {
        systemInstruction: {
          parts: [{ text: input.systemPrompt }],
        },
        contents: input.messages.map((message) => ({
          role: message.role === "assistant" ? "model" : "user",
          parts: [{ text: message.content }],
        })),
        tools: [
          {
            functionDeclarations: [
              {
                name: input.structuredOutput.name,
                description: input.structuredOutput.description,
                parameters: input.structuredOutput.inputSchema,
              },
            ],
          },
        ],
        toolConfig: {
          functionCallingConfig: {
            mode: "ANY",
            allowedFunctionNames: [input.structuredOutput.name],
          },
        },
        generationConfig: { maxOutputTokens: input.maxOutputTokens },
      },
    };
  },
  parseResponse(body, input) {
    return extractCandidate(body, input.structuredOutput.name);
  },
  async *parseStream(response, { signal } = {}) {
    const functionCalls = new Map();
    let nextCallIndex = 0;
    for await (const { data } of parseSSE(response, { signal })) {
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      for (const [partIndex, part] of parts.entries()) {
        if (typeof part?.text === "string" && part.text) {
          yield { type: "text_delta", text: part.text };
        }
        if (part?.functionCall) {
          const key = `${candidate?.index ?? 0}:${partIndex}`;
          let call = functionCalls.get(key);
          if (!call) {
            call = {
              index: nextCallIndex++,
              toolName: part.functionCall.name,
              arguments: part.functionCall.args,
            };
            functionCalls.set(key, call);
          } else {
            call.toolName = part.functionCall.name ?? call.toolName;
            call.arguments = part.functionCall.args ?? call.arguments;
          }
        }
      }
      const usage = normalizeUsage(
        data?.usageMetadata,
        "promptTokenCount",
        "candidatesTokenCount",
      );
      if (usage) yield { type: "usage", usage };
      const finishReason = candidate?.finishReason;
      if (finishReason) {
        for (const call of functionCalls.values()) {
          yield {
            type: "structured_output_completed",
            index: call.index,
            name: call.toolName,
            arguments: call.arguments,
          };
        }
        functionCalls.clear();
        yield { type: "finish", reason: finishReason };
      }
    }
  },
};
