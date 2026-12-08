import { randomUUID } from "node:crypto";
import {
  ChatServiceError,
  generateChatCompletion,
  streamChatResponse,
} from "./chat.service.js";
import { AI_RESPONSE_SCHEMA_VERSION } from "./content-normalizer.js";

const IDEMPOTENCY_WINDOW_MS = 10 * 60 * 1000;
const MAX_IDEMPOTENCY_KEYS = 1000;
const idempotencyKeys = new Map();

const chatRequestSchema = {
  type: "object",
  required: ["messages"],
  additionalProperties: false,
  properties: {
    messages: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: {
        type: "object",
        required: ["role", "content"],
        additionalProperties: false,
        properties: {
          role: { type: "string", enum: ["user", "assistant"] },
          content: { type: "string", minLength: 1, maxLength: 8000 },
        },
      },
    },
    conversationId: { type: "string", minLength: 1, maxLength: 128 },
  },
};

function claimIdempotencyKey(scope, key) {
  const now = Date.now();
  for (const [storedKey, entry] of idempotencyKeys) {
    if (entry.expiresAt !== null && entry.expiresAt <= now) {
      idempotencyKeys.delete(storedKey);
    }
  }
  const scopedKey = `${scope}:${key}`;
  if (idempotencyKeys.has(scopedKey)) return "duplicate";

  while (idempotencyKeys.size >= MAX_IDEMPOTENCY_KEYS) {
    const removableKey = [...idempotencyKeys].find(
      ([, entry]) => entry.expiresAt !== null,
    )?.[0];
    if (!removableKey) return "capacity";
    idempotencyKeys.delete(removableKey);
  }
  idempotencyKeys.set(scopedKey, { expiresAt: null });
  return "accepted";
}

function finishIdempotencyKey(scope, key) {
  const entry = idempotencyKeys.get(`${scope}:${key}`);
  if (entry) entry.expiresAt = Date.now() + IDEMPOTENCY_WINDOW_MS;
}

function eventFrame(event) {
  const id = `${event.requestId}:${event.sequence}`;
  return `id: ${id}\nevent: ${event.event}\ndata: ${JSON.stringify(event)}\n\n`;
}

async function writeFrame(reply, frame) {
  const response = reply.raw;
  if (response.destroyed || response.writableEnded) return false;
  if (response.write(frame)) return true;

  return new Promise((resolve) => {
    const cleanup = () => {
      response.removeListener("drain", onDrain);
      response.removeListener("close", onClose);
    };
    const onDrain = () => {
      cleanup();
      resolve(!response.destroyed && !response.writableEnded);
    };
    const onClose = () => {
      cleanup();
      resolve(false);
    };
    response.once("drain", onDrain);
    response.once("close", onClose);
    if (response.destroyed || response.writableEnded) onClose();
  });
}

export default async function aiStudioRoutes(
  fastify,
  { env, fetchImpl } = {},
) {
  fastify.post(
    "/chat",
    {
      bodyLimit: 100_000,
      schema: { body: chatRequestSchema },
      preHandler: fastify.authenticate,
      config: {
        rateLimit: {
          max: 20,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, reply) => {
      const requestId = request.id;
      const messageId = randomUUID();
      try {
        const result = await generateChatCompletion(request.body.messages, {
          env,
          fetchImpl,
          requestId,
          messageId,
        });

        return reply.send(result.response);
      } catch (error) {
        if (error instanceof ChatServiceError) {
          return reply.code(error.status).send({
            schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
            requestId,
            status: "error",
            error: {
              code: error.code,
              message: error.message,
              retryable: error.retryable,
            },
          });
        }

        request.log.error({ err: { name: error?.name } }, "Chat request failed");
        return reply.code(500).send({
          schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
          requestId,
          status: "error",
          error: {
            code: "INTERNAL_ERROR",
            message: "Internal server error.",
            retryable: false,
          },
        });
      }
    },
  );

  fastify.post(
    "/chat/stream",
    {
      bodyLimit: 100_000,
      schema: { body: chatRequestSchema },
      preHandler: fastify.authenticate,
      config: {
        rateLimit: {
          max: 20,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, reply) => {
      const requestId = request.id;
      const idempotencyKey = request.headers["idempotency-key"];
      if (
        typeof idempotencyKey !== "string" ||
        idempotencyKey.length > 128 ||
        !/^[A-Za-z0-9._:-]+$/.test(idempotencyKey)
      ) {
        return reply.code(400).send({
          schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
          requestId,
          status: "error",
          error: {
            code: "INVALID_IDEMPOTENCY_KEY",
            message: "A valid Idempotency-Key header is required.",
            retryable: false,
          },
        });
      }

      const scope =
        request.user?.id ?? request.user?.sub ?? request.ip ?? "anonymous";
      const claim = claimIdempotencyKey(String(scope), idempotencyKey);
      if (claim !== "accepted") {
        return reply.code(claim === "duplicate" ? 409 : 503).send({
          schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
          requestId,
          status: "error",
          error: {
            code:
              claim === "duplicate"
                ? "DUPLICATE_STREAM_REQUEST"
                : "IDEMPOTENCY_CAPACITY_REACHED",
            message:
              claim === "duplicate"
                ? "This streaming request has already been accepted."
                : "The streaming request capacity is temporarily full.",
            retryable: claim !== "duplicate",
          },
        });
      }

      const messageId = randomUUID();
      const abortController = new AbortController();
      const response = reply.raw;
      const abortOnDisconnect = () => {
        if (!response.writableEnded) abortController.abort();
      };
      request.raw.once("aborted", abortOnDisconnect);
      response.once("close", abortOnDisconnect);

      reply.hijack();
      response.writeHead(200, {
        ...reply.getHeaders(),
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      response.flushHeaders?.();

      const heartbeat = setInterval(() => {
        if (
          !response.destroyed &&
          !response.writableEnded &&
          !response.writableNeedDrain
        ) {
          response.write(": heartbeat\n\n");
        }
      }, 15_000);
      heartbeat.unref?.();

      try {
        for await (const event of streamChatResponse(request.body.messages, {
          env,
          fetchImpl,
          signal: abortController.signal,
          requestId,
          messageId,
        })) {
          const writable = await writeFrame(reply, eventFrame(event));
          if (!writable) {
            abortController.abort();
            break;
          }
          if (
            event.event === "message.completed" ||
            event.event === "message.error" ||
            event.event === "message.cancelled"
          ) {
            break;
          }
        }
      } catch (error) {
        request.log.error(
          { err: { name: error?.name } },
          "AI chat stream failed.",
        );
      } finally {
        clearInterval(heartbeat);
        request.raw.removeListener("aborted", abortOnDisconnect);
        response.removeListener("close", abortOnDisconnect);
        finishIdempotencyKey(String(scope), idempotencyKey);
        if (!response.destroyed && !response.writableEnded) response.end();
      }
    },
  );
}
