import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import {
  changePassword as changeAuthPassword,
  refresh as refreshAuthSession,
} from "../src/modules/auth/auth.service.js";
import superAdminRoutes from "../src/modules/super-admin/super-admin.routes.js";
import { comparePassword, hashPassword } from "../src/utils/auth.js";

const superAdminId = "11111111-1111-4111-8111-111111111111";
const currentSessionId = "22222222-2222-4222-8222-222222222222";
const otherSessionId = "33333333-3333-4333-8333-333333333333";
const expiredSessionId = "44444444-4444-4444-8444-444444444444";
const currentPassword = "current-password";
const newPassword = "new-password-value";

let app;
let state;

const createSession = (id, overrides = {}) => ({
  id,
  userId: superAdminId,
  tokenHash: `never-return-${id}`,
  ipAddress: "192.0.2.10",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36",
  createdAt: new Date("2026-12-10T10:00:00.000Z"),
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  revokedAt: null,
  ...overrides,
});

const createPrisma = () => {
  const prisma = {
    userCompanyRole: {
      findFirst: async ({ where }) =>
        where.userId === superAdminId
          ? { id: "super-admin-assignment" }
          : null,
    },
    user: {
      findUnique: async () => ({
        isActive: true,
        passwordHash: state.passwordHash,
        companyRoles: [
          {
            companyId: null,
            role: { code: "SUPER_ADMIN", companyId: null },
          },
        ],
      }),
      updateMany: async ({ where, data }) => {
        if (
          where.id !== superAdminId ||
          where.passwordHash !== state.passwordHash
        ) {
          return { count: 0 };
        }
        state.passwordHash = data.passwordHash;
        return { count: 1 };
      },
    },
    userSession: {
      findMany: async ({ where }) =>
        state.sessions.filter(
          (session) =>
            session.userId === where.userId &&
            session.revokedAt === null &&
            session.expiresAt > where.expiresAt.gt,
        ),
      findFirst: async ({ where }) =>
        state.sessions.find(
          (session) =>
            session.id === where.id &&
            session.userId === where.userId &&
            session.revokedAt === null &&
            session.expiresAt > where.expiresAt.gt,
        ) ?? null,
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const session of state.sessions) {
          const matchesId =
            typeof where.id === "string"
              ? session.id === where.id
              : where.id?.not
                ? session.id !== where.id.not
                : true;
          if (
            matchesId &&
            session.userId === where.userId &&
            session.revokedAt === null &&
            (!where.expiresAt?.gt || session.expiresAt > where.expiresAt.gt)
          ) {
            Object.assign(session, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        state.auditLogs.push(data);
        return data;
      },
    },
    $transaction: async (callback) => callback(prisma),
  };
  return prisma;
};

const callAs = (method, url, payload, userId = superAdminId) =>
  app.inject({
    method,
    url,
    ...(payload ? { payload } : {}),
    headers: {
      ...(userId ? { "x-user": userId } : {}),
      "x-session": currentSessionId,
    },
  });

beforeEach(async () => {
  state = {
    passwordHash: await hashPassword(currentPassword),
    sessions: [
      createSession(currentSessionId),
      createSession(otherSessionId, {
        userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile",
      }),
      createSession(expiredSessionId, {
        expiresAt: new Date(Date.now() - 1000),
      }),
    ],
    auditLogs: [],
  };
  app = Fastify({ logger: false });
  app.decorate("authenticate", async (request, reply) => {
    const userId = request.headers["x-user"];
    if (!userId) {
      return reply.code(401).send({
        success: false,
        message: "احراز هویت انجام نشد",
        code: "UNAUTHORIZED",
      });
    }
    request.auth = {
      userId,
      sessionId: request.headers["x-session"],
    };
  });
  app.decorate("prisma", createPrisma());
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 500).send({
      success: false,
      message: error.message,
      code: error.code ?? "INTERNAL_ERROR",
    }),
  );
  await app.register(superAdminRoutes);
  await app.ready();
});

afterEach(async () => {
  if (app) await app.close();
});

test("session listing shows only active own sessions and never exposes refresh hashes", async () => {
  const response = await callAs("GET", "/api/admin/security/sessions");

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.length, 2);
  assert.equal(
    response.json().data.find((session) => session.isCurrent).id,
    currentSessionId,
  );
  assert.equal(response.json().data[0].lastActivityAt, null);
  assert.match(response.json().data[1].operatingSystem, /iOS/);
  assert.equal(JSON.stringify(response.json()).includes("tokenHash"), false);
  assert.equal(JSON.stringify(response.json()).includes("never-return"), false);
});

