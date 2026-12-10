import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Agent as HttpAgent, request as httpRequest } from "node:http";
import { describe, it } from "node:test";
import { performance } from "node:perf_hooks";
import Fastify from "fastify";
import aiStudioRoutes from "../src/modules/ai-studio/chat.routes.js";
import {
  ChatServiceError,
  generateChatCompletion,
  generateChatBlocks,
  streamChatResponse,
} from "../src/modules/ai-studio/chat.service.js";
import { validateAIResponse } from "../src/modules/ai-studio/content-normalizer.js";
import { createStreamCapacityManager } from "../src/modules/ai-studio/stream-capacity-manager.js";

const messages = [{ role: "user", content: "Show a chart" }];
const DEFAULT_TEST_COMPANY_ID = "00000000-0000-4000-8000-000000000101";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const providerEnv = {
  ANTHROPIC_API_KEY: "test-api-key",
  ANTHROPIC_BASE_URL: "https://provider.example",
  ANTHROPIC_MODEL: "test-model",
};

function openAiToolResponse(args) {
  const argumentsValue =
    typeof args === "string" ? args : JSON.stringify(args);
  return JSON.stringify({
    model: "test-model",
    choices: [
      {
        message: {
          tool_calls: [
            {
              type: "function",
              function: {
                name: "submit_content_blocks",
                arguments: argumentsValue,
              },
            },
          ],
        },
      },
    ],
  });
}

function sseProviderResponse(events, { done = true } = {}) {
  const body = [
    ...events.map((event) => `data: ${JSON.stringify(event)}\n\n`),
    ...(done ? ["data: [DONE]\n\n"] : []),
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

function openAiStreamResponse(
  toolArguments,
  { done = true, toolName = "submit_content_blocks" } = {},
) {
  const events = [];
  if (toolArguments.length > 0) {
    events.push({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                index: 0,
                id: "call-stream",
                function: {
                  name: toolName,
                  arguments: toolArguments[0],
                },
              },
            ],
          },
        },
      ],
    });
    for (let index = 1; index < toolArguments.length; index += 1) {
      events.push({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { arguments: toolArguments[index] },
                },
              ],
            },
          },
        ],
      });
    }
  }
  if (done) {
    events.push({
      choices: [{ delta: {}, finish_reason: "tool_calls" }],
      usage: { prompt_tokens: 4, completion_tokens: 8 },
    });
  }
  return sseProviderResponse(events, { done });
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

function addTestPrisma(
  fastify,
  seedConversations = [],
  companyAssignments = new Map(),
) {
  const conversations = new Map(
    seedConversations.map((conversation) => [conversation.id, conversation]),
  );
  fastify.decorate("prisma", {
    userCompanyRole: {
      async findMany({ where }) {
        const companyIds = companyAssignments.has(where.userId)
          ? companyAssignments.get(where.userId) ?? []
          : [DEFAULT_TEST_COMPANY_ID];
        return companyIds.map((companyId) => ({ companyId }));
      },
    },
    userPositionScope: {
      async findMany() {
        return [];
      },
    },
    aiStudioConversation: {
      async findFirst({ where }) {
        return (
          [...conversations.values()].find((conversation) =>
            Object.entries(where).every(
              ([key, value]) => conversation[key] === value,
            ),
          ) ?? null
        );
      },
      async create({ data }) {
        const duplicateLegacyOwner =
          data.legacyOwnerId &&
          [...conversations.values()].some(
            (conversation) =>
              conversation.legacyOwnerId === data.legacyOwnerId,
          );
        const duplicateLegacyKey =
          data.legacyConversationKey &&
          [...conversations.values()].some(
            (conversation) =>
              conversation.userId === data.userId &&
              conversation.legacyConversationKey ===
                data.legacyConversationKey,
          );
        if (duplicateLegacyOwner || duplicateLegacyKey) {
          throw Object.assign(new Error("Unique constraint failed."), {
            code: "P2002",
          });
        }

        const conversation = {
          ...data,
          createdAt: new Date("2026-12-08T00:00:00.000Z"),
        };
        conversations.set(conversation.id, conversation);
        return conversation;
      },
    },
  });
  return conversations;
}

function addAuthenticatedStreamTestContext(
  fastify,
  userId = "00000000-0000-4000-8000-000000000001",
  seedConversations = [],
  companyIds = [DEFAULT_TEST_COMPANY_ID],
) {
  const conversations = addTestPrisma(
    fastify,
    seedConversations,
    new Map([[userId, companyIds]]),
  );
  fastify.decorate("authenticate", async (request) => {
    request.auth = { userId };
  });
  return { conversations, userId };
}

function injectStream(fastify, idempotencyKey, conversationId, headers = {}) {
  return fastify.inject({
    method: "POST",
    url: "/api/chat/stream",
    headers: {
      "idempotency-key": idempotencyKey,
      ...headers,
    },
    payload: {
      messages,
      ...(conversationId === undefined ? {} : { conversationId }),
    },
  });
}

async function waitFor(
  predicate,
  message = "controlled stream state",
  timeoutMs = 500,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.fail(`Timed out waiting for ${message}.`);
}

