import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import profileResolutionRoutes from "../src/modules/profile-resolution/profile-resolution.routes.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyA = "11111111-1111-4111-8111-111111111111";
const companyB = "22222222-2222-4222-8222-222222222222";
const employeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const otherEmployeeId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

let app;
let tenantCompanies;
let companyAdmins;
let permissionReaders;
let employeeUsers;

const emptyResolvePrisma = () => ({
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (!tenantCompanies.has(`${where.userId}:${where.companyId}`)) {
        return null;
      }
      if (where.role?.is?.code === "COMPANY_ADMIN") {
        return companyAdmins.has(`${where.userId}:${where.companyId}`)
          ? { id: "admin-role" }
          : null;
      }
      return { id: "member" };
    },
  },
  userPositionScope: { findFirst: async () => null },
  rolePermission: {
    findFirst: async ({ where }) => {
      if (where.permission?.code !== PERMISSIONS.GOALS_DEFINITIONS_READ) {
        return null;
      }
      return permissionReaders.size > 0 ? { id: "perm" } : null;
    },
  },
  user: {
    findUnique: async ({ where }) => {
      const employeeIdForUser = employeeUsers.get(where.id);
      if (!employeeIdForUser) {
        return { person: null };
      }
      return {
        person: {
          employee: {
            id: employeeIdForUser.employeeId,
            companyId: employeeIdForUser.companyId,
          },
        },
      };
    },
  },
  employee: {
    findFirst: async ({ where }) => {
      if (where.id !== employeeId && where.id !== otherEmployeeId) {
        return null;
      }
      return {
        id: where.id,
        companyId: companyA,
        person: { firstName: "A", lastName: "B", user: { id: userId } },
        company: { id: companyA, name: "Co", code: "C1" },
      };
    },
  },
  employeePositionAssignment: { findMany: async () => [] },
  employeeJobAssignment: { findMany: async () => [] },
  entityProfile: { findMany: async () => [] },
  performanceGoalDefinition: { findMany: async () => [] },
  goalAlignment: { findMany: async () => [] },
  departmentCompetency: { findMany: async () => [] },
  positionCompetency: { findMany: async () => [] },
  jobCompetency: { findMany: async () => [] },
  companyCompetency: { findMany: async () => [] },
  personCompetency: { findMany: async () => [] },
  employeeProfile: { findFirst: async () => ({ id: "ep", sections: [] }) },
});

beforeEach(async () => {
  tenantCompanies = new Set();
  companyAdmins = new Set();
  permissionReaders = new Set();
  employeeUsers = new Map();

  app = Fastify();
  app.decorate("prisma", emptyResolvePrisma());
  app.decorate("authenticate", async (request) => {
    request.auth = { userId };
  });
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
  await app.register(profileResolutionRoutes, {
    prefix: "/api/companies/:companyId",
  });
});

afterEach(async () => {
  await app.close();
});

test("profile resolution requires tenant membership", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyA}/employees/${employeeId}/profile-resolution`,
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("company admin of own company can resolve", async () => {
  tenantCompanies.add(`${userId}:${companyA}`);
  companyAdmins.add(`${userId}:${companyA}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyA}/employees/${employeeId}/profile-resolution`,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().success, true);
});

test("company admin cannot pass tenant gate for another company", async () => {
  tenantCompanies.add(`${userId}:${companyA}`);
  companyAdmins.add(`${userId}:${companyA}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyB}/employees/${employeeId}/profile-resolution`,
  });
  assert.equal(response.statusCode, 403);
});

test("employee can resolve own profile only", async () => {
  tenantCompanies.add(`${userId}:${companyA}`);
  employeeUsers.set(userId, { employeeId, companyId: companyA });

  const ok = await app.inject({
    method: "GET",
    url: `/api/companies/${companyA}/employees/${employeeId}/profile-resolution`,
  });
  assert.equal(ok.statusCode, 200);

  const forbidden = await app.inject({
    method: "GET",
    url: `/api/companies/${companyA}/employees/${otherEmployeeId}/profile-resolution`,
  });
  assert.equal(forbidden.statusCode, 403);
  assert.equal(forbidden.json().code, "PROFILE_RESOLUTION_FORBIDDEN");
});

test("goals.definitions.read grants tenant employee resolve", async () => {
  tenantCompanies.add(`${userId}:${companyA}`);
  permissionReaders.add(`${userId}:${companyA}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyA}/employees/${otherEmployeeId}/profile-resolution`,
  });
  assert.equal(response.statusCode, 200);
});

test("rejects invalid asOfDate query", async () => {
  tenantCompanies.add(`${userId}:${companyA}`);
  companyAdmins.add(`${userId}:${companyA}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyA}/employees/${employeeId}/profile-resolution?asOfDate=not-a-date`,
  });
  assert.ok(response.statusCode >= 400 && response.statusCode < 500);
});