test("session APIs require authentication and reject Company Admin", async () => {
  const unauthenticated = await callAs(
    "GET",
    "/api/admin/security/sessions",
    undefined,
    null,
  );
  const companyAdmin = await callAs(
    "GET",
    "/api/admin/security/sessions",
    undefined,
    "company-admin",
  );

  assert.equal(unauthenticated.statusCode, 401);
  assert.equal(companyAdmin.statusCode, 403);
});

test("revoking another session requires the current password and preserves this session", async () => {
  const response = await callAs(
    "POST",
    "/api/admin/security/sessions/revoke-others",
    { currentPassword },
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.revokedSessionCount, 1);
  assert.equal(state.sessions[0].revokedAt, null);
  assert.ok(state.sessions[1].revokedAt instanceof Date);
  assert.equal(
    state.auditLogs[0].action,
    "SUPER_ADMIN_OTHER_SESSIONS_REVOKED",
  );
  assert.equal(state.auditLogs[0].userId, superAdminId);
  assert.equal(state.auditLogs[0].actorRole, "SUPER_ADMIN");
});

test("revoking one session records the result and identifies the current session", async () => {
  const response = await callAs(
    "DELETE",
    `/api/admin/security/sessions/${otherSessionId}`,
    { currentPassword },
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.isCurrent, false);
  assert.ok(state.sessions[1].revokedAt instanceof Date);
  assert.equal(state.auditLogs[0].action, "SUPER_ADMIN_SESSION_REVOKED");
});

test("wrong current password fails session revocation and records failure without secrets", async () => {
  const response = await callAs(
    "POST",
    "/api/admin/security/sessions/revoke-others",
    { currentPassword: "wrong-password" },
  );

  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, "INVALID_PASSWORD");
  assert.equal(state.sessions[1].revokedAt, null);
  assert.equal(
    state.auditLogs[0].action,
    "SUPER_ADMIN_OTHER_SESSIONS_REVOKE_FAILED",
  );
  assert.equal(state.auditLogs[0].outcome, "FAILURE");
  assert.equal(JSON.stringify(state.auditLogs).includes(currentPassword), false);
  assert.equal(JSON.stringify(state.auditLogs).includes("wrong-password"), false);
});

test("password change keeps the current session, revokes others, and audits no credential values", async () => {
  const response = await callAs("POST", "/api/admin/security/password", {
    currentPassword,
    newPassword,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(state.sessions[0].revokedAt, null);
  assert.ok(state.sessions[1].revokedAt instanceof Date);
  assert.equal(await comparePassword(newPassword, state.passwordHash), true);
  assert.equal(state.auditLogs[0].action, "SUPER_ADMIN_PASSWORD_CHANGED");
  assert.equal(state.auditLogs[0].outcome, "SUCCESS");
  assert.equal(JSON.stringify(state.auditLogs).includes(currentPassword), false);
  assert.equal(JSON.stringify(state.auditLogs).includes(newPassword), false);
});

test("the generic password endpoint cannot bypass Super Admin security auditing", async () => {
  const fastify = {
    prisma: {
      user: {
        findUnique: async () => ({
          isActive: true,
          passwordHash: state.passwordHash,
          companyRoles: [
            {
              companyId: null,
              role: { code: "SUPER_ADMIN", companyId: null },
            },
          ],
        }),
      },
    },
  };

  await assert.rejects(
    changeAuthPassword(fastify, {
      userId: superAdminId,
      currentPassword,
      newPassword,
    }),
    { statusCode: 403, code: "SUPER_ADMIN_SECURITY_REQUIRED" },
  );
});

test("refresh lookup excludes revoked and expired sessions before token rotation", async () => {
  const rawToken = "refresh-token-never-returned";
  let lookup;
  let rotationAttempted = false;
  const fastify = {
    prisma: {
      userSession: {
        findFirst: async (args) => {
          lookup = args.where;
          return null;
        },
        updateMany: async () => {
          rotationAttempted = true;
          return { count: 1 };
        },
      },
    },
  };

  await assert.rejects(refreshAuthSession(fastify, rawToken), {
    statusCode: 401,
    code: "INVALID_SESSION",
  });
  assert.equal(lookup.revokedAt, null);
  assert.ok(lookup.expiresAt.gt instanceof Date);
  assert.ok(lookup.createdAt.gt instanceof Date);
  assert.equal(rotationAttempted, false);
});
