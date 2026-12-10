import { randomUUID } from "node:crypto";
import {
  ChatServiceError,
  createStreamTerminalErrorEvent,
  generateChatCompletion,
  streamChatResponse,
} from "./chat.service.js";
import { AI_RESPONSE_SCHEMA_VERSION } from "./content-normalizer.js";
import { created } from "../../utils/response.js";
import {
  createStreamCapacityManager,
  readStreamConfiguration,
} from "./stream-capacity-manager.js";
import { SYSTEM_ROLE_CODES } from "../rbac/permissions.catalog.js";

const IDEMPOTENCY_WINDOW_MS = 10 * 60 * 1000;
const MAX_IDEMPOTENCY_KEYS = 1000;
const idempotencyKeys = new Map();
let processCapacityManager;
let processCapacityConfiguration;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const ownerToken = Symbol(scopedKey);
  idempotencyKeys.set(scopedKey, { expiresAt: null, ownerToken });
  return { status: "accepted", ownerToken };
}

function finishIdempotencyKey(scope, key, ownerToken) {
  const entry = idempotencyKeys.get(`${scope}:${key}`);
  if (entry?.ownerToken === ownerToken) {
    entry.expiresAt = Date.now() + IDEMPOTENCY_WINDOW_MS;
  }
}

function releaseIdempotencyKey(scope, key, ownerToken) {
  const scopedKey = `${scope}:${key}`;
  if (idempotencyKeys.get(scopedKey)?.ownerToken === ownerToken) {
    idempotencyKeys.delete(scopedKey);
  }
}

function getProcessCapacityManager(configuration) {
  if (!processCapacityManager) {
    processCapacityManager = createStreamCapacityManager(configuration);
    processCapacityConfiguration = configuration;
    return processCapacityManager;
  }

  if (
    processCapacityConfiguration.maxGlobalStreams !==
      configuration.maxGlobalStreams ||
    processCapacityConfiguration.maxUserStreams !==
      configuration.maxUserStreams ||
    processCapacityConfiguration.maxCompanyStreams !==
      configuration.maxCompanyStreams
  ) {
    throw new Error(
      "AI stream capacity settings must be consistent across route registrations.",
    );
  }

  return processCapacityManager;
}

async function resolveChatCompanyContext(prisma, userId) {
  const adminAssignments = await prisma.userCompanyRole.findMany({
    where: {
      userId,
      companyId: { not: null },
      company: { is: { isActive: true } },
      role: {
        is: {
          companyId: null,
          code: SYSTEM_ROLE_CODES.COMPANY_ADMIN,
        },
      },
    },
    select: { companyId: true },
  });
  const adminCompanyIds = [
    ...new Set(adminAssignments.map((assignment) => assignment.companyId)),
  ];

  if (adminCompanyIds.length === 1) return adminCompanyIds[0];
  if (adminCompanyIds.length > 1) {
    throw new ChatServiceError("Company context is ambiguous.", 409, {
      code: "COMPANY_CONTEXT_AMBIGUOUS",
      retryable: false,
    });
  }

  const [roleAssignments, scopeAssignments] = await Promise.all([
    prisma.userCompanyRole.findMany({
      where: {
        userId,
        companyId: { not: null },
        company: { is: { isActive: true } },
      },
      select: { companyId: true },
    }),
    prisma.userPositionScope.findMany({
      where: {
        userId,
        company: { is: { isActive: true } },
      },
      select: { companyId: true },
    }),
  ]);
  const companyIds = [
    ...new Set([
      ...roleAssignments.map((assignment) => assignment.companyId),
      ...scopeAssignments.map((assignment) => assignment.companyId),
    ]),
  ];

  if (companyIds.length === 1) return companyIds[0];
  if (companyIds.length > 1) {
    throw new ChatServiceError("Company context is ambiguous.", 409, {
      code: "COMPANY_CONTEXT_AMBIGUOUS",
      retryable: false,
    });
  }

  throw new ChatServiceError("A valid company context is required.", 403, {
    code: "COMPANY_CONTEXT_REQUIRED",
    retryable: false,
  });
}

function eventFrame(event) {
  const id = `${event.requestId}:${event.sequence}`;
  return `id: ${id}\nevent: ${event.event}\ndata: ${JSON.stringify(event)}\n\n`;
}

