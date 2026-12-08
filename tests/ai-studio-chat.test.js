import assert from "node:assert/strict";
import { describe, it } from "node:test";
import Fastify from "fastify";
import aiStudioRoutes from "../src/modules/ai-studio/chat.routes.js";
import {
  ChatServiceError,
  generateChatCompletion,
  generateChatBlocks,
  streamChatResponse,
} from "../src/modules/ai-studio/chat.service.js";

const messages = [{ role: "user", content: "Show a chart" }];
const providerEnv = {
  AI_PROVIDER: "anthropic",
  ANTHROPIC_API_KEY: "test-api-key",
  ANTHROPIC_BASE_URL: "https://provider.example",
  ANTHROPIC_MODEL: "test-model",
};

function anthropicStreamResponse(
  toolArguments,
  { finish = true, toolName = "submit_content_blocks" } = {},
) {
  const body = [
    `event: message_start\ndata: ${JSON.stringify({ message: { usage: { input_tokens: 4 } } })}\n\n`,
    `event: content_block_start\ndata: ${JSON.stringify({ index: 0, content_block: { type: "tool_use", id: "call-stream", name: toolName, input: {} } })}\n\n`,
    ...toolArguments.map(
      (partial_json) =>
        `event: content_block_delta\ndata: ${JSON.stringify({ index: 0, delta: { type: "input_json_delta", partial_json } })}\n\n`,
    ),
    `event: content_block_stop\ndata: ${JSON.stringify({ index: 0 })}\n\n`,
    ...(finish
      ? [
          `event: message_delta\ndata: ${JSON.stringify({ delta: { stop_reason: "tool_use" }, usage: { output_tokens: 8 } })}\n\n`,
          `event: message_stop\ndata: {}\n\n`,
        ]
      : []),
  ].join("");
  const bytes = new TextEncoder().encode(body);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let index = 0; index < bytes.length; index += 13) {
          controller.enqueue(bytes.slice(index, index + 13));
        }
        controller.close();
      },
    }),
    {
      status: 200,
      headers: { "Content-Type": "text/event-stream" },
    },
  );
}

function parseSSEBody(body) {
  return body
    .split(/\r?\n\r?\n/)
    .filter(Boolean)
    .map((frame) => {
      const event = frame.match(/^event: (.+)$/m)?.[1];
      const id = frame.match(/^id: (.+)$/m)?.[1];
      const data = frame.match(/^data: (.+)$/m)?.[1];
      return { event, id, data: data ? JSON.parse(data) : undefined };
    })
    .filter((frame) => frame.event);
}

