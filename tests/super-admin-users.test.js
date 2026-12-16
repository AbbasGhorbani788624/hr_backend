import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import superAdminRoutes from "../src/modules/super-admin/super-admin.routes.js";

const superAdminId = "11111111-1111-4111-8111-111111111111";
const targetUserId = "22222222-2222-4222-8222-222222222222";
const companyId = "33333333-3333-4333-8333-333333333333";
const secondCompanyId = "66666666-6666-4666-8666-666666666666";

let app;
let state;

const createUser = () => ({
  id: targetUserId,
  personId: "55555555-5555-4555-8555-555555555555",
  username: "target.user",
  email: "target@example.test",
  isActive: true,
  lastLoginAt: new Date("2026-03-10T10:00:00.000Z"),
  createdAt: new Date("2026-02-01T10:00:00.000Z"),
  updatedAt: new Date("2026-03-10T10:00:00.000Z"),
  person: {
    firstName: "Target",
    lastName: "User",
    employee: { company: { id: companyId, name: "نمونه", isActive: true } },
  },
  companyRoles: [
    {
      companyId,
      role: { code: "EMPLOYEE", name: "کاربر عادی", companyId: null },
      company: { id: companyId, name: "نمونه", isActive: true },
    },
    {
      companyId: secondCompanyId,
      role: { code: "COMPANY_ADMIN", name: "ادمین شرکت", companyId: null },
      company: { id: secondCompanyId, name: "شرکت دوم", isActive: true },
    },
    {
      companyId,
      role: { code: "EMPLOYEE", name: "کاربر عادی", companyId: null },
      company: { id: companyId, name: "نمونه", isActive: true },
    },
  ],
  positionScopes: [
    { company: { id: companyId, name: "نمونه", isActive: true } },
  ],
});

const createPrisma = () => {
  const prisma = {
    userCompanyRole: {
      findFirst: async ({ where }) =>
        where.userId === superAdminId &&
        where.companyId === null &&
        where.role.is.code === "SUPER_ADMIN"
          ? { id: "super-admin-assignment" }
          : null,
      findMany: async () => [],
      create: async ({ data }) => {
        state.user.companyRoles.push({
          companyId: data.companyId,
          role: { code: "SUPER_ADMIN", companyId: null },
        });
        return { id: "new-role-assignment", ...data };
      },
      delete: async () => ({ id: "deleted-role-assignment" }),
    },
    user: {
      findMany: async (args) => {
        state.lastUserFindMany = args;
        return state.noUsers ? [] : [state.user];
      },
      findUnique: async () => state.user,
      count: async ({ where } = {}) => {
        state.userCounts.push(where ?? {});
        if (where?.isActive === true && where?.companyRoles) {
          return state.activeSuperAdminCount;
        }
        return state.noUsers ? 0 : 1;
      },
      update: async ({ data }) => {
        Object.assign(state.user, data);
        return state.user;
      },
    },
    company: {
      findMany: async () => [],
      count: async () => 0,
    },
    userSession: {
      updateMany: async (args) => {
        state.sessionRevocations.push(args);
        return { count: 2 };
      },
    },
    role: {
      findFirst: async () => ({ id: "system-super-admin-role" }),
    },
    auditLog: {
      create: async ({ data }) => {
        state.auditLogs.push(data);
        return data;
      },
      findMany: async () => state.auditLogs.map((entry, index) => ({
        id: `audit-${index + 1}`,
        action: entry.action,
        createdAt: new Date("2026-03-12T10:00:00.000Z"),
        user: { id: superAdminId, username: "root" },
        company: null,
      })),
      count: async () => state.auditLogs.length,
    },
    $queryRaw: async () => [],
    $transaction: async (callback) => callback(prisma),
  };
  return prisma;
};

