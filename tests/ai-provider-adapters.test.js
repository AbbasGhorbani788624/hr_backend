import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generateChatCompletion,
  streamChatEvents,
  streamChatResponse,
} from "../src/modules/ai-studio/chat.service.js";

const messages = [{ role: "user", content: "Return a connection test." }];
const structuredOutput = {
  blocks: [{ type: "text", content: "Connection test passed." }],
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function sseResponse(events, { done = true } = {}) {
  const body = [
    ...events.map((event) => `data: ${JSON.stringify(event)}\n\n`),
    ...(done ? ["data: [DONE]\n\n"] : []),
  ].join("");
  const bytes = new TextEncoder().encode(body);
  return new Response(new ReadableStream({
    start(controller) {
      for (let index = 0; index < bytes.length; index += 9) {
        controller.enqueue(bytes.slice(index, index + 9));
      }
      controller.close();
    },
  }), {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

describe("AI provider adapters", () => {
  it("maps OpenAI Chat Completions requests and extracts usage", async () => {
    let captured;
    const result = await generateChatCompletion(messages, {
      env: {
        AI_PROVIDER: "openai",
        OPENAI_API_KEY: "test-key",
        OPENAI_MODEL: "test-model",
      },
      fetchImpl: async (url, options) => {
        captured = { url, ...options, body: JSON.parse(options.body) };
        return jsonResponse({
          model: "test-model",
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    type: "function",
                    function: {
                      name: "submit_content_blocks",
                      arguments: JSON.stringify(structuredOutput),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 17, completion_tokens: 9 },
        });
      },
    });

    assert.equal(captured.url, "https://api.openai.com/v1/chat/completions");
    assert.equal(captured.headers.Authorization, "Bearer test-key");
    assert.equal(captured.body.model, "test-model");
    assert.equal(captured.body.tools[0].function.name, "submit_content_blocks");
    assert.deepEqual(result.blocks, structuredOutput.blocks);
    assert.equal(result.model, "test-model");
    assert.deepEqual(result.usage, { inputTokens: 17, outputTokens: 9 });
  });

  it("maps Gemini requests and function-call responses", async () => {
    let captured;
    const result = await generateChatCompletion(messages, {
      env: {
        AI_PROVIDER: "gemini",
        GEMINI_API_KEY: "test-key",
        GEMINI_MODEL: "test-gemini",
      },
      fetchImpl: async (url, options) => {
        captured = { url, ...options, body: JSON.parse(options.body) };
        return jsonResponse({
          modelVersion: "test-gemini",
          candidates: [
            {
              content: {
                parts: [
                  {
                    functionCall: {
                      name: "submit_content_blocks",
                      args: structuredOutput,
                    },
                  },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 8,
          },
        });
      },
    });

    assert.equal(
      captured.url,
      "https://generativelanguage.googleapis.com/v1beta/models/test-gemini:generateContent",
    );
    assert.equal(captured.headers["x-goog-api-key"], "test-key");
    assert.equal(captured.body.contents[0].role, "user");
    assert.equal(
      captured.body.tools[0].functionDeclarations[0].name,
      "submit_content_blocks",
    );
    assert.deepEqual(result.blocks, structuredOutput.blocks);
    assert.deepEqual(result.usage, { inputTokens: 12, outputTokens: 8 });
  });

  it("normalizes streaming events from OpenAI-compatible providers", async () => {
    const events = [
      {
        choices: [
          { delta: { content: "Hello" }, finish_reason: null },
        ],
      },
      {
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: "call-1",
                  function: {
                    name: "submit_content_blocks",
                    arguments: "{\"blocks\":[]}",
                  },
                },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      },
      {
        choices: [],
        usage: { prompt_tokens: 2, completion_tokens: 3 },
      },
    ];
    const normalized = [];

    for await (const event of streamChatEvents(messages, {
      env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
      fetchImpl: async (_url, options) => {
        assert.equal(JSON.parse(options.body).stream, true);
        return sseResponse(events);
      },
    })) {
      normalized.push(event);
    }

    assert.ok(normalized.some((event) => event.type === "text_delta"));
    assert.ok(
      normalized.some((event) => event.type === "structured_output_completed"),
    );
    assert.ok(normalized.some((event) => event.type === "usage"));
  });

  it("normalizes Anthropic structured-output events", async () => {
    const body = [
      'event: message_start\ndata: {"message":{"usage":{"input_tokens":4}}}\n\n',
      'event: content_block_start\ndata: {"index":0,"content_block":{"type":"tool_use","id":"call-2","name":"submit_content_blocks","input":{}}}\n\n',
      'event: content_block_delta\ndata: {"index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"blocks\\":[]}"}}\n\n',
      'event: content_block_stop\ndata: {"index":0}\n\n',
      'event: message_delta\ndata: {"delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":5}}\n\n',
      'event: message_stop\ndata: {}\n\n',
    ].join("");
    const normalized = [];

    for await (const event of streamChatEvents(messages, {
      env: {
        AI_PROVIDER: "anthropic",
        ANTHROPIC_API_KEY: "test-key",
      },
      fetchImpl: async () => new Response(body, { status: 200 }),
    })) {
      normalized.push(event);
    }

    assert.ok(
      normalized.some((event) => event.type === "structured_output_completed"),
    );
    assert.deepEqual(
      normalized.find((event) => event.type === "structured_output_completed").arguments,
      { blocks: [] },
    );
    assert.deepEqual(
      normalized.filter((event) => event.type === "usage").map((event) => event.usage),
      [{ inputTokens: 4 }, { outputTokens: 5 }],
    );
  });

  it("normalizes Gemini streaming function calls", async () => {
    const normalized = [];
    for await (const event of streamChatEvents(messages, {
      env: { AI_PROVIDER: "gemini", GEMINI_API_KEY: "test-key" },
      fetchImpl: async () =>
        sseResponse([
          {
            candidates: [
              {
                content: {
                  parts: [
                    {
                      functionCall: {
                        name: "submit_content_blocks",
                        args: structuredOutput,
                      },
                    },
                  ],
                },
                finishReason: "STOP",
              },
            ],
            usageMetadata: {
              promptTokenCount: 3,
              candidatesTokenCount: 4,
            },
          },
        ]),
    })) {
      normalized.push(event);
    }

    assert.ok(
      normalized.some((event) => event.type === "structured_output_completed"),
    );
    assert.ok(normalized.some((event) => event.type === "usage"));
    assert.ok(normalized.some((event) => event.type === "finish"));
  });

  it("maps provider auth/rate failures without retrying", async () => {
    for (const [status, expectedStatus, expectedMessage] of [
      [401, 502, "authentication failed"],
      [429, 429, "temporarily busy"],
    ]) {
      let attempts = 0;
      await assert.rejects(
        generateChatCompletion(messages, {
          env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
          fetchImpl: async () => {
            attempts += 1;
            return new Response("", { status });
          },
        }),
        (error) =>
          error.status === expectedStatus &&
          error.message.includes(expectedMessage),
      );
      assert.equal(attempts, 1);
    }
  });

  it("reports invalid provider JSON as an invalid response", async () => {
    await assert.rejects(
      generateChatCompletion(messages, {
        env: { AI_PROVIDER: "gemini", GEMINI_API_KEY: "test-key" },
        fetchImpl: async () => new Response("{", { status: 200 }),
      }),
      (error) =>
        error.status === 502 &&
        error.message === "AI service returned an invalid response.",
    );
  });

  it("rejects an empty provider stream", async () => {
    await assert.rejects(
      async () => {
        for await (const _event of streamChatEvents(messages, {
          env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
          fetchImpl: async () => new Response("", { status: 200 }),
        })) {
          // An empty stream must not silently appear successful.
        }
      },
      (error) =>
        error.status === 502 &&
        error.message === "AI service returned an invalid response.",
    );
  });

  it("maps provider availability, timeout, and connection failures", async () => {
    await assert.rejects(
      generateChatCompletion(messages, {
        env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
        fetchImpl: async () => new Response("", { status: 503 }),
      }),
      (error) =>
        error.status === 502 &&
        error.message === "AI service is temporarily unavailable.",
    );

    await assert.rejects(
      generateChatCompletion(messages, {
        env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
        timeoutMs: 5,
        fetchImpl: (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              const error = new Error("aborted");
              error.name = "AbortError";
              reject(error);
            });
          }),
      }),
      (error) => error.status === 504 && error.message.includes("timed out"),
    );

    await assert.rejects(
      generateChatCompletion(messages, {
        env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
        fetchImpl: async () => {
          throw new TypeError("network unavailable");
        },
      }),
      (error) =>
        error.status === 502 &&
        error.message === "Could not reach AI service.",
    );
  });

  it("maps streaming timeouts and cancellation while waiting for the next chunk", async () => {
    const neverEndingResponse = () =>
      new Response(
        new ReadableStream({
          start() {},
        }),
        { status: 200 },
      );

    await assert.rejects(
      async () => {
        for await (const _event of streamChatEvents(messages, {
          env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
          timeoutMs: 5,
          fetchImpl: async () => neverEndingResponse(),
        })) {
          // No event should be produced before the provider times out.
        }
      },
      (error) => error.status === 504 && error.code === "UPSTREAM_TIMEOUT",
    );

    const controller = new AbortController();
    const pending = (async () => {
      for await (const _event of streamChatEvents(messages, {
        env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
        signal: controller.signal,
        fetchImpl: async () => neverEndingResponse(),
      })) {
        // The stream is cancelled while waiting for the provider.
      }
    })();
    setTimeout(() => controller.abort(), 5);
    await assert.rejects(
      pending,
      (error) => error.status === 499 && error.code === "CANCELLED",
    );
  });

  it("requires OpenAI's terminal DONE marker even after finish_reason", async () => {
    const events = [];
    for await (const event of streamChatResponse(messages, {
      env: { AI_PROVIDER: "openai", OPENAI_API_KEY: "test-key" },
      requestId: "request-openai-incomplete",
      messageId: "message-openai-incomplete",
      fetchImpl: async () =>
        sseResponse(
          [
            {
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        function: {
                          name: "submit_content_blocks",
                          arguments: '{"blocks":[]}',
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            },
          ],
          { done: false },
        ),
    })) {
      events.push(event);
    }

    assert.equal(events.at(-1).event, "message.error");
    assert.equal(
      events.at(-1).payload.error.code,
      "INVALID_PROVIDER_RESPONSE",
    );
    assert.equal(events.some((event) => event.event === "message.completed"), false);
  });
});
