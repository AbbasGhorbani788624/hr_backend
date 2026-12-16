import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import evaluationRoutes from "../src/modules/evaluations/evaluation.routes.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const otherCompanyId = "99999999-9999-4999-8999-999999999999";
const assignmentId = "33333333-3333-4333-8333-333333333333";
const evaluateeEmployeeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const evaluatorEmployeeId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const strangerEmployeeId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

let app;
let tenantUsers;
let companyAdmins;
let usersById;

const attachErrorHandler = (fastify) => {
  fastify.setErrorHandler((error, request, reply) => {
    if (error.statusCode) {
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  });
};

const assignmentRow = {
  id: assignmentId,
  companyId,
  cycleId: "22222222-2222-4222-8222-222222222222",
  relationship: "TOP_DOWN",
  status: "PENDING",
  evaluateeEmployeeId,
  evaluatorEmployeeId,
  evaluatorExternalContactId: null,
};

beforeEach(async () => {
  tenantUsers = new Set();
  companyAdmins = new Set();
  usersById = new Map();

  app = Fastify();
  attachErrorHandler(app);

  const prisma = {
    userCompanyRole: {
      findFirst: async ({ where }) => {
        const key = `${where.userId}:${where.companyId}`;
        const wantsCompanyAdmin = where.role?.is?.code === "COMPANY_ADMIN";

        if (wantsCompanyAdmin) {
          return companyAdmins.has(key)
            ? { id: "ucr-admin", role: { code: "COMPANY_ADMIN", companyId: null } }
            : null;
        }

        if (companyAdmins.has(key)) {
          return {
            id: "ucr-admin",
            role: { code: "COMPANY_ADMIN", companyId: null },
          };
        }
        if (tenantUsers.has(key)) {
          return { id: "ucr-member", role: { code: "EMPLOYEE", companyId: null } };
        }
        return null;
      },
    },
    userPositionScope: { findFirst: async () => null },
    rolePermission: { findFirst: async () => null },
    user: {
      findUnique: async ({ where }) => usersById.get(where.id) ?? null,
    },
    evaluationAssignment: {
      findFirst: async ({ where }) => {
        if (where.id !== assignmentId) {
          return null;
        }
        if (where.companyId && where.companyId !== companyId) {
          return null;
        }
        return { ...assignmentRow, ...(where.companyId ? {} : {}) };
      },
    },
  };

  app.decorate("prisma", prisma);
  app.decorate("authenticate", async (request) => {
    request.auth = { userId: request.headers["x-test-user"] ?? "user-1" };
  });

  await app.register(evaluationRoutes, {
    prefix: "/api/companies/:companyId",
  });
});

afterEach(async () => {
  await app.close();
});

test("GET assignment: user outside tenant gets 403", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
    headers: { "x-test-user": "stranger" },
  });

  assert.equal(response.statusCode, 403);
});

test("GET assignment: tenant member without party role gets 403", async () => {
  tenantUsers.add(`employee:${companyId}`);
  usersById.set("employee", {
    person: { employee: { id: strangerEmployeeId, companyId } },
  });

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
    headers: { "x-test-user": "employee" },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("GET assignment: evaluatee can read own assignment", async () => {
  tenantUsers.add(`evaluatee:${companyId}`);
  usersById.set("evaluatee", {
    person: { employee: { id: evaluateeEmployeeId, companyId } },
  });

  const fullInclude = async () => ({
    ...assignmentRow,
    evaluatee: null,
    evaluatorEmployee: null,
    evaluatorExternal: null,
    phases: [],
    cycle: null,
  });

  app.prisma.evaluationAssignment.findFirst = fullInclude;

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
    headers: { "x-test-user": "evaluatee" },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().success, true);
});

test("GET assignment: evaluator can read assignment", async () => {
  tenantUsers.add(`evaluator:${companyId}`);
  usersById.set("evaluator", {
    person: { employee: { id: evaluatorEmployeeId, companyId } },
  });

  app.prisma.evaluationAssignment.findFirst = async () => ({
    ...assignmentRow,
    evaluatee: null,
    evaluatorEmployee: null,
    evaluatorExternal: null,
    phases: [],
    cycle: null,
  });

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
    headers: { "x-test-user": "evaluator" },
  });

  assert.equal(response.statusCode, 200);
});

test("PATCH assignment: self-evaluator rejected with 422", async () => {
  companyAdmins.add(`admin:${companyId}`);

  app.prisma.evaluationAssignment.findFirst = async () => ({
    ...assignmentRow,
    cycle: { id: assignmentRow.cycleId, companyId, status: "DRAFT" },
  });

  app.prisma.employee = {
    findFirst: async () => ({ id: evaluateeEmployeeId }),
  };

  const response = await app.inject({
    method: "PATCH",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
    headers: { "x-test-user": "admin" },
    payload: { evaluatorEmployeeId: evaluateeEmployeeId },
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.json().code, "SELF_EVALUATION");
});

test("user with tenant on another company cannot access evaluation routes", async () => {
  tenantUsers.add(`employee:${otherCompanyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-cycles`,
    headers: { "x-test-user": "employee" },
  });

  assert.equal(response.statusCode, 403);
});