describe("AI Studio chat API", () => {
  it("uses the Anthropic-compatible provider and returns structured blocks", async () => {
    let capturedRequest;
    const fetchImpl = async (url, options) => {
      capturedRequest = { url, ...options };
      return new Response(
        JSON.stringify({
          content: [
            {
              type: "tool_use",
              name: "submit_content_blocks",
              input: {
                blocks: [{ type: "text", content: "Generated response" }],
              },
            },
          ],
        }),
        { status: 200 },
      );
    };

    const completion = await generateChatCompletion(messages, {
      env: providerEnv,
      fetchImpl,
    });

    assert.deepEqual(completion.blocks, [
      { type: "text", content: "Generated response" },
    ]);
    assert.ok(
      JSON.stringify(completion.response.metadata.extensions.rawOutput).includes(
        "Generated response",
      ),
    );
    assert.ok(
      JSON.stringify(completion.response.metadata.extensions.rawOutput).length <=
        8_100,
    );
    assert.equal(capturedRequest.url, "https://provider.example/v1/messages");
    assert.equal(capturedRequest.headers["x-api-key"], "test-api-key");
  });

  it("constrains generated card and form blocks to the UI schema", async () => {
    let capturedBody;
    const fetchImpl = async (_url, options) => {
      capturedBody = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          content: [
            {
              type: "tool_use",
              name: "submit_content_blocks",
              input: {
                blocks: [
                  {
                    type: "card",
                    children: [{ type: "text", content: "Card body" }],
                  },
                  {
                    type: "form",
                    title: "Feedback",
                    fields: [
                      {
                        fieldType: "text",
                        name: "feedback",
                        label: "Your feedback",
                      },
                    ],
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    };

    await generateChatBlocks(messages, { env: providerEnv, fetchImpl });

    const blockSchema = capturedBody.tools[0].input_schema.properties.blocks.items;
    const cardSchema = blockSchema.anyOf.find(
      (schema) => schema.properties.type.const === "card",
    );
    const formSchema = blockSchema.anyOf.find(
      (schema) => schema.properties.type.const === "form",
    );

    assert.deepEqual(cardSchema.required, ["type", "children"]);
    assert.deepEqual(formSchema.required, ["type", "title", "fields"]);
    assert.equal(
      formSchema.properties.fields.items.anyOf[0].properties.fieldType.const,
      "text",
    );
    assert.deepEqual(
      formSchema.properties.fields.items.anyOf[0].required,
      ["fieldType", "name", "label"],
    );
  });

  it("requires an interactive form when the user asks to fill a questionnaire", async () => {
    let capturedBody;
    const fetchImpl = async (_url, options) => {
      capturedBody = JSON.parse(options.body);
      return new Response(
        JSON.stringify({
          content: [
            {
              type: "tool_use",
              name: "submit_content_blocks",
              input: {
                blocks: [
                  {
                    type: "form",
                    title: "آزمون شخصیت ۱۵ سؤالی",
                    description: "گزینه‌ای را انتخاب کنید.",
                    submitLabel: "ارسال پاسخ‌ها",
                    fields: Array.from({ length: 15 }, (_, index) => ({
                        fieldType: "select",
                        name: `q${index + 1}`,
                        label: `پرسش ${index + 1}`,
                        required: true,
                        options: [
                          { value: "1", label: "کاملاً مخالفم" },
                          { value: "2", label: "مخالفم" },
                          { value: "3", label: "نظری ندارم" },
                          { value: "4", label: "موافقم" },
                          { value: "5", label: "کاملاً موافقم" },
                        ],
                      })),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    };

    const blocks = await generateChatBlocks(
      [{ role: "user", content: "یک فرم تست شخصیت برام بفرست پر کنم" }],
      { env: providerEnv, fetchImpl },
    );

    assert.match(capturedBody.system, /MUST return at least one actual "form" block/);
    assert.match(capturedBody.system, /Do not tell the user to type or send the answers manually/);
    assert.equal(blocks[0].type, "form");
    assert.equal(blocks[0].fields.length, 15);
    assert.equal(blocks[0].fields[0].fieldType, "select");
    assert.equal(blocks[0].fields[0].options.length, 5);
  });

  it("uses OpenRouter-compatible URLs when no provider is explicitly selected", async () => {
    let capturedRequest;
    const fetchImpl = async (url, options) => {
      capturedRequest = { url, ...options };
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    type: "function",
                    function: {
                      name: "submit_content_blocks",
                      arguments: JSON.stringify({
                        blocks: [{ type: "text", content: "Generated" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    };

    await generateChatBlocks(messages, {
      env: {
        ANTHROPIC_API_KEY: "test-api-key",
        ANTHROPIC_BASE_URL: "https://provider.example/api",
        ANTHROPIC_MODEL: "test-model",
      },
      fetchImpl,
    });

    assert.equal(
      capturedRequest.url,
      "https://provider.example/api/v1/chat/completions",
    );
    assert.equal(
      capturedRequest.headers.Authorization,
      "Bearer test-api-key",
    );
  });

  it("rejects requests when the server key is missing", async () => {
    await assert.rejects(
      generateChatBlocks(messages, {
        env: { AI_PROVIDER: "anthropic" },
        fetchImpl: async () => {
          throw new Error("fetch must not run");
        },
      }),
      (error) =>
        error instanceof ChatServiceError &&
        error.status === 503 &&
        error.message === "AI service is not configured.",
    );
  });

  it("preserves unsupported blocks for frontend fallback", async () => {
    const result = await generateChatCompletion(messages, {
        env: providerEnv,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              content: [
                {
                  type: "tool_use",
                  name: "submit_content_blocks",
                  input: { blocks: [{ type: "unknown" }] },
                },
              ],
            }),
            { status: 200 },
          ),
      });

    assert.equal(result.response.schemaVersion, "1.1");
    assert.equal(result.response.blocks[0].type, "unknown");
    assert.equal(result.response.blocks[0].status, "complete");
  });

  it("requires authentication and validates chat request bodies", async () => {
    const fastify = Fastify();
    fastify.decorate("authenticate", async (request, reply) => {
      if (request.headers.authorization !== "Bearer test") {
        return reply.code(401).send({ error: "Unauthorized." });
      }
    });

    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            content: [
              {
                type: "tool_use",
                name: "submit_content_blocks",
                input: { blocks: [{ type: "text", content: "OK" }] },
              },
            ],
          }),
          { status: 200 },
        ),
    });

    try {
      const unauthenticated = await fastify.inject({
        method: "POST",
        url: "/api/chat",
        payload: { messages },
      });
      assert.equal(unauthenticated.statusCode, 401);

      const invalid = await fastify.inject({
        method: "POST",
        url: "/api/chat",
        headers: { authorization: "Bearer test" },
        payload: { messages: [] },
      });
      assert.equal(invalid.statusCode, 400);

      const success = await fastify.inject({
        method: "POST",
        url: "/api/chat",
        headers: { authorization: "Bearer test" },
        payload: { messages },
      });
      assert.equal(success.statusCode, 200);
      assert.equal(success.json().schemaVersion, "1.1");
      assert.equal(success.json().status, "complete");
      assert.deepEqual(success.json().blocks[0], {
        id: success.json().blocks[0].id,
        type: "text",
        status: "complete",
        content: "OK",
        metadata: {},
      });
      assert.equal(success.json().requestId.length > 0, true);
    } finally {
      await fastify.close();
    }
  });

  it("streams validated blocks as ordered, sequenced SSE events", async () => {
    const text = "A".repeat(1200);
    const output = JSON.stringify({
      blocks: [
        { type: "text", content: text },
        {
          type: "table",
          columns: [{ key: "name", label: "Name" }],
          rows: [{ name: "Ada" }],
        },
      ],
    });
    const fastify = Fastify();
    fastify.addHook("onRequest", async (_request, reply) => {
      reply.header("access-control-allow-origin", "http://localhost:5173");
    });
    fastify.decorate("authenticate", async (request, reply) => {
      if (request.headers.authorization !== "Bearer test") {
        return reply.code(401).send({ error: "Unauthorized." });
      }
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async (_url, options) => {
        assert.equal(JSON.parse(options.body).stream, true);
        return anthropicStreamResponse([output.slice(0, 40), output.slice(40)]);
      },
    });

    try {
      const response = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers: {
          authorization: "Bearer test",
          "idempotency-key": "stream-valid-1",
          origin: "http://localhost:5173",
        },
        payload: { messages },
      });
      const events = parseSSEBody(response.body);
      const names = events.map((event) => event.event);

      assert.equal(response.statusCode, 200);
      assert.match(response.headers["content-type"], /^text\/event-stream/);
      assert.equal(
        response.headers["access-control-allow-origin"],
        "http://localhost:5173",
      );
      assert.equal(names[0], "message.started");
      assert.equal(names.at(-1), "message.completed");
      assert.ok(names.includes("block.delta"));
      assert.ok(names.includes("block.completed"));
      assert.deepEqual(
        events.map((event) => event.data.sequence),
        events.map((_, index) => index + 1),
      );
      assert.ok(
        events.every(
          (event) => event.id === `${event.data.requestId}:${event.data.sequence}`,
        ),
      );
      const final = events.at(-1).data.payload.message;
      assert.deepEqual(final.blocks.map((block) => block.type), ["text", "table"]);
      assert.equal(
        events
          .filter((event) => event.event === "block.delta")
          .map((event) => event.data.payload.delta.text)
          .join(""),
        text,
      );
    } finally {
      await fastify.close();
    }
  });

  it("publishes malformed completed JSON as an invalid fallback block", async () => {
    const fastify = Fastify();
    fastify.decorate("authenticate", async () => {});
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () =>
        anthropicStreamResponse([
          '{"blocks":[{"type":"text","content":"partial"',
        ]),
    });

    try {
      const response = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers: { "idempotency-key": "stream-invalid-json-1" },
        payload: { messages },
      });
      const events = parseSSEBody(response.body);
      const names = events.map((event) => event.event);

      assert.equal(response.statusCode, 200);
      assert.ok(names.includes("block.invalid"));
      assert.equal(names.at(-1), "message.completed");
      assert.equal(names.includes("block.completed"), false);
      const final = events.at(-1).data.payload.message;
      assert.equal(final.status, "complete");
      assert.equal(final.blocks[0].status, "error");
      assert.equal(final.blocks[0].error.code, "MALFORMED_STRUCTURED_OUTPUT");
    } finally {
      await fastify.close();
    }
  });

  it("emits provider errors and prevents duplicate idempotency keys from rerunning AI", async () => {
    const fastify = Fastify();
    fastify.decorate("authenticate", async () => {});
    let attempts = 0;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () => {
        attempts += 1;
        return new Response("", { status: 503 });
      },
    });
    const headers = { "idempotency-key": "stream-provider-error-1" };

    try {
      const first = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers,
        payload: { messages },
      });
      const second = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers,
        payload: { messages },
      });
      const firstEvents = parseSSEBody(first.body);

      assert.equal(first.statusCode, 200);
      assert.equal(firstEvents.at(-1).event, "message.error");
      assert.equal(
        firstEvents.at(-1).data.payload.error.code,
        "UPSTREAM_UNAVAILABLE",
      );
      assert.equal(second.statusCode, 409);
      assert.equal(attempts, 1);
    } finally {
      await fastify.close();
    }
  });

  it("reports a provider stream that ends without a finish marker", async () => {
    const fastify = Fastify();
    fastify.decorate("authenticate", async () => {});
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () =>
        anthropicStreamResponse(
          [
            JSON.stringify({
              blocks: [{ type: "text", content: "incomplete" }],
            }),
          ],
          { finish: false },
        ),
    });

    try {
      const response = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers: { "idempotency-key": "stream-no-finish-1" },
        payload: { messages },
      });
      const events = parseSSEBody(response.body);

      assert.equal(events.at(-1).event, "message.error");
      assert.equal(
        events.at(-1).data.payload.error.code,
        "INVALID_PROVIDER_RESPONSE",
      );
    } finally {
      await fastify.close();
    }
  });

  it("streams a short text response through the terminal event", async () => {
    const events = [];
    for await (const event of streamChatResponse(messages, {
      env: providerEnv,
      requestId: "request-short",
      messageId: "message-short",
      fetchImpl: async () =>
        anthropicStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]),
    })) {
      events.push(event);
    }

    assert.deepEqual(
      events.map((event) => event.event),
      [
        "message.started",
        "block.started",
        "block.delta",
        "block.completed",
        "message.completed",
      ],
    );
    assert.equal(events[2].payload.delta.text, "OK");
    assert.equal(events.at(-1).payload.message.blocks[0].content, "OK");
  });

  it("streams invalid blocks as fallbacks while preserving healthy siblings", async () => {
    const output = JSON.stringify({
      blocks: [
        {
          type: "form",
          title: "Questionnaire",
          fields: [],
        },
        { type: "text", content: "Healthy sibling" },
      ],
    });
    const events = [];
    for await (const event of streamChatResponse(messages, {
      env: providerEnv,
      requestId: "request-partial-block",
      messageId: "message-partial-block",
      fetchImpl: async () => anthropicStreamResponse([output]),
    })) {
      events.push(event);
    }

    assert.deepEqual(
      events.map((event) => event.event),
      [
        "message.started",
        "block.started",
        "block.invalid",
        "block.started",
        "block.delta",
        "block.completed",
        "message.completed",
      ],
    );
    const final = events.at(-1).payload.message;
    assert.equal(final.status, "complete");
    assert.equal(final.blocks[0].status, "error");
    assert.equal(final.blocks[1].content, "Healthy sibling");
  });

  it("aborts the provider stream when the frontend disconnects", async () => {
    const fastify = Fastify();
    fastify.decorate("authenticate", async () => {});
    let providerAborted = false;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async (_url, { signal }) => {
        signal.addEventListener(
          "abort",
          () => {
            providerAborted = true;
          },
          { once: true },
        );
        const firstEvent = new TextEncoder().encode(
          'event: message_start\ndata: {"message":{"usage":{"input_tokens":1}}}\n\n',
        );
        return new Response(
          new ReadableStream({
            start(controller) {
              controller.enqueue(firstEvent);
            },
          }),
          { status: 200, headers: { "Content-Type": "text/event-stream" } },
        );
      },
    });

    const address = await fastify.listen({ host: "127.0.0.1", port: 0 });
    try {
      const response = await fetch(`${address}/api/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "stream-disconnect-1",
        },
        body: JSON.stringify({ messages }),
      });
      const reader = response.body.getReader();
      const firstChunk = await reader.read();
      assert.match(new TextDecoder().decode(firstChunk.value), /message\.started/);
      await reader.cancel();

      for (let attempt = 0; attempt < 20 && !providerAborted; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      assert.equal(providerAborted, true);
    } finally {
      await fastify.close();
    }
  });

  it("emits a terminal message.cancelled event for an in-band cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const events = [];
    for await (const event of streamChatResponse(messages, {
      env: providerEnv,
      signal: controller.signal,
      requestId: "request-cancelled",
      messageId: "message-cancelled",
      fetchImpl: async () => {
        throw new DOMException("Aborted", "AbortError");
      },
    })) {
      events.push(event);
    }

    assert.deepEqual(
      events.map((event) => event.event),
      ["message.started", "message.cancelled"],
    );
    assert.equal(events.at(-1).payload.status, "cancelled");
  });

  it("does not publish provider function calls as chat tool events", async () => {
    const events = [];
    for await (const event of streamChatResponse(messages, {
      env: providerEnv,
      requestId: "request-tool",
      messageId: "message-tool",
      fetchImpl: async () =>
        anthropicStreamResponse(['{"employeeId":"42"}'], {
          toolName: "delete_employee",
        }),
    })) {
      events.push(event);
    }

    assert.equal(events.some((event) => event.event.startsWith("tool.")), false);
    assert.ok(events.some((event) => event.event === "block.invalid"));
    assert.equal(events.at(-1).event, "message.completed");
  });
});