async function writeFrame(reply, frame, timeoutMs, logger) {
  const response = reply.raw;
  if (response.destroyed || response.writableEnded) {
    return { writable: false, reason: "closed" };
  }
  if (response.write(frame)) return { writable: true };

  return new Promise((resolve, reject) => {
    let settled = false;
    let timeout;
    const cleanup = (label, action) => {
      try {
        action();
      } catch (error) {
        logger.error(
          {
            err: {
              name: error?.name,
              message: error?.message ?? String(error),
            },
            cleanup: label,
          },
          "AI chat stream cleanup failed.",
        );
      }
    };
    const settle = (result, error) => {
      if (settled) return;
      settled = true;
      if (timeout) cleanup("backpressure timeout", () => clearTimeout(timeout));
      cleanup("drain listener", () => response.removeListener("drain", onDrain));
      cleanup("close listener", () => response.removeListener("close", onClose));
      if (error) reject(error);
      else resolve(result);
    };
    const onDrain = () =>
      settle({
        writable: !response.destroyed && !response.writableEnded,
        reason: "drained",
      });
    const onClose = () => settle({ writable: false, reason: "closed" });

    try {
      timeout = setTimeout(
        () => settle({ writable: false, reason: "timeout" }),
        timeoutMs,
      );
      response.once("drain", onDrain);
      response.once("close", onClose);
      if (response.destroyed || response.writableEnded) onClose();
    } catch (error) {
      settle(null, error);
    }
  });
}

function toChatError(error) {
  return error instanceof ChatServiceError
    ? error
    : new ChatServiceError("Internal server error.", 500, {
        code: "INTERNAL_ERROR",
        retryable: false,
      });
}

function sendChatError(reply, requestId, error) {
  const serviceError = toChatError(error);
  return reply.code(serviceError.status).send({
    schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
    requestId,
    status: "error",
    error: {
      code: serviceError.code,
      message: serviceError.message,
      retryable: serviceError.retryable,
    },
  });
}

function isPrismaUniqueViolation(error) {
  return error?.code === "P2002";
}

async function findOrCreateLegacyConversation(prisma, userId, legacyKey) {
  const where =
    legacyKey === null
      ? { legacyOwnerId: userId }
      : { userId, legacyConversationKey: legacyKey };
  const existing = await prisma.aiStudioConversation.findFirst({ where });
  if (existing) return existing;

  const data = {
    id: randomUUID(),
    userId,
    ...(legacyKey === null
      ? { legacyOwnerId: userId }
      : { legacyConversationKey: legacyKey }),
  };
  try {
    return await prisma.aiStudioConversation.create({ data });
  } catch (error) {
    if (!isPrismaUniqueViolation(error)) throw error;
    const racedConversation = await prisma.aiStudioConversation.findFirst({
      where,
    });
    if (racedConversation) return racedConversation;
    throw error;
  }
}

async function resolveConversation(prisma, userId, requestedId) {
  if (requestedId === undefined) {
    return findOrCreateLegacyConversation(prisma, userId, null);
  }

  if (UUID_PATTERN.test(requestedId)) {
    const storedId = await prisma.aiStudioConversation.findFirst({
      where: { id: requestedId },
    });
    if (!storedId || storedId.userId !== userId) {
      throw new ChatServiceError("Conversation was not found.", 404, {
        code: "CONVERSATION_NOT_FOUND",
        retryable: false,
      });
    }
    return storedId;
  }

  return findOrCreateLegacyConversation(prisma, userId, requestedId);
}