beforeEach(async () => {
  state = {
    user: createUser(),
    noUsers: false,
    activeSuperAdminCount: 2,
    userCounts: [],
    sessionRevocations: [],
    auditLogs: [],
    lastUserFindMany: null,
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

const callAs = (method, url, payload, userId = superAdminId) =>
  app.inject({
    method,
    url,
    ...(payload ? { payload } : {}),
    ...(userId ? { headers: { "x-user": userId } } : {}),
  });

test("global user list filters accounts and returns each associated company once", async () => {
  const response = await callAs(
    "GET",
    `/api/admin/users?search=target&companyId=${companyId}&role=EMPLOYEE&status=ACTIVE&sortBy=email&sortOrder=asc`,
  );

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.length, 1);
  assert.equal(response.json().data[0].companies.length, 2);
  assert.equal(
    new Set(response.json().data[0].companies.map((company) => company.id)).size,
    2,
  );
  assert.deepEqual(response.json().data[0].companies[0].roles, ["EMPLOYEE"]);
  assert.equal(state.lastUserFindMany.where.AND.length, 4);
  assert.deepEqual(state.lastUserFindMany.orderBy, [
    { email: "asc" },
    { id: "asc" },
  ]);
});

test("global user APIs require authentication and deny Company Admin", async () => {
  const unauthenticated = await callAs("GET", "/api/admin/users", undefined, null);
  const companyAdmin = await callAs("GET", "/api/admin/users", undefined, "company-admin");

  assert.equal(unauthenticated.statusCode, 401);
  assert.equal(companyAdmin.statusCode, 403);
});

test("deactivating an account revokes sessions and preserves company links", async () => {
  const response = await callAs("PATCH", `/api/admin/users/${targetUserId}`, {
    user: { isActive: false },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(state.user.isActive, false);
  assert.equal(state.sessionRevocations.length, 1);
  assert.equal(state.sessionRevocations[0].where.userId, targetUserId);
  assert.equal(state.user.companyRoles.length, 3);
  assert.equal(response.json().data.companies.length, 2);
  assert.equal(state.auditLogs[0].action, "SUPER_ADMIN_USER_DEACTIVATED");
});

test("the last active Super Admin cannot be deactivated or demoted", async () => {
  state.user.companyRoles.unshift({
    companyId: null,
    role: { code: "SUPER_ADMIN", companyId: null },
  });
  state.activeSuperAdminCount = 1;

  const deactivate = await callAs("PATCH", `/api/admin/users/${targetUserId}`, {
    user: { isActive: false },
  });
  const demote = await callAs(
    "PATCH",
    `/api/admin/users/${targetUserId}/super-admin-role`,
    { isSuperAdmin: false },
  );

  assert.equal(deactivate.statusCode, 409);
  assert.equal(deactivate.json().code, "LAST_SUPER_ADMIN");
  assert.equal(demote.statusCode, 409);
  assert.equal(demote.json().code, "LAST_SUPER_ADMIN");
  assert.equal(state.user.isActive, true);
  assert.equal(state.sessionRevocations.length, 0);
  assert.ok(
    state.auditLogs.some(
      (entry) => entry.action === "SUPER_ADMIN_USER_UPDATE_FAILED",
    ),
  );
  assert.ok(
    state.auditLogs.some(
      (entry) => entry.action === "SUPER_ADMIN_ROLE_CHANGE_FAILED",
    ),
  );
});

test("Super Admin role assignment rejects attempts to create that role through user creation", async () => {
  const response = await callAs("POST", "/api/admin/users", {
    person: { firstName: "New", lastName: "User" },
    user: {
      username: "new.user",
      email: "new@example.test",
      password: "Abcd12345",
    },
    companyId,
    roleCode: "SUPER_ADMIN",
  });

  assert.equal(response.statusCode, 400);
});

test("user list explicitly returns an empty result without records", async () => {
  state.noUsers = true;

  const response = await callAs("GET", "/api/admin/users");

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data, []);
  assert.equal(response.json().pagination.total, 0);
});
