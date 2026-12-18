import { randomUUID } from "node:crypto";
import {
  generateWithProvider,
  ProviderAdapterError,
  resolveProviderAdapter,
  streamWithProvider,
} from "./provider-adapters/index.js";
import {
  AI_RESPONSE_SCHEMA_VERSION,
  normalizeAIResponse,
  ResponseNormalizationError,
} from "./content-normalizer.js";

const MAX_OUTPUT_TOKENS = 4096;
const REQUEST_TIMEOUT_MS = 60_000;
export const GENERATIVE_UI_STRUCTURED_OUTPUT_NAME = "submit_content_blocks";
const STRUCTURED_OUTPUT_NAME = GENERATIVE_UI_STRUCTURED_OUTPUT_NAME;
export const GENERATIVE_UI_SUPPORTED_BLOCK_TYPES = new Set([
  "text",
  "table",
  "chart",
  "image",
  "video",
  "code",
  "math",
  "json",
  "form",
  "action_button",
  "pdf",
  "map",
  "tool_result",
  "custom",
  "layout",
  "grid",
  "card",
]);
const SUPPORTED_BLOCK_TYPES = GENERATIVE_UI_SUPPORTED_BLOCK_TYPES;
const SIMPLE_BLOCK_TYPES = [...SUPPORTED_BLOCK_TYPES].filter(
  (type) => type !== "card" && type !== "form" && type !== "custom",
);

const SYSTEM_PROMPT = `You are AI Studio, an assistant that responds with structured UI content for a Generative UI renderer.

Return the final response only through the submit_content_blocks structured-output function. Its input must be an object with a non-empty "blocks" array. Use blocks in display order; multiple blocks are encouraged.

Supported block types and fields:
- text: content (GitHub Flavored Markdown).
- table: columns[{key,label,align?}], rows (JSON objects), optional title.
- chart: chartType bar|line|area|pie, data, optional title, description, xKey, yKey, nameKey, valueKey, series[{key,name,color}].
- image: URL and alt text; video: URL and optional title/poster; pdf: URL and optional title. URLs must use http or https.
- code: code, language, optional filename. Code is display-only and must never be executed.
- math: expression, optional displayMode. json: JSON data, optional title.
- form: title, fields (text, email, number, textarea, select, checkbox), optional description and submitLabel. Fields may have a type-matching defaultValue. Use visibleWhen: {field, equals} only to show a field based on an unconditional field. Never emit file fields or upload controls. Do not include actions.
- map: center {lat,lng}, markers[{lat,lng,label,description?}], optional zoom.
- tool_result: display-only content with toolName, status success|error|pending, optional summary and JSON data. It never executes a tool.
- custom: component and JSON-only props. Registered components: StatCard(label,value,hint?,trend?), ProgressCard(title,value,max?,description?), InfoCard(title,body,variant?:default|warning).
- layout: direction row|column, optional align start|center|stretch, gap sm|md|lg, title, and children.
- grid: columns 1-4, optional gap sm|md|lg, title, and children.
- card: optional title, description, variant default|muted|outline, and children.

Card and KPI rules:
- Every card MUST include a valid "children" array with one or more nested blocks that match this contract.
- Never place KPI or metric fields (value, label, metric, trend, hint) directly on a card object.
- For KPIs and headline stats, nest a "custom" block with component StatCard inside card children (StatCard props: label, value, optional hint, optional trend).
- Every custom block MUST include a registered component and a valid object-valued "props". Never put custom component props directly on the custom block or omit "props". StatCard supports only label, value, optional hint, and optional trend; use the enclosing card's description for explanatory copy.
- For explanatory copy inside a card, nest a "text" block in children.
- Grid and layout children must likewise be valid block objects, not raw strings.

Example valid sales dashboard:
{
  "blocks": [
    {
      "type": "grid",
      "columns": 2,
      "gap": "md",
      "title": "داشبورد فروش",
      "children": [
        {
          "type": "card",
          "title": "درآمد روزانه",
          "description": "مجموع فروش ثبت‌شده امروز",
          "children": [
            {
              "type": "custom",
              "component": "StatCard",
              "props": {
                "label": "فروش امروز",
                "value": 125000000,
                "trend": "+12%",
                "hint": "نسبت به دیروز"
              }
            }
          ]
        },
        {
          "type": "card",
          "title": "سفارش‌ها",
          "description": "سفارش‌های ثبت‌شده امروز",
          "children": [
            {
              "type": "custom",
              "component": "StatCard",
              "props": {
                "label": "تعداد سفارش‌ها",
                "value": 48
              }
            }
          ]
        },
        {
          "type": "card",
          "title": "سبد خرید",
          "description": "میانگین ارزش هر سفارش",
          "children": [
            {
              "type": "custom",
              "component": "StatCard",
              "props": {
                "label": "میانگین سبد خرید",
                "value": 2604166
              }
            }
          ]
        },
        {
          "type": "card",
          "title": "مشتریان جدید",
          "description": "مشتریان اضافه‌شده امروز",
          "children": [
            {
              "type": "custom",
              "component": "StatCard",
              "props": {
                "label": "مشتری جدید",
                "value": 12
              }
            }
          ]
        }
      ]
    }
  ]
}

Composition rules:
- Nest layout, grid, and card blocks; leaf blocks may be their children.
- Maximum nesting depth is 4; each container may have at most 12 children.
- When the user asks for a form, questionnaire, survey, quiz, or test that they intend to fill in the chat, you MUST return at least one actual "form" block with all questions as interactive fields. A prose description, a list of questions, a JSON summary, or a claim that a form was created is not a substitute for the form block.
- For rating-scale questions, use a "select" field with options whose values are strings and whose labels are the answer choices. Set required: true unless the user explicitly makes the question optional. Use only the questions needed; do not request personal or demographic details unless the user asks for them.
- Do not tell the user to type or send the answers manually when an interactive form was requested. Do not claim that submitting a form stays only in the browser or is not sent to a service: the chat form submits its answers as a message to this AI conversation.
- Keep responses concise and use clearly labeled fictional data for unknown chart or table values.
- Do not fabricate media URLs; use URLs provided by the user or safe public demo URLs.
- Never emit HTML, JSX, executable JavaScript, arbitrary API URLs, credentials, or secrets.
- Actions and tools are not supported. Do not return action_button blocks.
- Return only the structured-output function call, with no prose outside the blocks.`;