export default async function aiStudioRoutes(
  fastify,
  { env, fetchImpl, streamManager, streamConfig } = {},
) {
  const configuredStream = readStreamConfiguration();
  const capacityManager =
    streamManager ??
    getProcessCapacityManager(configuredStream);
  const backpressureTimeoutMs =
    streamConfig?.backpressureTimeoutMs ??
    configuredStream.backpressureTimeoutMs;

  fastify.post(
    "/chat/conversations",
    {
      preHandler: fastify.authenticate,
      config: {
        rateLimit: {
          max: 20,
          timeWindow: "1 minute",
        },
      },
    },
    async (request, reply) => {
      const userId = request.auth?.userId;
      if (!userId) {
        return reply.code(401).send({
          success: false,
          message: "Authentication is required.",
          code: "UNAUTHORIZED",
        });
      }

      const conversation = await fastify.prisma.aiStudioConversation.create({
        data: {
          id: randomUUID(),
          userId,
        },
      });
      return created(
        reply,
        {
          conversationId: conversation.id,
          createdAt: conversation.createdAt,
        },
        "Conversation created.",
      );
    },
  );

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
      preHandler: [
        fastify.authenticate,
        async (request, reply) => {
          if (!request.auth?.userId) {
            return reply.code(401).send({
              schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
              requestId: request.id,
              status: "error",
              error: {
                code: "UNAUTHORIZED",
                message: "Authentication is required.",
                retryable: false,
              },
            });
          }
        },
      ],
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

      const messageId = randomUUID();
      const scope = String(request.auth.userId);
      const claim = claimIdempotencyKey(scope, idempotencyKey);
      if (claim === "duplicate" || claim === "capacity") {
        const duplicate = claim === "duplicate";
        return reply.code(duplicate ? 409 : 503).send({
          schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
          requestId,
          status: "error",
          error: {
            code: duplicate
              ? "DUPLICATE_STREAM_REQUEST"
              : "IDEMPOTENCY_CAPACITY_REACHED",
            message: duplicate
              ? "This streaming request has already been accepted."
              : "The streaming request capacity is temporarily full.",
            retryable: !duplicate,
          },
        });
      }

      const idempotencyOwnerToken = claim.ownerToken;
      const response = reply.raw;
      const terminalStreamEvents = new Set([
        "message.completed",
        "message.error",
        "message.cancelled",
      ]);
      let abortController;
      let conversation;
      let companyId;
      let reservation;
      let streamIterator;
      let startEvent;
      let lastStreamEvent;
      let heartbeat;
      let requestAbortListenerAdded = false;
      let responseCloseListenerAdded = false;
      let responseHijacked = false;
      let providerStarted = false;
      let iteratorFinished = false;
      let cleanupPromise;

      const logCleanupFailure = (label, error) => {
        request.log.error(
          {
            err: {
              name: error?.name,
              message: error?.message ?? String(error),
            },
            cleanup: label,
          },
          "AI chat stream cleanup failed.",
        );
      };
      const cleanupStep = async (label, action) => {
        try {
          await action();
        } catch (error) {
          logCleanupFailure(label, error);
        }
      };
      const abortOnDisconnect = () => {
        if (!response.writableEnded && abortController) {
          abortController.abort();
        }
      };
      const releaseOnce = () => {
        if (cleanupPromise) return cleanupPromise;
        cleanupPromise = (async () => {
          if (heartbeat) {
            await cleanupStep("heartbeat", () => clearInterval(heartbeat));
          }
          if (requestAbortListenerAdded) {
            await cleanupStep("request abort listener", () =>
              request.raw.removeListener("aborted", abortOnDisconnect),
            );
          }
          if (responseCloseListenerAdded) {
            await cleanupStep("response close listener", () =>
              response.removeListener("close", abortOnDisconnect),
            );
          }
          if (streamIterator && !iteratorFinished) {
            await cleanupStep("provider iterator", async () => {
              await streamIterator.return?.();
            });
          }
          if (abortController) {
            await cleanupStep("abort controller", () =>
              abortController.abort(),
            );
          }
          if (reservation) {
            await cleanupStep("stream reservation", () =>
              reservation.releaseOnce(),
            );
          }
          await cleanupStep("idempotency entry", () => {
            if (providerStarted) {
              finishIdempotencyKey(
                scope,
                idempotencyKey,
                idempotencyOwnerToken,
              );
            } else {
              releaseIdempotencyKey(
                scope,
                idempotencyKey,
                idempotencyOwnerToken,
              );
            }
          });
          if (
            responseHijacked &&
            !response.destroyed &&
            !response.writableEnded
          ) {
            await cleanupStep("response end", () => response.end());
          }
        })();
        return cleanupPromise;
      };

      try {
        companyId = await resolveChatCompanyContext(
          fastify.prisma,
          request.auth.userId,
        );
        conversation = await resolveConversation(
          fastify.prisma,
          request.auth.userId,
          request.body.conversationId,
        );
        const acquisition = capacityManager.acquire({
          requestId,
          userId: request.auth.userId,
          companyId,
          conversationId: conversation.id,
        });
        if (!acquisition.acquired) {
          if (acquisition.reason === "conversation") {
            throw new ChatServiceError(
              "Another stream is already active for this conversation.",
              409,
              {
                code: "CONVERSATION_STREAM_LOCKED",
                retryable: true,
              },
            );
          }
          throw new ChatServiceError(
            "The active stream capacity has been reached.",
            429,
            {
              code: "STREAM_CAPACITY_LIMIT_REACHED",
              retryable: true,
            },
          );
        }
        reservation = acquisition;
        abortController = new AbortController();
        request.raw.once("aborted", abortOnDisconnect);
        requestAbortListenerAdded = true;
        response.once("close", abortOnDisconnect);
        responseCloseListenerAdded = true;

        streamIterator = streamChatResponse(request.body.messages, {
          env,
          fetchImpl,
          signal: abortController.signal,
          requestId,
          messageId,
          timeoutMs: streamConfig?.providerTimeoutMs,
        })[Symbol.asyncIterator]();
        const firstResult = await streamIterator.next();
        if (firstResult.done || firstResult.value?.event !== "message.started") {
          throw new Error("Chat stream did not produce its start event.");
        }
        startEvent = {
          ...firstResult.value,
          payload: {
            ...firstResult.value.payload,
            metadata: {
              ...firstResult.value.payload.metadata,
              conversationId: conversation.id,
            },
          },
        };

        reply.hijack();
        responseHijacked = true;
        response.writeHead(200, {
          ...reply.getHeaders(),
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
        });
        response.flushHeaders?.();

        heartbeat = setInterval(() => {
          if (
            !response.destroyed &&
            !response.writableEnded &&
            response.headersSent &&
            !response.writableNeedDrain
          ) {
            try {
              response.write(": heartbeat\n\n");
            } catch (error) {
              request.log.error(
                { err: { name: error?.name } },
                "AI chat heartbeat write failed.",
              );
              abortController.abort();
            }
          }
        }, 15_000);
        heartbeat.unref?.();

        lastStreamEvent = startEvent;
        const startWrite = await writeFrame(
          reply,
          eventFrame(startEvent),
          backpressureTimeoutMs,
          request.log,
        );
        if (!startWrite.writable) {
          abortController.abort();
        } else {
          providerStarted = true;
        }

        while (startWrite.writable && !iteratorFinished) {
          const result = await streamIterator.next();
          if (result.done) {
            iteratorFinished = true;
            break;
          }

          const event = result.value;
          lastStreamEvent = event;
          const writeResult = await writeFrame(
            reply,
            eventFrame(event),
            backpressureTimeoutMs,
            request.log,
          );
          if (!writeResult.writable) {
            if (writeResult.reason === "timeout") {
              request.log.warn(
                { requestId, timeoutMs: backpressureTimeoutMs },
                "AI chat stream backpressure timed out.",
              );
            }
            abortController.abort();
            break;
          }
          if (terminalStreamEvents.has(event.event)) break;
        }
      } catch (error) {
        if (!(error instanceof ChatServiceError)) {
          request.log.error(
            { err: { name: error?.name, code: error?.code } },
            "AI chat stream failed.",
          );
        }
        if (!responseHijacked) {
          return sendChatError(reply, requestId, error);
        }

        const serviceError = toChatError(error);
        if (!response.headersSent && !response.destroyed) {
          await cleanupStep("setup error response", () => {
            response.writeHead(serviceError.status, {
              "Content-Type": "application/json; charset=utf-8",
            });
            response.end(
              JSON.stringify({
                schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
                requestId,
                status: "error",
                error: {
                  code: serviceError.code,
                  message: serviceError.message,
                  retryable: serviceError.retryable,
                },
              }),
            );
          });
          return;
        }
        if (!lastStreamEvent && startEvent) {
          lastStreamEvent = startEvent;
          await cleanupStep("setup error start event", async () => {
            await writeFrame(
              reply,
              eventFrame(startEvent),
              backpressureTimeoutMs,
              request.log,
            );
          });
        }
        if (
          lastStreamEvent &&
          !terminalStreamEvents.has(lastStreamEvent.event) &&
          !response.destroyed &&
          !response.writableEnded
        ) {
          await cleanupStep("terminal error event", async () => {
            await writeFrame(
              reply,
              eventFrame(
                createStreamTerminalErrorEvent({
                  requestId: lastStreamEvent.requestId,
                  messageId: lastStreamEvent.messageId,
                  sequence: lastStreamEvent.sequence + 1,
                  serviceError,
                }),
              ),
              backpressureTimeoutMs,
              request.log,
            );
          });
        }
      } finally {
        await releaseOnce();
      }
    },
  );
}
