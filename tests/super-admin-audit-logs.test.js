import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import superAdminRoutes from "../src/modules/super-admin/super-admin.routes.js";
import {
  buildAuditEventData,
  sanitizeAuditValues,
  writeFailedAuditEvent,
} from "../src/modules/super-admin/audit-logs/audit-log.service.js";

const superAdminId = "11111111-1111-4111-8111-111111111111";
const auditLogId = "22222222-2222-4222-8222-222222222222";
const companyId = "33333333-3333-4333-8333-333333333333";

let app;
let state;

const createPrisma = () => ({
  userCompanyRole: {
    findFirst: async ({ where }) =>
      where.userId === superAdminId && where.role.is.code === "SUPER_ADMIN"
        ? { id: "super-admin-assignment" }
        : null,
  },
  auditLog: {
    findMany: async ({ where }) => {
      state.listWhere = where;
      return state.events;
    },
    findFirst: async ({ where }) => {
      state.detailWhere = where;
      return state.events.find((event) => event.id === where.id) ?? null;
    },
    count: async () => state.events.length,
    create: async ({ data }) => {
      state.createdEvents.push(data);
      return data;
    },
  },
  company: {
    findMany: async () => [{ id: companyId, name: "شرکت نمونه" }],
  },
  user: {
    findMany: async () => [],
  },
});

beforeEach(async () => {
  state = {
    listWhere: null,
    detailWhere: null,
    createdEvents: [],
    events: [
      {
        id: auditLogId,
        userId: superAdminId,
        actorRole: "SUPER_ADMIN",
        action: "COMPANY_UPDATED",
        entityType: "COMPANY",
        entityId: companyId,
        outcome: "SUCCESS",
        errorCode: null,
        oldValues: { name: "نام قبلی" },
        newValues: {
          name: "شرکت نمونه",
          password: "must-not-be-exposed",
          refreshToken: "must-not-be-exposed",
        },
        ipAddress: "127.0.0.1",
        userAgent: "test-agent",
        createdAt: new Date("2026-03-15T10:00:00.000Z"),
        user: {
          id: superAdminId,
          username: "root",
          email: "root@example.test",
          person: { firstName: "System", lastName: "Admin" },
        },
        company: { id: companyId, name: "شرکت نمونه" },
      },
    ],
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
    request.auth = { userId };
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

const getAuditLogs = (userId, query = "") =>
  app.inject({
    method: "GET",
    url: `/api/admin/audit-logs${query}`,
    ...(userId ? { headers: { "x-user": userId } } : {}),
  });

test("audit listing enforces Super Admin access and applies filters", async () => {
  const unauthenticated = await getAuditLogs(null);
  const companyAdmin = await getAuditLogs("company-admin");
  const response = await getAuditLogs(
    superAdminId,
    "?page=2&limit=5&actor=root&action=COMPANY_UPDATED&entityType=COMPANY&outcome=SUCCESS&fromDate=2026-03-01T00:00:00.000Z&toDate=2026-03-31T23:59:59.999Z",
  );

  assert.equal(unauthenticated.statusCode, 401);
  assert.equal(companyAdmin.statusCode, 403);
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data[0].actorRole, "SUPER_ADMIN");
  assert.equal(response.json().data[0].entity.name, "شرکت نمونه");
  assert.equal(response.json().pagination.page, 2);

  const filters = state.listWhere.AND;
  assert.ok(filters.some((filter) => filter.action === "COMPANY_UPDATED"));
  assert.ok(filters.some((filter) => filter.entityType === "COMPANY"));
  assert.ok(filters.some((filter) => filter.outcome === "SUCCESS"));
  assert.ok(filters.some((filter) => filter.createdAt?.gte));
  assert.ok(filters.some((filter) => filter.createdAt?.lte));
  assert.ok(filters.some((filter) => filter.user?.is?.OR));
});

test("audit details redact sensitive fields and provide no mutation routes", async () => {
  const detail = await app.inject({
    method: "GET",
    url: `/api/admin/audit-logs/${auditLogId}`,
    headers: { "x-user": superAdminId },
  });
  const update = await app.inject({
    method: "PATCH",
    url: `/api/admin/audit-logs/${auditLogId}`,
    headers: { "x-user": superAdminId },
    payload: { outcome: "FAILURE" },
  });
  const remove = await app.inject({
    method: "DELETE",
    url: `/api/admin/audit-logs/${auditLogId}`,
    headers: { "x-user": superAdminId },
  });

  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().data.newValues.password, "[REDACTED]");
  assert.equal(detail.json().data.newValues.refreshToken, "[REDACTED]");
  assert.equal(detail.json().data.userAgent, "test-agent");
  assert.equal(update.statusCode, 404);
  assert.equal(remove.statusCode, 404);
});

test("audit metadata includes actor role, outcome and bounded request headers", () => {
  const event = buildAuditEventData({
    actorUserId: superAdminId,
    action: "COMPANY_UPDATED",
    entityType: "COMPANY",
    entityId: companyId,
    oldValues: { name: "Old" },
    newValues: { passwordHash: "secret", name: "New" },
    ipAddress: `127.0.0.1${"\r\n".repeat(40)}`,
    userAgent: `${"agent".repeat(200)}`,
  });

  assert.equal(event.actorRole, "SUPER_ADMIN");
  assert.equal(event.outcome, "SUCCESS");
  assert.equal(event.newValues.passwordHash, "[REDACTED]");
  assert.equal(event.ipAddress.includes("\r"), false);
  assert.equal(event.userAgent.length, 512);
});

test("failure audit writes a normalized failure result and reports audit-store failure", async () => {
  const fastify = {
    prisma: createPrisma(),
    log: { error() {} },
  };
  const error = Object.assign(new Error("not persisted"), {
    code: "COMPANY_ALREADY_EXISTS",
  });
  await writeFailedAuditEvent(
    fastify,
    {
      actorUserId: superAdminId,
      action: "COMPANY_CREATE_FAILED",
      entityType: "COMPANY",
    },
    error,
  );
  assert.equal(state.createdEvents[0].outcome, "FAILURE");
  assert.equal(state.createdEvents[0].errorCode, "COMPANY_ALREADY_EXISTS");

  let writtenEvent;
  fastify.prisma.auditLog.create = async ({ data }) => {
    writtenEvent = data;
    return data;
  };
  await writeFailedAuditEvent(
    fastify,
    {
      actorUserId: superAdminId,
      action: "COMPANY_CREATE_FAILED",
      entityType: "COMPANY",
    },
    error,
  );
  assert.equal(writtenEvent.outcome, "FAILURE");
  assert.equal(writtenEvent.errorCode, "COMPANY_ALREADY_EXISTS");

  fastify.prisma.auditLog.create = async () => {
    throw new Error("audit database unavailable");
  };
  await assert.rejects(
    writeFailedAuditEvent(
      fastify,
      {
        actorUserId: superAdminId,
        action: "COMPANY_CREATE_FAILED",
        entityType: "COMPANY",
      },
      error,
    ),
    { code: "AUDIT_LOG_FAILED" },
  );
});

test("audit sanitization removes secrets recursively", () => {
  assert.deepEqual(
    sanitizeAuditValues({
      nested: {
        password: "secret",
        accessToken: "token",
        safeValue: "visible",
      },
      cookie: "session-cookie",
    }),
    {
      nested: {
        password: "[REDACTED]",
        accessToken: "[REDACTED]",
        safeValue: "visible",
      },
      cookie: "[REDACTED]",
    },
  );
});
