import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import { randomUUID } from "node:crypto";

/**
 * Focused ownership checks complementing tests/ai-studio-chat.test.js
 */

let app;
let conversations;

beforeEach(async () => {
  conversations = new Map();

  app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    if (error.statusCode) {
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  });
  app.decorate("prisma", {
    aiStudioConversation: {
      findFirst: async ({ where }) => {
        if (where.id) {
          return conversations.get(where.id) ?? null;
        }
        if (where.userId !== undefined && where.legacyClientId === null) {
          for (const row of conversations.values()) {
            if (row.userId === where.userId && row.legacyClientId === null) {
              return row;
            }
          }
        }
        return null;
      },
      create: async ({ data }) => {
        const row = { ...data, createdAt: new Date() };
        conversations.set(row.id, row);
        return row;
      },
    },
  });

  app.decorate("authenticate", async (request, reply) => {
    const userId = request.headers["x-test-user"];
    if (!userId) {
      return reply.code(401).send({ success: false, code: "UNAUTHORIZED" });
    }
    request.auth = { userId };
  });

  const UUID_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  const resolveConversation = async (userId, requestedId) => {
    if (UUID_PATTERN.test(requestedId)) {
      const stored = await app.prisma.aiStudioConversation.findFirst({
        where: { id: requestedId },
      });
      if (!stored || stored.userId !== userId) {
        const error = new Error("Conversation was not found.");
        error.statusCode = 404;
        error.code = "CONVERSATION_NOT_FOUND";
        throw error;
      }
      return stored;
    }
    return null;
  };

  app.post("/chat-test", { preHandler: app.authenticate }, async (request, reply) => {
    const userId = request.auth.userId;
    const conversationId = request.body?.conversationId;
    await resolveConversation(userId, conversationId);
    return reply.send({ success: true });
  });

  app.post("/chat-test/create", { preHandler: app.authenticate }, async (request, reply) => {
    const conversation = await app.prisma.aiStudioConversation.create({
      data: { id: randomUUID(), userId: request.auth.userId },
    });
    return reply.code(201).send({ conversationId: conversation.id });
  });

  await app.ready();
});

afterEach(async () => {
  await app?.close();
});

test("user B cannot access user A conversation by id", async () => {
  const createResponse = await app.inject({
    method: "POST",
    url: "/chat-test/create",
    headers: { "x-test-user": "user-a" },
  });
  const conversationId = createResponse.json().conversationId;

  const response = await app.inject({
    method: "POST",
    url: "/chat-test",
    headers: { "x-test-user": "user-b" },
    payload: { conversationId },
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().code, "CONVERSATION_NOT_FOUND");
});

test("user A can access own conversation", async () => {
  const createResponse = await app.inject({
    method: "POST",
    url: "/chat-test/create",
    headers: { "x-test-user": "user-a" },
  });
  const conversationId = createResponse.json().conversationId;

  const response = await app.inject({
    method: "POST",
    url: "/chat-test",
    headers: { "x-test-user": "user-a" },
    payload: { conversationId },
  });

  assert.equal(response.statusCode, 200);
});

test("body userId cannot override authenticated owner on create", async () => {
  const createResponse = await app.inject({
    method: "POST",
    url: "/chat-test/create",
    headers: { "x-test-user": "user-a" },
    payload: { userId: "user-b" },
  });
  const conversationId = createResponse.json().conversationId;
  const row = conversations.get(conversationId);
  assert.equal(row.userId, "user-a");
});