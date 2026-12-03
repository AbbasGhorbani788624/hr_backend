import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import Fastify from "fastify";
import evaluationRoutes from "../src/modules/evaluations/evaluation.routes.js";
import { PERMISSIONS } from "../src/modules/rbac/permissions.catalog.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";
const assignmentId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const cycleId = "33333333-3333-4333-8333-333333333333";
const evaluateeId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const evaluatorId = "99999999-9999-4999-8999-999999999999";
const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const cycleCreateBody = {
  name: "دوره ۱۴۰۴",
  evaluationCategory: "PERFORMANCE",
  periodType: "ANNUAL",
  startDate: "2024-01-01",
  endDate: "2024-12-31",
};

const assignmentCreateBody = {
  evaluatorEmployeeId: evaluatorId,
  evaluateeEmployeeId: evaluateeId,
  evaluationDirection: "TOP_DOWN",
};

let app;
let tenantCompanies;
let companyAdmins;
let permissionReaders;
let snapshotCapturers;
let cycleWriters;
let cycleReaders;
let assignmentWriters;
let employeeUsers;

beforeEach(async () => {
  tenantCompanies = new Set();
  companyAdmins = new Set();
  permissionReaders = new Set();
  snapshotCapturers = new Set();
  cycleWriters = new Set();
  cycleReaders = new Set();
  assignmentWriters = new Set();
  employeeUsers = new Map();

  app = Fastify();
  const prisma = {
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
        const code = where.permission?.code;
        if (
          code === PERMISSIONS.EVALUATION_ASSIGNMENTS_READ &&
          permissionReaders.size > 0
        ) {
          return { id: "perm" };
        }
        if (
          code === PERMISSIONS.EVALUATION_SNAPSHOT_CAPTURE &&
          snapshotCapturers.size > 0
        ) {
          return { id: "perm" };
        }
        if (
          code === PERMISSIONS.EVALUATION_CYCLES_READ &&
          cycleReaders.has(`${userId}:${companyId}`)
        ) {
          return { id: "perm" };
        }
        if (
          code === PERMISSIONS.EVALUATION_CYCLES_WRITE &&
          cycleWriters.has(`${userId}:${companyId}`)
        ) {
          return { id: "perm" };
        }
        if (
          code === PERMISSIONS.EVALUATION_ASSIGNMENTS_WRITE &&
          assignmentWriters.has(`${userId}:${companyId}`)
        ) {
          return { id: "perm" };
        }
        return null;
      },
    },
    evaluationCycle: {
      create: async ({ data }) => ({ id: cycleId, ...data }),
      findMany: async () => [
        {
          id: cycleId,
          companyId,
          name: "Cycle",
          status: "DRAFT",
          startDate: new Date("2024-01-01"),
          endDate: new Date("2024-12-31"),
          _count: { assignments: 0 },
        },
      ],
      findFirst: async ({ where }) =>
        where.id === cycleId && where.companyId === companyId
          ? {
              id: cycleId,
              companyId,
              name: "Cycle",
              description: null,
              evaluationCategory: "PERFORMANCE",
              periodType: "ANNUAL",
              startDate: new Date("2024-01-01"),
              endDate: new Date("2024-12-31"),
              evaluationStart: new Date("2024-01-01"),
              evaluationEnd: new Date("2024-12-31"),
              allowTopDown: false,
              allowBottomUp: false,
              allowPeer: false,
              allowSelf: true,
              peerSelectionMode: null,
              peerMaxCount: null,
              peerSameDepartmentOnly: false,
              peerSameLevelOnly: false,
              isAnonymous: false,
              status: "DRAFT",
              createdById: userId,
              createdAt: new Date(),
              updatedAt: new Date(),
              _count: { assignments: 0 },
            }
          : null,
      update: async ({ data }) => ({ id: cycleId, companyId, status: "DRAFT", ...data }),
    },
    auditLog: { create: async ({ data }) => data },
    evaluationAssignment: {
      count: async () => 0,
      create: async ({ data }) => ({ id: assignmentId, ...data }),
      update: async ({ data }) => ({
        id: assignmentId,
        companyId,
        status: "PENDING",
        weight: null,
        ...data,
      }),
      updateMany: async () => ({ count: 0 }),
      findFirst: async ({ where }) =>
        where.companyId === companyId
          ? {
              id: assignmentId,
              companyId,
              cycleId: "cycle-1",
              evaluatorEmployeeId: evaluatorId,
              evaluateeEmployeeId: evaluateeId,
              evaluationDirection: "TOP_DOWN",
              evaluatorPositionAssignmentId: null,
              evaluateePositionAssignmentId: null,
              status: "PENDING",
              weight: null,
              assignedAt: new Date(),
              completedAt: null,
              snapshot: { schemaVersion: 1 },
              cycle: {
                id: "cycle-1",
                companyId,
                name: "C1",
                startDate: new Date("2024-01-01"),
                endDate: new Date("2024-12-31"),
                status: "ACTIVE",
              },
            }
          : null,
    },
    performanceEvaluationItem: { count: async () => 0 },
    competencyAssessmentItem: { count: async () => 0 },
    employee: {
      findFirst: async ({ where }) =>
        where.companyId === companyId ? { id: where.id } : null,
    },
    user: {
      findUnique: async ({ where }) => {
        const link = employeeUsers.get(where.id);
        if (!link) {
          return { person: null };
        }
        return {
          person: {
            employee: { id: link.employeeId, companyId: link.companyId },
          },
        };
      },
    },
  };
  prisma.$transaction = async (fn) => fn(prisma);
  app.decorate("prisma", prisma);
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
  await app.register(evaluationRoutes, {
    prefix: "/api/companies/:companyId",
  });
});

