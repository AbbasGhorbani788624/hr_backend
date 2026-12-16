import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import roleRoutes from "../src/modules/rbac/role.routes.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const roleId = "22222222-2222-4222-8222-222222222222";

let app;
let companyAdmins;
let tenantUsers;
let customRoles;
let rolePermissions;

beforeEach(async () => {
  companyAdmins = new Set([`admin:${companyId}`]);
  tenantUsers = new Set();
  customRoles = new Map([
    [
      roleId,
      {
        id: roleId,
        companyId,
        code: "HR_DELEGATE",
        isSystem: false,
        company_id: companyId,
      },
    ],
  ]);
  rolePermissions = new Set();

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

  const permissionRows = Object.values(PERMISSIONS).map((code, index) => ({
    id: `perm-${index}`,
    code,
    module: code.split(".")[0],
    action: code.split(".").slice(1).join("."),
  }));

  app.decorate("prisma", {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        const key = `${where.userId}:${where.companyId}`;
        const wantsAdmin = where.role?.is?.code === "COMPANY_ADMIN";
        if (wantsAdmin) {
          return companyAdmins.has(key) ? { id: "ucr" } : null;
        }
        if (companyAdmins.has(key)) {
          return { id: "ucr" };
        }
        if (tenantUsers.has(key)) {
          return { id: "ucr-member" };
        }
        return null;
      },
    },
    userPositionScope: { findFirst: async () => null },
    role: {
      findMany: async () =>
        [...customRoles.values()].map((role) => ({
          ...role,
          permissions: [],
        })),
      findFirst: async ({ where }) => {
        const role = customRoles.get(where.id);
        if (!role || role.companyId !== where.companyId) {
          return null;
        }
        return role;
      },
      create: async () => {
        throw new Error("unexpected create in test");
      },
      findUnique: async ({ where }) => {
        const role = customRoles.get(where.id);
        if (!role) {
          return null;
        }
        return {
          ...role,
          permissions: [],
        };
      },
    },
    permission: {
      findMany: async ({ where }) => {
        const codes = where.code?.in ?? [];
        return permissionRows.filter((row) => codes.includes(row.code));
      },
    },
    rolePermission: {
      deleteMany: async ({ where }) => {
        for (const key of [...rolePermissions]) {
          if (key.startsWith(`${where.roleId}:`)) {
            rolePermissions.delete(key);
          }
        }
        return { count: 0 };
      },
      createMany: async () => ({ count: 0 }),
    },
    $transaction: async (callback) => callback(app.prisma),
  });

  app.decorate("authenticate", async (request, reply) => {
    const userId = request.headers["x-test-user"];
    if (!userId) {
      return reply.code(401).send({ success: false, code: "UNAUTHORIZED" });
    }
    request.auth = { userId };
  });

  await app.register(roleRoutes, { prefix: "/api/companies/:companyId" });
  await app.ready();
});

afterEach(async () => {
  await app?.close();
});

test("GET /permissions never lists evaluation permissions", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/permissions`,
    headers: { "x-test-user": "admin" },
  });
  assert.equal(response.statusCode, 200);
  const codes = response.json().data.map((item) => item.code);
  assert.equal(codes.some((code) => code.startsWith("evaluation.")), false);
});

test("GET /permissions/catalog marks evaluation permissions systemManaged", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/permissions/catalog`,
    headers: { "x-test-user": "admin" },
  });
  assert.equal(response.statusCode, 200);
  const evaluation = response
    .json()
    .data.filter((item) => item.module === "evaluation");
  assert.ok(evaluation.length >= 8);
  assert.ok(
    evaluation.every(
      (item) => item.systemManaged && item.assignableToCustomRoles === false,
    ),
  );
});

test("PUT role permissions rejects evaluation.cycles.write", async () => {
  companyAdmins.add(`admin:${companyId}`);
  const response = await app.inject({
    method: "PUT",
    url: `/api/companies/${companyId}/roles/${roleId}/permissions`,
    headers: { "x-test-user": "admin" },
    payload: { permissionCodes: [PERMISSIONS.EVALUATION_CYCLES_WRITE] },
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().code, "PERMISSION_NOT_ASSIGNABLE");
});

test("tenant employee cannot access permissions catalog", async () => {
  tenantUsers.add(`employee:${companyId}`);
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/permissions/catalog`,
    headers: { "x-test-user": "employee" },
  });
  assert.equal(response.statusCode, 403);
});