export class ChatServiceError extends Error {
  constructor(message, status, { code = "AI_SERVICE_ERROR", retryable = false } = {}) {
    super(message);
    this.name = "ChatServiceError";
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function createStructuredOutputSchema() {
  const formFieldProperties = {
    name: { type: "string", minLength: 1, maxLength: 100 },
    label: { type: "string", minLength: 1, maxLength: 200 },
    required: { type: "boolean" },
    visibleWhen: {
      type: "object",
      required: ["field", "equals"],
      properties: {
        field: { type: "string", minLength: 1, maxLength: 100 },
        equals: { type: ["string", "number", "boolean"] },
      },
      additionalProperties: false,
    },
  };
  const formFieldSchema = (fieldType, properties = {}) => ({
    type: "object",
    required: ["fieldType", "name", "label"],
    properties: {
      ...formFieldProperties,
      fieldType: { const: fieldType },
      ...properties,
    },
    additionalProperties: true,
  });
  const customBlockSchema = {
    type: "object",
    required: ["type", "component", "props"],
    properties: {
      type: { const: "custom" },
      component: { type: "string" },
      props: { type: "object" },
    },
    additionalProperties: true,
  };
  const childBlockSchema = {
    anyOf: [
      {
        type: "object",
        required: ["type"],
        properties: {
          type: {
            type: "string",
            enum: [...SUPPORTED_BLOCK_TYPES].filter((type) => type !== "custom"),
          },
        },
        additionalProperties: true,
      },
      customBlockSchema,
    ],
  };

  return {
    type: "object",
    additionalProperties: false,
    required: ["blocks"],
    properties: {
      blocks: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: {
          anyOf: [
            {
              type: "object",
              required: ["type"],
              properties: {
                type: { type: "string", enum: SIMPLE_BLOCK_TYPES },
              },
              additionalProperties: true,
            },
            customBlockSchema,
            {
              type: "object",
              required: ["type", "children"],
              properties: {
                type: { const: "card" },
                title: { type: "string", maxLength: 200 },
                description: { type: "string", maxLength: 1000 },
                variant: { type: "string", enum: ["default", "muted", "outline"] },
                children: {
                  type: "array",
                  maxItems: 12,
                  items: childBlockSchema,
                },
              },
              additionalProperties: true,
            },
            {
              type: "object",
              required: ["type", "title", "fields"],
              properties: {
                type: { const: "form" },
                title: { type: "string", minLength: 1, maxLength: 500 },
                description: { type: "string", maxLength: 2000 },
                submitLabel: { type: "string", maxLength: 100 },
                fields: {
                  type: "array",
                  minItems: 1,
                  maxItems: 30,
                  items: {
                    anyOf: [
                      formFieldSchema("text", {
                        placeholder: { type: "string", maxLength: 500 },
                        minLength: { type: "integer", minimum: 0 },
                        maxLength: { type: "integer", maximum: 5000 },
                        defaultValue: { type: "string", maxLength: 5000 },
                      }),
                      formFieldSchema("email", {
                        placeholder: { type: "string", maxLength: 500 },
                        defaultValue: {
                          type: "string",
                          format: "email",
                          maxLength: 320,
                        },
                      }),
                      formFieldSchema("number", {
                        min: { type: "number" },
                        max: { type: "number" },
                        step: { type: "number" },
                        defaultValue: { type: "number" },
                      }),
                      formFieldSchema("textarea", {
                        placeholder: { type: "string", maxLength: 500 },
                        rows: {
                          type: "integer",
                          minimum: 2,
                          maximum: 20,
                        },
                        defaultValue: { type: "string", maxLength: 10000 },
                      }),
                      formFieldSchema("select", {
                        options: {
                          type: "array",
                          minItems: 1,
                          maxItems: 50,
                          items: {
                            type: "object",
                            required: ["value", "label"],
                            properties: {
                              value: {
                                type: "string",
                                minLength: 1,
                                maxLength: 200,
                              },
                              label: {
                                type: "string",
                                minLength: 1,
                                maxLength: 200,
                              },
                            },
                            additionalProperties: true,
                          },
                        },
                        defaultValue: {
                          type: "string",
                          minLength: 1,
                          maxLength: 200,
                        },
                      }),
                      formFieldSchema("checkbox", {
                        defaultValue: { type: "boolean" },
                      }),
                    ],
                  },
                },
              },
              additionalProperties: true,
            },
          ],
        },
      },
    },
  };
}

function toChatServiceError(error) {
  if (error instanceof ResponseNormalizationError) {
    return new ChatServiceError(
      error.message,
      502,
      { code: error.code, retryable: false },
    );
  }
  if (!(error instanceof ProviderAdapterError)) return error;

  switch (error.kind) {
    case "configuration":
      return new ChatServiceError(
        error.message === "AI provider is not supported."
          ? error.message
          : "AI service is not configured.",
        503,
        { code: "AI_SERVICE_NOT_CONFIGURED", retryable: false },
      );
    case "authentication":
      return new ChatServiceError("AI service authentication failed.", 502, {
        code: "UPSTREAM_AUTHENTICATION_FAILED",
        retryable: false,
      });
    case "rate_limit":
      return new ChatServiceError(
        "AI service is temporarily busy. Please retry shortly.",
        429,
        { code: "RATE_LIMITED", retryable: true },
      );
    case "timeout":
      return new ChatServiceError("AI service timed out. Please retry.", 504, {
        code: "UPSTREAM_TIMEOUT",
        retryable: true,
      });
    case "unavailable":
      return new ChatServiceError(
        error.message === "Configured model is unavailable."
          ? "Configured AI model is unavailable. Check the provider model setting."
          : "AI service is temporarily unavailable.",
        502,
        { code: "UPSTREAM_UNAVAILABLE", retryable: true },
      );
    case "invalid_response":
      return new ChatServiceError(
        "AI service returned an invalid response.",
        502,
        { code: "INVALID_PROVIDER_RESPONSE", retryable: false },
      );
    case "connection_failure":
      return new ChatServiceError("Could not reach AI service.", 502, {
        code: "UPSTREAM_CONNECTION_FAILURE",
        retryable: true,
      });
    case "cancelled":
      return new ChatServiceError("AI request was cancelled.", 499, {
        code: "CANCELLED",
        retryable: false,
      });
    default:
      return new ChatServiceError("AI service error.", 502, {
        code: "UPSTREAM_ERROR",
        retryable: false,
      });
  }
}

function createProviderInput(messages, systemPrompt = SYSTEM_PROMPT) {
  return {
    messages,
    systemPrompt,
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    structuredOutput: {
      name: STRUCTURED_OUTPUT_NAME,
      description: "Submit validated structured UI content blocks.",
      inputSchema: createStructuredOutputSchema(),
    },
  };
}

export async function generateChatCompletion(
  messages,
  {
    env = process.env,
    fetchImpl = globalThis.fetch,
    signal,
    timeoutMs = REQUEST_TIMEOUT_MS,
    messageId,
    requestId,
    systemPrompt,
    systemPromptAppend,
    debugLogger,
  } = {},
) {
  const effectiveSystemPrompt =
    systemPrompt ??
    (systemPromptAppend
      ? `${SYSTEM_PROMPT}\n\n${systemPromptAppend}`
      : SYSTEM_PROMPT);
  const providerInput = createProviderInput(messages, effectiveSystemPrompt);

  try {
    const { adapter, config } = resolveProviderAdapter(env);
    if (typeof debugLogger === "function") {
      let httpRequestBody;
      try {
        httpRequestBody = adapter.createRequest(config, providerInput, {
          stream: false,
        }).body;
      } catch {
        httpRequestBody = null;
      }
      debugLogger("provider_request", {
        model: config.model,
        timeoutMs,
        messageCount: messages?.length ?? 0,
        messages,
        systemPrompt: effectiveSystemPrompt,
        structuredOutputName: STRUCTURED_OUTPUT_NAME,
        httpRequestBody,
      });
    }
    const result = await generateWithProvider(adapter, config, providerInput, {
      fetchImpl,
      signal,
      timeoutMs,
    });
    const response = normalizeAIResponse(result, {
      messageId,
      requestId,
      includeRawOutput: true,
    });
    if (typeof debugLogger === "function") {
      debugLogger("provider_response", {
        model: result.model ?? config.model,
        usage: result.usage ?? null,
        structuredOutput: result.structuredOutput ?? null,
        parts: result.parts ?? null,
        rawProviderResponse: result.rawProviderResponse ?? null,
        normalizedResponse: response,
        legacyBlocks: response.blocks.map(toLegacyBlock),
      });
    }
    return {
      response,
      blocks: response.blocks.map(toLegacyBlock),
      model: result.model,
      usage: result.usage,
    };
  } catch (error) {
    if (typeof debugLogger === "function") {
      debugLogger("provider_error", {
        message: error instanceof Error ? error.message : String(error),
        name: error instanceof Error ? error.name : undefined,
        code: error?.code,
        status: error?.status,
        kind: error?.kind,
        stack: error instanceof Error ? error.stack : undefined,
      });
    }
    throw toChatServiceError(error);
  }
}

export async function generateChatBlocks(messages, options) {
  const result = await generateChatCompletion(messages, options);
  return result.blocks;
}

function toLegacyBlock(block) {
  if (block.status === "error") {
    return { type: "text", content: block.error?.message ?? "Invalid content block." };
  }
  if (block.type === "text") {
    return { type: "text", content: block.content };
  }
  if (block.content && typeof block.content === "object" && !Array.isArray(block.content)) {
    return { type: block.type, ...block.content };
  }
  return { type: block.type, content: block.content };
}

export async function* streamChatEvents(messages, options = {}) {
  try {
    const { adapter, config } = resolveProviderAdapter(options.env ?? process.env);
    yield* streamWithProvider(
      adapter,
      config,
      createProviderInput(messages),
      {
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        timeoutMs: options.timeoutMs ?? REQUEST_TIMEOUT_MS,
      },
    );
  } catch (error) {
    throw toChatServiceError(error);
  }
}

export async function* streamChatResponse(messages, options = {}) {
  const requestId = options.requestId ?? randomUUID();
  const messageId = options.messageId ?? randomUUID();
  let sequence = 0;
  const emit = (event, payload) => ({
    schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
    requestId,
    messageId,
    sequence: ++sequence,
    event,
    payload,
  });

  yield emit("message.started", {
    status: "streaming",
    metadata: { createdAt: new Date().toISOString() },
  });

  const parts = [];
  const structuredOutputs = new Set();
  let usage;
  let finished = false;

  try {
    for await (const event of streamChatEvents(messages, options)) {
      if (event.type === "text_delta" && event.text) {
        const last = parts[parts.length - 1];
        if (last?.kind === "text") last.text += event.text;
        else parts.push({ kind: "text", text: event.text });
      } else if (
        event.type === "structured_output_completed" &&
        event.name === STRUCTURED_OUTPUT_NAME &&
        !structuredOutputs.has(event.index ?? event.callId ?? "single")
      ) {
        structuredOutputs.add(event.index ?? event.callId ?? "single");
        parts.push({
          kind: "structured_output",
          name: STRUCTURED_OUTPUT_NAME,
          arguments: event.arguments,
        });
      } else if (event.type === "usage") {
        usage = event.usage;
      } else if (event.type === "finish") {
        finished = true;
      }
    }

    if (!finished) {
      throw new ProviderAdapterError(
        "invalid_response",
        "Provider stream ended before completion.",
      );
    }

    const response = normalizeAIResponse(
      { parts, usage },
      { messageId, requestId },
    );
    for (const block of response.blocks) {
      yield emit("block.started", {
        blockId: block.id,
        type: block.type,
        status: "streaming",
      });

      if (block.status === "error") {
        yield emit("block.invalid", { block });
        continue;
      }

      if (block.type === "text" && typeof block.content === "string") {
        const characters = Array.from(block.content);
        for (let offset = 0; offset < characters.length; offset += 512) {
          const text = characters.slice(offset, offset + 512).join("");
          yield emit("block.delta", {
            blockId: block.id,
            offset,
            delta: { text },
          });
        }
      }

      yield emit("block.completed", { block });
    }

    if (response.status === "error") {
      yield emit("message.error", {
        message: response,
        error: response.error,
      });
      return;
    }
    yield emit("message.completed", { message: response });
  } catch (error) {
    const mappedError = toChatServiceError(error);
    const serviceError =
      mappedError instanceof ChatServiceError
        ? mappedError
        : new ChatServiceError("Internal server error.", 500, {
            code: "INTERNAL_ERROR",
            retryable: false,
          });
    if (serviceError.code === "CANCELLED" || options.signal?.aborted) {
      yield emit("message.cancelled", { status: "cancelled" });
      return;
    }
    yield emit("message.error", {
      status: "error",
      error: {
        code: serviceError.code ?? "AI_SERVICE_ERROR",
        message: serviceError.message,
        retryable: serviceError.retryable ?? false,
      },
    });
  }
}

export function createStreamTerminalErrorEvent({
  requestId,
  messageId,
  sequence,
  serviceError,
}) {
  return {
    schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
    requestId,
    messageId,
    sequence,
    event: "message.error",
    payload: {
      status: "error",
      error: {
        code: serviceError.code ?? "AI_SERVICE_ERROR",
        message: serviceError.message,
        retryable: serviceError.retryable ?? false,
      },
    },
  };
}