afterEach(async () => {
  await app.close();
});

test("evaluation routes require tenant membership", async () => {
  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
  });
  assert.equal(response.statusCode, 403);
});

test("company admin cannot read assignment from another company", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  companyAdmins.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${otherCompanyId}/evaluation-assignments/${assignmentId}`,
  });
  assert.equal(response.statusCode, 403);
});

test("plain tenant member cannot read unrelated assignment snapshot", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "EVALUATION_ASSIGNMENT_FORBIDDEN");
});

test("evaluatee can read own assignment", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  employeeUsers.set(userId, { employeeId: evaluateeId, companyId });

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
  });
  assert.equal(response.statusCode, 200);
});

test("evaluation.assignments.read grants HR-wide assignment read", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  permissionReaders.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}`,
  });
  assert.equal(response.statusCode, 200);
});

test("non-admin without capture permission cannot snapshot", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}/profile-snapshot`,
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "EVALUATION_SNAPSHOT_FORBIDDEN");
});

test("COMPANY_ADMIN can create evaluation cycle", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  companyAdmins.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles`,
    payload: cycleCreateBody,
  });
  assert.equal(response.statusCode, 201);
});

test("custom role with evaluation.cycles.write can create evaluation cycle", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  cycleWriters.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles`,
    payload: cycleCreateBody,
  });
  assert.equal(response.statusCode, 201);
});

test("tenant member without evaluation.cycles.write cannot create cycle", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles`,
    payload: cycleCreateBody,
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("COMPANY_ADMIN cannot create cycle in another company", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  companyAdmins.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${otherCompanyId}/evaluation-cycles`,
    payload: cycleCreateBody,
  });
  assert.equal(response.statusCode, 403);
});

test("custom role with evaluation.assignments.write can create assignment", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  assignmentWriters.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles/${cycleId}/assignments`,
    payload: assignmentCreateBody,
  });
  assert.equal(response.statusCode, 201);
});

test("tenant member without evaluation.assignments.write cannot create assignment", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-cycles/${cycleId}/assignments`,
    payload: assignmentCreateBody,
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
});

test("evaluation.cycles.read lists cycles", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  cycleReaders.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-cycles`,
  });
  assert.equal(response.statusCode, 200);
});

test("member without cycles.read cannot list cycles", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "GET",
    url: `/api/companies/${companyId}/evaluation-cycles`,
  });
  assert.equal(response.statusCode, 403);
});

test("cycles.write can patch cycle", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  cycleWriters.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "PATCH",
    url: `/api/companies/${companyId}/evaluation-cycles/${cycleId}`,
    payload: { name: "Updated" },
  });
  assert.equal(response.statusCode, 200);
});

test("assignments.write can cancel assignment", async () => {
  tenantCompanies.add(`${userId}:${companyId}`);
  assignmentWriters.add(`${userId}:${companyId}`);

  const response = await app.inject({
    method: "POST",
    url: `/api/companies/${companyId}/evaluation-assignments/${assignmentId}/cancel`,
    payload: { reason: "test" },
  });
  assert.equal(response.statusCode, 200);
});