describe("AI Studio chat API", () => {
  it("uses ANTHROPIC_* env and returns structured blocks", async () => {
    let capturedRequest;
    const fetchImpl = async (url, options) => {
      capturedRequest = { url, ...options };
      return new Response(
        openAiToolResponse({
          blocks: [{ type: "text", content: "Generated response" }],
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
    assert.equal(
      capturedRequest.url,
      "https://provider.example/v1/chat/completions",
    );
    assert.equal(
      capturedRequest.headers.Authorization,
      "Bearer test-api-key",
    );
  });

  it("constrains generated card and form blocks to the UI schema", async () => {
    let capturedBody;
    const fetchImpl = async (_url, options) => {
      capturedBody = JSON.parse(options.body);
      return new Response(
        openAiToolResponse({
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
        }),
        { status: 200 },
      );
    };

    await generateChatBlocks(messages, { env: providerEnv, fetchImpl });

    const blockSchema =
      capturedBody.tools[0].function.parameters.properties.blocks.items;
    const cardSchema = blockSchema.anyOf.find(
      (schema) => schema.properties.type.const === "card",
    );
    const formSchema = blockSchema.anyOf.find(
      (schema) => schema.properties.type.const === "form",
    );
    const customSchema = blockSchema.anyOf.find(
      (schema) => schema.properties.type.const === "custom",
    );
    const nestedCustomSchema = cardSchema.properties.children.items.anyOf.find(
      (schema) => schema.properties?.type?.const === "custom",
    );

    assert.deepEqual(cardSchema.required, ["type", "children"]);
    assert.deepEqual(formSchema.required, ["type", "title", "fields"]);
    assert.deepEqual(customSchema.required, ["type", "component", "props"]);
    assert.equal(customSchema.properties.props.type, "object");
    assert.deepEqual(nestedCustomSchema.required, [
      "type",
      "component",
      "props",
    ]);
    assert.equal(nestedCustomSchema.properties.props.type, "object");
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
        openAiToolResponse({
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
        }),
        { status: 200 },
      );
    };

    const blocks = await generateChatBlocks(
      [{ role: "user", content: "یک فرم تست شخصیت برام بفرست پر کنم" }],
      { env: providerEnv, fetchImpl },
    );

    assert.match(
      capturedBody.messages[0].content,
      /MUST return at least one actual "form" block/,
    );
    assert.match(
      capturedBody.messages[0].content,
      /Do not tell the user to type or send the answers manually/,
    );
    assert.equal(blocks[0].type, "form");
    assert.equal(blocks[0].fields.length, 15);
    assert.equal(blocks[0].fields[0].fieldType, "select");
    assert.equal(blocks[0].fields[0].options.length, 5);
  });

  it("builds chat completion URLs from ANTHROPIC_BASE_URL", async () => {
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
        env: {},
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
            openAiToolResponse({ blocks: [{ type: "unknown" }] }),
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
          openAiToolResponse({
            blocks: [{ type: "text", content: "OK" }],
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

  it("creates a Backend-owned Conversation and returns its generated ID", async () => {
    const fastify = Fastify();
    const { conversations, userId } = addAuthenticatedStreamTestContext(fastify);
    await fastify.register(aiStudioRoutes, { prefix: "/api", env: providerEnv });

    try {
      const response = await fastify.inject({
        method: "POST",
        url: "/api/chat/conversations",
        payload: { conversationId: "client-generated-id" },
      });
      const body = response.json();
      const conversation = conversations.get(body.data.conversationId);

      assert.equal(response.statusCode, 201);
      assert.equal(body.success, true);
      assert.match(body.data.conversationId, UUID_PATTERN);
      assert.notEqual(body.data.conversationId, "client-generated-id");
      assert.equal(conversation.userId, userId);
      assert.equal(conversation.legacyConversationKey, undefined);
    } finally {
      await fastify.close();
    }
  });

  it("reuses transition Conversations and returns their canonical IDs in SSE", async () => {
    const fastify = Fastify();
    const { conversations } = addAuthenticatedStreamTestContext(fastify);
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () =>
        openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]),
    });

    try {
      const first = await injectStream(fastify, "legacy-missing-id-1");
      const second = await injectStream(fastify, "legacy-missing-id-2");
      const oldClient = await injectStream(
        fastify,
        "legacy-client-id-1",
        "old-client-conversation",
      );
      const oldClientAgain = await injectStream(
        fastify,
        "legacy-client-id-2",
        "old-client-conversation",
      );
      const firstId = parseSSEBody(first.body)[0].data.payload.metadata.conversationId;
      const secondId = parseSSEBody(second.body)[0].data.payload.metadata.conversationId;
      const legacyId = parseSSEBody(oldClient.body)[0].data.payload.metadata.conversationId;
      const legacyIdAgain =
        parseSSEBody(oldClientAgain.body)[0].data.payload.metadata.conversationId;

      assert.equal(first.statusCode, 200);
      assert.equal(second.statusCode, 200);
      assert.equal(firstId, secondId);
      assert.equal(legacyId, legacyIdAgain);
      assert.notEqual(legacyId, "old-client-conversation");
      assert.equal(conversations.size, 2);
    } finally {
      await fastify.close();
    }
  });

  it("rejects foreign and unknown Conversations before starting Provider work", async () => {
    const foreignConversation = {
      id: "00000000-0000-4000-8000-000000000002",
      userId: "00000000-0000-4000-8000-000000000099",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(
      fastify,
      "00000000-0000-4000-8000-000000000001",
      [foreignConversation],
    );
    let providerCalls = 0;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () => {
        providerCalls += 1;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const response = await injectStream(
        fastify,
        "foreign-conversation-request",
        foreignConversation.id,
      );

      assert.equal(response.statusCode, 404);
      assert.equal(response.json().error.code, "CONVERSATION_NOT_FOUND");
      const unknownConversation = await injectStream(
        fastify,
        "unknown-conversation-request",
        "00000000-0000-4000-8000-000000000098",
      );
      assert.equal(unknownConversation.statusCode, 404);
      assert.equal(
        unknownConversation.json().error.code,
        "CONVERSATION_NOT_FOUND",
      );
      assert.equal(providerCalls, 0);
    } finally {
      await fastify.close();
    }
  });

  it("locks one Conversation during real concurrent stream requests", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000003",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(
      fastify,
      conversation.userId,
      [conversation],
    );
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 4,
      maxUserStreams: 2,
      maxCompanyStreams: 4,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const firstRequest = injectStream(
        fastify,
        "same-conversation-first",
        conversation.id,
      );
      await waitFor(() => providerCalls === 1);
      const secondResponse = await injectStream(
        fastify,
        "same-conversation-second",
        conversation.id,
      );

      assert.equal(secondResponse.statusCode, 409);
      assert.equal(
        secondResponse.json().error.code,
        "CONVERSATION_STREAM_LOCKED",
      );
      assert.equal(providerCalls, 1);

      releaseProvider();
      const firstResponse = await firstRequest;
      assert.equal(firstResponse.statusCode, 200);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("releases a Conversation lock across independent HTTP connections", async () => {
    const conversation = {
      id: randomUUID(),
      userId: randomUUID(),
      createdAt: new Date("2026-12-09T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, conversation.userId, [
      conversation,
    ]);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 4,
      maxUserStreams: 2,
      maxCompanyStreams: 4,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    const address = await fastify.listen({ host: "127.0.0.1", port: 0 });
    const clientAgent = new HttpAgent({ keepAlive: false, maxSockets: 3 });
    const requestStream = (idempotencyKey) =>
      new Promise((resolve, reject) => {
        const request = httpRequest(
          `${address}/api/chat/stream`,
          {
            method: "POST",
            agent: clientAgent,
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": idempotencyKey,
            },
          },
          (response) => {
            const chunks = [];
            response.on("data", (chunk) => chunks.push(chunk));
            response.once("error", reject);
            response.once("end", () =>
              resolve({
                statusCode: response.statusCode,
                body: Buffer.concat(chunks).toString("utf8"),
              }),
            );
          },
        );
        request.once("error", reject);
        request.end(
          JSON.stringify({ messages, conversationId: conversation.id }),
        );
      });

    try {
      const firstRequest = requestStream(`lock-first-${randomUUID()}`);
      await waitFor(() => providerCalls === 1);

      const secondResponse = await requestStream(`lock-second-${randomUUID()}`);
      assert.equal(secondResponse.statusCode, 409);
      assert.equal(
        JSON.parse(secondResponse.body).error.code,
        "CONVERSATION_STREAM_LOCKED",
      );
      assert.equal(providerCalls, 1);

      releaseProvider();
      const firstResponse = await firstRequest;
      assert.equal(firstResponse.statusCode, 200);
      assert.match(firstResponse.body, /event: message\.completed/);

      const thirdResponse = await requestStream(`lock-third-${randomUUID()}`);
      assert.equal(thirdResponse.statusCode, 200);
      assert.match(thirdResponse.body, /event: message\.completed/);
      assert.equal(providerCalls, 2);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
    } finally {
      releaseProvider();
      clientAgent.destroy();
      await fastify.close();
    }
  });

  it("shares Conversation locks across route registrations in one process", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000014",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const firstFastify = Fastify();
    const secondFastify = Fastify();
    addAuthenticatedStreamTestContext(firstFastify, conversation.userId, [
      conversation,
    ]);
    addAuthenticatedStreamTestContext(secondFastify, conversation.userId, [
      conversation,
    ]);
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    const routeOptions = {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    };
    await firstFastify.register(aiStudioRoutes, routeOptions);
    await secondFastify.register(aiStudioRoutes, routeOptions);

    try {
      const firstRequest = injectStream(
        firstFastify,
        "process-lock-first",
        conversation.id,
      );
      await waitFor(() => providerCalls === 1);
      const secondResponse = await injectStream(
        secondFastify,
        "process-lock-second",
        conversation.id,
      );

      assert.equal(secondResponse.statusCode, 409);
      assert.equal(
        secondResponse.json().error.code,
        "CONVERSATION_STREAM_LOCKED",
      );
      assert.equal(providerCalls, 1);
      releaseProvider();
      assert.equal((await firstRequest).statusCode, 200);
    } finally {
      releaseProvider();
      await Promise.all([firstFastify.close(), secondFastify.close()]);
    }
  });

  it("keeps the existing 409 Idempotency behavior for changed duplicate payloads", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000013",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, conversation.userId, [
      conversation,
    ]);
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const firstRequest = injectStream(
        fastify,
        "same-key-changed-payload",
        conversation.id,
      );
      await waitFor(() => providerCalls === 1);
      const duplicatePayload = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers: { "idempotency-key": "same-key-changed-payload" },
        payload: {
          conversationId: conversation.id,
          messages: [{ role: "user", content: "A different payload" }],
        },
      });

      assert.equal(duplicatePayload.statusCode, 409);
      assert.equal(
        duplicatePayload.json().error.code,
        "DUPLICATE_STREAM_REQUEST",
      );
      assert.equal(providerCalls, 1);
      releaseProvider();
      assert.equal((await firstRequest).statusCode, 200);

      const duplicateAfterCompletion = await injectStream(
        fastify,
        "same-key-changed-payload",
        conversation.id,
      );
      assert.equal(duplicateAfterCompletion.statusCode, 409);
      assert.equal(providerCalls, 1);
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("allows concurrent streams for two Conversations owned by one User", async () => {
    const userId = "00000000-0000-4000-8000-000000000001";
    const conversations = [
      {
        id: "00000000-0000-4000-8000-000000000007",
        userId,
        createdAt: new Date("2026-12-08T00:00:00.000Z"),
      },
      {
        id: "00000000-0000-4000-8000-000000000008",
        userId,
        createdAt: new Date("2026-12-08T00:00:00.000Z"),
      },
    ];
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, userId, conversations);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 3,
      maxUserStreams: 2,
      maxCompanyStreams: 3,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const firstRequest = injectStream(
        fastify,
        "independent-conversation-first",
        conversations[0].id,
      );
      await waitFor(() => providerCalls === 1);
      const secondRequest = injectStream(
        fastify,
        "independent-conversation-second",
        conversations[1].id,
      );
      await waitFor(() => providerCalls === 2);

      releaseProvider();
      const [first, second] = await Promise.all([firstRequest, secondRequest]);
      assert.equal(first.statusCode, 200);
      assert.equal(second.statusCode, 200);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("enforces the per-user limit without starting another Provider request", async () => {
    const userId = "00000000-0000-4000-8000-000000000001";
    const conversations = [
      {
        id: "00000000-0000-4000-8000-000000000009",
        userId,
        createdAt: new Date("2026-12-08T00:00:00.000Z"),
      },
      {
        id: "00000000-0000-4000-8000-000000000010",
        userId,
        createdAt: new Date("2026-12-08T00:00:00.000Z"),
      },
    ];
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, userId, conversations);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 2,
      maxUserStreams: 1,
      maxCompanyStreams: 2,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const firstRequest = injectStream(
        fastify,
        "per-user-first",
        conversations[0].id,
      );
      await waitFor(() => providerCalls === 1);
      const rejected = await injectStream(
        fastify,
        "per-user-second",
        conversations[1].id,
      );

      assert.equal(rejected.statusCode, 429);
      assert.equal(
        rejected.json().error.code,
        "STREAM_CAPACITY_LIMIT_REACHED",
      );
      assert.equal(providerCalls, 1);
      releaseProvider();
      assert.equal((await firstRequest).statusCode, 200);
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("enforces Company capacity atomically and ignores client Company headers", async () => {
    const userIds = [
      "00000000-0000-4000-8000-000000000121",
      "00000000-0000-4000-8000-000000000122",
      "00000000-0000-4000-8000-000000000123",
    ];
    const companyIds = [
      "00000000-0000-4000-8000-000000000131",
      "00000000-0000-4000-8000-000000000132",
    ];
    const conversations = userIds.map((userId, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 131).padStart(12, "0")}`,
      userId,
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    }));
    const fastify = Fastify();
    addTestPrisma(
      fastify,
      conversations,
      new Map([
        [userIds[0], [companyIds[0]]],
        [userIds[1], [companyIds[0]]],
        [userIds[2], [companyIds[1]]],
      ]),
    );
    fastify.decorate("authenticate", async (request) => {
      request.auth = { userId: request.headers["x-test-user"] };
    });
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 3,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const competingResults = [];
      const firstRequest = injectStream(
        fastify,
        "company-race-first",
        conversations[0].id,
        { "x-test-user": userIds[0], "x-company-id": companyIds[0] },
      ).then((response) => {
        competingResults.push(response);
        return response;
      });
      const competingRequest = injectStream(
        fastify,
        "company-race-second",
        conversations[1].id,
        { "x-test-user": userIds[1], "x-company-id": companyIds[1] },
      ).then((response) => {
        competingResults.push(response);
        return response;
      });

      await waitFor(() => providerCalls === 1);
      await waitFor(() =>
        competingResults.some((response) => response.statusCode === 429),
      );
      const independentCompanyRequest = injectStream(
        fastify,
        "company-independent",
        conversations[2].id,
        { "x-test-user": userIds[2], "x-company-id": companyIds[0] },
      );
      await waitFor(() => providerCalls === 2);

      assert.deepEqual(manager.getSnapshot().activeByCompany, {
        [companyIds[0]]: 1,
        [companyIds[1]]: 1,
      });
      releaseProvider();
      const [first, second, independent] = await Promise.all([
        firstRequest,
        competingRequest,
        independentCompanyRequest,
      ]);
      assert.deepEqual(
        [first.statusCode, second.statusCode].sort(),
        [200, 429],
      );
      const rejected = first.statusCode === 429 ? first : second;
      assert.equal(
        rejected.json().error.code,
        "STREAM_CAPACITY_LIMIT_REACHED",
      );
      assert.equal(independent.statusCode, 200);
      assert.equal(providerCalls, 2);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("rejects missing and ambiguous Backend Company contexts", async () => {
    const userIds = [
      "00000000-0000-4000-8000-000000000141",
      "00000000-0000-4000-8000-000000000142",
    ];
    const companyIds = [
      "00000000-0000-4000-8000-000000000151",
      "00000000-0000-4000-8000-000000000152",
    ];
    const fastify = Fastify();
    addTestPrisma(
      fastify,
      [],
      new Map([
        [userIds[0], []],
        [userIds[1], companyIds],
      ]),
    );
    fastify.decorate("authenticate", async (request) => {
      request.auth = { userId: request.headers["x-test-user"] };
    });
    let providerCalls = 0;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: createStreamCapacityManager({
        maxGlobalStreams: 50,
        maxUserStreams: 2,
        maxCompanyStreams: 15,
      }),
      fetchImpl: async () => {
        providerCalls += 1;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "Unexpected" }] }),
        ]);
      },
    });

    try {
      const missing = await injectStream(
        fastify,
        "missing-company-context",
        undefined,
        { "x-test-user": userIds[0], "x-company-id": companyIds[0] },
      );
      const ambiguous = await injectStream(
        fastify,
        "ambiguous-company-context",
        undefined,
        { "x-test-user": userIds[1] },
      );

      assert.equal(missing.statusCode, 403);
      assert.equal(missing.json().error.code, "COMPANY_CONTEXT_REQUIRED");
      assert.equal(ambiguous.statusCode, 409);
      assert.equal(
        ambiguous.json().error.code,
        "COMPANY_CONTEXT_AMBIGUOUS",
      );
      assert.equal(providerCalls, 0);
    } finally {
      await fastify.close();
    }
  });

  it("measures 10, 50, and 100 concurrent streams with the test rate limiter disabled", async () => {
    const batchMetrics = [];

    for (const batchSize of [10, 50, 100]) {
      const users = Array.from({ length: batchSize }, () => randomUUID());
      const companies = Array.from({ length: batchSize }, () => randomUUID());
      const conversations = users.map((userId) => ({
        id: randomUUID(),
        userId,
        createdAt: new Date("2026-12-08T00:00:00.000Z"),
      }));
      const companyAssignments = new Map(
        users.map((userId, index) => [userId, [companies[index]]]),
      );
      const fastify = Fastify();
      addTestPrisma(fastify, conversations, companyAssignments);
      fastify.decorate("authenticate", async (request) => {
        request.auth = { userId: request.headers["x-test-user"] };
      });
      const manager = createStreamCapacityManager({
        maxGlobalStreams: 50,
        maxUserStreams: 2,
        maxCompanyStreams: 15,
      });
      let providerCalls = 0;
      let releaseProvider;
      const providerGate = new Promise((resolve) => {
        releaseProvider = resolve;
      });
      await fastify.register(aiStudioRoutes, {
        prefix: "/api",
        env: providerEnv,
        streamManager: manager,
        fetchImpl: async () => {
          providerCalls += 1;
          await providerGate;
          return openAiStreamResponse([
            JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
          ]);
        },
      });
      const address = await fastify.listen({ host: "127.0.0.1", port: 0 });
      const clientAgent = new HttpAgent({
        keepAlive: true,
        maxSockets: batchSize,
      });

      try {
        const batchStartedAt = performance.now();
        const responses = await Promise.all(
          conversations.map((conversation, index) =>
            new Promise((resolve, reject) => {
              const requestStartedAt = performance.now();
              const clientRequest = httpRequest(
                `${address}/api/chat/stream`,
                {
                  method: "POST",
                  agent: clientAgent,
                  headers: {
                    "Content-Type": "application/json",
                    "Idempotency-Key": `load-${batchSize}-${randomUUID()}`,
                    "X-Test-User": users[index],
                  },
                },
                (response) => {
                  const firstResponseMs =
                    performance.now() - requestStartedAt;
                  if (response.statusCode !== 200) {
                    const chunks = [];
                    response.on("data", (chunk) => chunks.push(chunk));
                    response.once("error", reject);
                    response.once("end", () => {
                      const error = JSON.parse(
                        Buffer.concat(chunks).toString("utf8"),
                      );
                      resolve({
                        statusCode: response.statusCode,
                        code: error.error?.code,
                        firstResponseMs,
                      });
                    });
                    return;
                  }

                  response.once("error", reject);
                  let firstEvent = "";
                  const onData = (chunk) => {
                    firstEvent += chunk.toString("utf8");
                    if (!firstEvent.includes("message.started")) return;
                    response.pause();
                    response.removeListener("data", onData);
                    resolve({
                      statusCode: response.statusCode,
                      response,
                      requestStartedAt,
                      firstResponseMs,
                      firstSseEventMs: performance.now() - requestStartedAt,
                      firstEvent,
                    });
                  };
                  response.on("data", onData);
                },
              );
              clientRequest.once("error", reject);
              clientRequest.end(
                JSON.stringify({
                  conversationId: conversation.id,
                  messages: [{ role: "user", content: "load test" }],
                }),
              );
            }),
          ),
        );
        const accepted = responses.filter(
          (response) => response.statusCode === 200,
        );
        const rejected = responses.filter(
          (response) => response.statusCode !== 200,
        );
        const expectedAccepted = Math.min(batchSize, 50);
        assert.ok(
          accepted.every((response) =>
            response.firstEvent.includes("message.started"),
          ),
        );

        await waitFor(
          () => providerCalls === expectedAccepted,
          "all accepted load-test Provider calls",
          10_000,
        );
        const activeSnapshot = manager.getSnapshot();
        releaseProvider();

        const streamDurations = await Promise.all(
          accepted.map(async (response) => {
            await new Promise((resolve, reject) => {
              response.response.once("error", reject);
              response.response.once("end", resolve);
              response.response.resume();
            });
            return performance.now() - response.requestStartedAt;
          }),
        );
        await waitFor(
          () => manager.getSnapshot().activeGlobal === 0,
          "load-test reservations to be released",
          10_000,
        );
        const finalSnapshot = manager.getSnapshot();
        const latencyValues = responses
          .map((response) => response.firstResponseMs)
          .sort((left, right) => left - right);
        const p95Index = Math.max(
          0,
          Math.ceil(latencyValues.length * 0.95) - 1,
        );
        const firstSseEventLatencies = accepted
          .map((response) => response.firstSseEventMs)
          .sort((left, right) => left - right);
        const firstSseEventP95Index = Math.max(
          0,
          Math.ceil(firstSseEventLatencies.length * 0.95) - 1,
        );
        const metrics = {
          requested: batchSize,
          accepted: accepted.length,
          rejected: rejected.length,
          statusCodes: rejected.reduce((counts, response) => {
            counts[response.statusCode] = (counts[response.statusCode] ?? 0) + 1;
            return counts;
          }, {}),
          firstResponseLatencyMs: {
            min: Number(Math.min(...latencyValues).toFixed(2)),
            median: Number(
              latencyValues[Math.floor(latencyValues.length / 2)].toFixed(2),
            ),
            p95: Number(latencyValues[p95Index].toFixed(2)),
            max: Number(Math.max(...latencyValues).toFixed(2)),
          },
          firstSseEventLatencyMs: {
            min: Number(Math.min(...firstSseEventLatencies).toFixed(2)),
            p95: Number(
              firstSseEventLatencies[firstSseEventP95Index].toFixed(2),
            ),
            max: Number(Math.max(...firstSseEventLatencies).toFixed(2)),
          },
          acceptedStreamDurationMs: {
            min: Number(Math.min(...streamDurations).toFixed(2)),
            max: Number(Math.max(...streamDurations).toFixed(2)),
          },
          maxActiveStreams: activeSnapshot.activeGlobal,
          providerCalls,
          finalSnapshot,
          batchDurationMs: Number(
            (performance.now() - batchStartedAt).toFixed(2),
          ),
        };
        batchMetrics.push(metrics);

        assert.equal(accepted.length, expectedAccepted);
        assert.equal(rejected.length, batchSize - expectedAccepted);
        assert.ok(
          rejected.every(
            (response) =>
              response.statusCode === 429 &&
              response.code === "STREAM_CAPACITY_LIMIT_REACHED",
          ),
        );
        assert.equal(activeSnapshot.activeGlobal, expectedAccepted);
        assert.equal(providerCalls, expectedAccepted);
        assert.deepEqual(finalSnapshot, {
          activeGlobal: 0,
          activeByUser: {},
          activeByCompany: {},
          activeConversations: 0,
        });
      } finally {
        releaseProvider();
        clientAgent.destroy();
        await fastify.close();
      }
    }

    console.log("AI stream load metrics:", JSON.stringify(batchMetrics));
  });

  it("isolates concurrent User capacity reservations", async () => {
    const userIds = [
      "00000000-0000-4000-8000-000000000011",
      "00000000-0000-4000-8000-000000000012",
    ];
    const conversations = userIds.map((userId, index) => ({
      id: `00000000-0000-4000-8000-${String(index + 11).padStart(12, "0")}`,
      userId,
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    }));
    const fastify = Fastify();
    const companyIds = [
      "00000000-0000-4000-8000-000000000111",
      "00000000-0000-4000-8000-000000000112",
    ];
    addTestPrisma(
      fastify,
      conversations,
      new Map(userIds.map((userId, index) => [userId, [companyIds[index]]])),
    );
    fastify.decorate("authenticate", async (request) => {
      request.auth = { userId: request.headers["x-test-user"] };
    });
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 2,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const firstRequest = injectStream(
        fastify,
        "different-user-first",
        conversations[0].id,
        { "x-test-user": userIds[0] },
      );
      await waitFor(() => providerCalls === 1);
      const secondRequest = injectStream(
        fastify,
        "different-user-second",
        conversations[1].id,
        { "x-test-user": userIds[1] },
      );
      await waitFor(() => providerCalls === 2);

      releaseProvider();
      const [first, second] = await Promise.all([firstRequest, secondRequest]);
      assert.equal(first.statusCode, 200);
      assert.equal(second.statusCode, 200);
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("releases a failed capacity claim so the same idempotency key can retry", async () => {
    const firstConversation = {
      id: "00000000-0000-4000-8000-000000000004",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const secondConversation = {
      id: "00000000-0000-4000-8000-000000000005",
      userId: firstConversation.userId,
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, firstConversation.userId, [
      firstConversation,
      secondConversation,
    ]);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 1,
      maxUserStreams: 2,
      maxCompanyStreams: 2,
    });
    let providerCalls = 0;
    let releaseProvider;
    const providerGate = new Promise((resolve) => {
      releaseProvider = resolve;
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async () => {
        providerCalls += 1;
        if (providerCalls === 1) await providerGate;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const firstRequest = injectStream(
        fastify,
        "capacity-first-request",
        firstConversation.id,
      );
      await waitFor(() => providerCalls === 1);
      const rejected = await injectStream(
        fastify,
        "capacity-retryable-request",
        secondConversation.id,
      );
      assert.equal(rejected.statusCode, 429);
      assert.equal(
        rejected.json().error.code,
        "STREAM_CAPACITY_LIMIT_REACHED",
      );
      assert.equal(providerCalls, 1);

      releaseProvider();
      assert.equal((await firstRequest).statusCode, 200);
      const retried = await injectStream(
        fastify,
        "capacity-retryable-request",
        secondConversation.id,
      );
      assert.equal(retried.statusCode, 200);
      assert.equal(providerCalls, 2);
    } finally {
      releaseProvider();
      await fastify.close();
    }
  });

  it("releases the Idempotency claim when stream setup fails before Provider start", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000006",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, conversation.userId, [
      conversation,
    ]);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 2,
      maxUserStreams: 1,
      maxCompanyStreams: 2,
    });
    let failSetup = true;
    let providerCalls = 0;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: {
        acquire(options) {
          if (failSetup) {
            failSetup = false;
            throw new Error("Injected setup failure.");
          }
          return manager.acquire(options);
        },
      },
      fetchImpl: async () => {
        providerCalls += 1;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const first = await injectStream(
        fastify,
        "retry-after-setup-failure",
        conversation.id,
      );
      assert.equal(first.statusCode, 500);
      assert.equal(first.json().error.code, "INTERNAL_ERROR");
      assert.equal(providerCalls, 0);

      const retry = await injectStream(
        fastify,
        "retry-after-setup-failure",
        conversation.id,
      );
      assert.equal(retry.statusCode, 200);
      assert.equal(providerCalls, 1);
      assert.equal(manager.getSnapshot().activeGlobal, 0);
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
      request.auth = { userId: "00000000-0000-4000-8000-000000000001" };
    });
    addTestPrisma(fastify);
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async (_url, options) => {
        assert.equal(JSON.parse(options.body).stream, true);
        return openAiStreamResponse([output.slice(0, 40), output.slice(40)]);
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

  it("streams a four-StatCard sales dashboard through the chat route", async () => {
    const dashboard = {
      type: "grid",
      columns: 2,
      gap: "md",
      title: "داشبورد فروش",
      children: [
        {
          type: "card",
          title: "درآمد روزانه",
          description: "مجموع فروش ثبت‌شده امروز",
          children: [
            {
              type: "custom",
              component: "StatCard",
              props: {
                label: "فروش امروز",
                value: 125000000,
                trend: "+12%",
                hint: "نسبت به دیروز",
              },
            },
          ],
        },
        {
          type: "card",
          title: "سفارش‌ها",
          description: "سفارش‌های ثبت‌شده امروز",
          children: [
            {
              type: "custom",
              component: "StatCard",
              props: { label: "تعداد سفارش‌ها", value: 48 },
            },
          ],
        },
        {
          type: "card",
          title: "سبد خرید",
          description: "میانگین ارزش هر سفارش",
          children: [
            {
              type: "custom",
              component: "StatCard",
              props: { label: "میانگین سبد خرید", value: 2604166 },
            },
          ],
        },
        {
          type: "card",
          title: "مشتریان جدید",
          description: "مشتریان اضافه‌شده امروز",
          children: [
            {
              type: "custom",
              component: "StatCard",
              props: { label: "مشتری جدید", value: 12 },
            },
          ],
        },
      ],
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify);
    let providerCalls = 0;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async (_url, options) => {
        providerCalls += 1;
        const requestBody = JSON.parse(options.body);
        assert.equal(requestBody.stream, true);
        assert.equal(
          requestBody.tools[0].function.name,
          "submit_content_blocks",
        );
        return openAiStreamResponse([JSON.stringify({ blocks: [dashboard] })]);
      },
    });

    try {
      const response = await fastify.inject({
        method: "POST",
        url: "/api/chat/stream",
        headers: { "idempotency-key": "sales-dashboard-four-stat-cards" },
        payload: {
          messages: [{ role: "user", content: "Show a sales dashboard" }],
        },
      });
      const events = parseSSEBody(response.body);
      const eventNames = events.map((event) => event.event);
      const finalEvent = events.at(-1);
      const finalMessage = finalEvent?.data?.payload?.message;

      assert.equal(response.statusCode, 200);
      assert.match(response.headers["content-type"], /^text\/event-stream/);
      assert.equal(providerCalls, 1);
      assert.deepEqual(eventNames, [
        "message.started",
        "block.started",
        "block.completed",
        "message.completed",
      ]);
      assert.ok(
        events.every(
          (event, index) =>
            event.data.schemaVersion === "1.1" &&
            event.data.event === event.event &&
            event.data.sequence === index + 1 &&
            event.id === `${event.data.requestId}:${event.data.sequence}`,
        ),
      );
      assert.equal(finalMessage.status, "complete");
      assert.deepEqual(validateAIResponse(finalMessage), []);
      assert.equal(finalMessage.blocks.length, 1);

      const [grid] = finalMessage.blocks;
      assert.equal(grid.type, "grid");
      assert.equal(grid.status, "complete");
      assert.equal(grid.content.title, "داشبورد فروش");
      assert.equal(grid.content.children.length, 4);
      const cards = grid.content.children;
      assert.ok(cards.every((card) => card.type === "card" && card.status === "complete"));
      assert.ok(
        cards.every(
          (card) =>
            card.content.children.length === 1 &&
            card.content.children[0].type === "custom" &&
            card.content.children[0].status === "complete" &&
            card.content.children[0].content.component === "StatCard",
        ),
      );
      assert.deepEqual(
        cards.map((card) => card.content.children[0].content.props.label),
        ["فروش امروز", "تعداد سفارش‌ها", "میانگین سبد خرید", "مشتری جدید"],
      );
      assert.equal(eventNames.includes("block.invalid"), false);
    } finally {
      await fastify.close();
    }
  });

  it("publishes malformed completed JSON as an invalid fallback block", async () => {
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify);
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () =>
        openAiStreamResponse(['{"blocks":[{"type":"text","content":"partial"']),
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
    addAuthenticatedStreamTestContext(fastify);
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
    addAuthenticatedStreamTestContext(fastify);
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      fetchImpl: async () =>
        openAiStreamResponse(
          [
            JSON.stringify({
              blocks: [{ type: "text", content: "incomplete" }],
            }),
          ],
          { done: false },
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
        openAiStreamResponse([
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
      fetchImpl: async () => openAiStreamResponse([output]),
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

  it("propagates Provider timeout and releases every reservation for a retry", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000161",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify, conversation.userId, [
      conversation,
    ]);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 1,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    let providerCalls = 0;
    let providerAborted = false;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      streamConfig: { providerTimeoutMs: 20 },
      fetchImpl: async (_url, { signal }) => {
        providerCalls += 1;
        if (providerCalls > 1) {
          return openAiStreamResponse([
            JSON.stringify({ blocks: [{ type: "text", content: "Recovered" }] }),
          ]);
        }
        return new Promise((resolve, reject) => {
          const rejectOnAbort = () => {
            providerAborted = true;
            const error = new Error("Mock Provider received abort.");
            error.name = "AbortError";
            reject(error);
          };
          if (signal.aborted) rejectOnAbort();
          else signal.addEventListener("abort", rejectOnAbort, { once: true });
        });
      },
    });

    try {
      const timedOut = await injectStream(
        fastify,
        "provider-timeout-first",
        conversation.id,
      );
      const events = parseSSEBody(timedOut.body);
      const errorEvent = events.find((event) => event.event === "message.error");

      assert.equal(timedOut.statusCode, 200);
      assert.equal(providerAborted, true);
      assert.equal(errorEvent.data.payload.error.code, "UPSTREAM_TIMEOUT");
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });

      const retry = await injectStream(
        fastify,
        "provider-timeout-retry",
        conversation.id,
      );
      assert.equal(retry.statusCode, 200);
      assert.equal(providerCalls, 2);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
    } finally {
      await fastify.close();
    }
  });

  it("times out backpressure when the client stops consuming SSE data", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000162",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const logLines = [];
    const fastify = Fastify({
      logger: {
        level: "warn",
        stream: { write: (line) => logLines.push(line) },
      },
    });
    addAuthenticatedStreamTestContext(fastify, conversation.userId, [
      conversation,
    ]);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 1,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    let providerAborted = false;
    fastify.addHook("onRequest", (request, reply, done) => {
      if (request.raw.url !== "/api/chat/stream") {
        done();
        return;
      }
      const originalWrite = reply.raw.write;
      let eventWrites = 0;
      reply.raw.write = function (chunk, ...args) {
        if (typeof chunk === "string" && chunk.startsWith("id:")) {
          eventWrites += 1;
          if (eventWrites > 1) return false;
        }
        return originalWrite.call(this, chunk, ...args);
      };
      done();
    });
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      streamConfig: { backpressureTimeoutMs: 20 },
      fetchImpl: async (_url, { signal }) => {
        signal.addEventListener(
          "abort",
          () => {
            providerAborted = true;
          },
          { once: true },
        );
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "Backpressure" }] }),
        ]);
      },
    });

    const address = await fastify.listen({ host: "127.0.0.1", port: 0 });
    try {
      const response = await fetch(`${address}/api/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": "backpressure-timeout",
        },
        body: JSON.stringify({
          conversationId: conversation.id,
          messages,
        }),
      });
      const reader = response.body.getReader();
      const firstEvent = await reader.read();
      assert.match(new TextDecoder().decode(firstEvent.value), /message\.started/);
      await waitFor(() => manager.getSnapshot().activeGlobal === 0);

      assert.equal(response.status, 200);
      assert.equal(providerAborted, true);
      assert.ok(
        logLines.some((line) => line.includes("AI chat stream backpressure timed out.")),
      );
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });

      while (!(await reader.read()).done) {
        // Drain only after the timeout has released the stream resources.
      }
    } finally {
      await fastify.close();
    }
  });

  it("logs cleanup failures and still releases capacity, locks, and idempotency state", async () => {
    const conversation = {
      id: "00000000-0000-4000-8000-000000000163",
      userId: "00000000-0000-4000-8000-000000000001",
      createdAt: new Date("2026-12-08T00:00:00.000Z"),
    };
    const logLines = [];
    const fastify = Fastify({
      logger: {
        level: "error",
        stream: { write: (line) => logLines.push(line) },
      },
    });
    addAuthenticatedStreamTestContext(fastify, conversation.userId, [
      conversation,
    ]);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 1,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    let providerCalls = 0;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: {
        acquire(options) {
          const reservation = manager.acquire(options);
          return {
            ...reservation,
            releaseOnce() {
              reservation.releaseOnce();
              throw new Error("Injected cleanup failure.");
            },
          };
        },
      },
      fetchImpl: async () => {
        providerCalls += 1;
        return openAiStreamResponse([
          JSON.stringify({ blocks: [{ type: "text", content: "OK" }] }),
        ]);
      },
    });

    try {
      const first = await injectStream(
        fastify,
        "cleanup-failure-first",
        conversation.id,
      );
      const cleanupLog = logLines
        .map((line) => JSON.parse(line))
        .find(
          (line) =>
            line.msg === "AI chat stream cleanup failed." &&
            line.cleanup === "stream reservation",
        );
      assert.equal(first.statusCode, 200);
      assert.ok(cleanupLog);
      assert.equal(cleanupLog.err.name, "Error");
      assert.equal(cleanupLog.err.message, "Injected cleanup failure.");
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });

      const duplicate = await injectStream(
        fastify,
        "cleanup-failure-first",
        conversation.id,
      );
      assert.equal(duplicate.statusCode, 409);

      const retry = await injectStream(
        fastify,
        "cleanup-failure-retry",
        conversation.id,
      );
      assert.equal(retry.statusCode, 200);
      assert.equal(providerCalls, 2);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
    } finally {
      await fastify.close();
    }
  });

  it("aborts the provider stream when the frontend disconnects", async () => {
    const fastify = Fastify();
    addAuthenticatedStreamTestContext(fastify);
    const manager = createStreamCapacityManager({
      maxGlobalStreams: 1,
      maxUserStreams: 1,
      maxCompanyStreams: 1,
    });
    let providerAborted = false;
    await fastify.register(aiStudioRoutes, {
      prefix: "/api",
      env: providerEnv,
      streamManager: manager,
      fetchImpl: async (_url, { signal }) => {
        signal.addEventListener(
          "abort",
          () => {
            providerAborted = true;
          },
          { once: true },
        );
        const firstEvent = new TextEncoder().encode(
          'data: {"choices":[{"delta":{"content":"x"}}]}\n\n',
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
      await waitFor(() => manager.getSnapshot().activeGlobal === 0);
      assert.deepEqual(manager.getSnapshot(), {
        activeGlobal: 0,
        activeByUser: {},
        activeByCompany: {},
        activeConversations: 0,
      });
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
        openAiStreamResponse(['{"employeeId":"42"}'], {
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
