import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import Fastify from "fastify";
import positionAssignmentRoutes from "../src/modules/position-assignments/position-assignment.routes.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const assignmentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const currentPositionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const nextPositionId = "11111111-1111-4111-8111-111111111111";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";

let app;

const futureDate = () => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 1);
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
};

const mountApp = async ({
  status = "ACTIVE",
  startDate = new Date("2020-01-01T00:00:00.000Z"),
  dependencies = {},
  authorized = true,
  assignmentCompanyId = companyId,
} = {}) => {
  const assignment = {
    id: assignmentId,
    companyId: assignmentCompanyId,
    employeeId,
    positionId: currentPositionId,
    isPrimary: false,
    startDate,
    status,
    cancellationReason: null,
    cancelledAt: null,
    cancelledById: null,
    deletionReason: null,
    deletedAt: null,
    deletedById: null,
    workDepartmentId: null,
    position: {
      id: currentPositionId,
      positionCode: "POS-OLD",
      title: "پست قبلی",
      departmentId: "55555555-5555-4555-8555-555555555555",
    },
  };
  const nextPosition = {
    id: nextPositionId,
    positionCode: "POS-NEW",
    title: "پست صحیح",
  };
  const audits = [];
  let updateCount = 0;
  const counts = {
    profileSections: 0,
    performanceGoals: 0,
    performanceEvaluations: 0,
    competencyAssessments: 0,
    evaluationAssignments: 0,
    ...dependencies,
  };

  const authPrisma = {
    userCompanyRole: {
      findFirst: async ({ where } = {}) => {
        if (!authorized) {
          return null;
        }
        if (where?.role?.is?.code === "COMPANY_ADMIN" || where?.userId) {
          return { id: "company-role" };
        }
        return { id: "company-role" };
      },
      findMany: async ({ where } = {}) => {
        if (!authorized) {
          return [];
        }
        if (where?.role?.is?.code === "COMPANY_ADMIN") {
          return [{ companyId }];
        }
        return [];
      },
    },
    userPositionScope: {
      findMany: async () => [],
      findFirst: async () => null,
    },
    rolePermission: {
      findFirst: async () => null,
    },
  };

  const tx = {
    ...authPrisma,
    employeePositionAssignment: {
      findFirst: async ({ where }) =>
        where.id === assignmentId &&
        where.companyId === assignmentCompanyId &&
        where.companyId === companyId
          ? assignment
          : null,
      update: async ({ data }) => {
        Object.assign(assignment, data);
        updateCount += 1;
        return assignment;
      },
    },
    position: {
      findFirst: async ({ where }) =>
        where.id === nextPositionId && where.companyId === companyId
          ? nextPosition
          : null,
    },
    profileSection: {
      count: async () => counts.profileSections,
    },
    performanceGoal: {
      count: async () => counts.performanceGoals,
    },
    performanceEvaluation: {
      count: async () => counts.performanceEvaluations,
    },
    competencyAssessment: {
      count: async () => counts.competencyAssessments,
    },
    evaluationAssignment: {
      count: async () => counts.evaluationAssignments,
    },
    auditLog: {
      create: async ({ data }) => {
        const audit = {
          ...data,
          id: `audit-${audits.length + 1}`,
          createdAt: new Date("2026-12-01T10:00:00.000Z"),
        };
        audits.push(audit);
        return { id: audit.id, createdAt: audit.createdAt };
      },
    },
    $queryRaw: async () => [{ id: employeeId }],
  };

  const prisma = {
    ...authPrisma,
    $transaction: async (callback) => callback(tx),
  };

  app = Fastify();
  app.decorate("authenticate", async (request, reply) => {
    const headerUser = request.headers["x-user"];
    if (!headerUser) {
      return reply.code(401).send({
        success: false,
        message: "احراز هویت انجام نشد",
        code: "UNAUTHORIZED",
      });
    }

    request.auth = { userId: headerUser };
  });
  app.decorate("prisma", prisma);
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 400).send({
      success: false,
      message: error.message,
      code: error.code ?? "VALIDATION_ERROR",
      ...(error.details ? { details: error.details } : {}),
    }),
  );
  await app.register(positionAssignmentRoutes, {
    prefix: "/api/company/position-assignments",
  });
  await app.ready();

  return {
    assignment,
    audits,
    getUpdateCount: () => updateCount,
    getDependencyCounts: () => ({ ...counts }),
  };
};

afterEach(async () => {
  if (app) await app.close();
  app = null;
});

const post = (action, payload) =>
  app.inject({
    method: "POST",
    url: `/api/company/position-assignments/${assignmentId}/${action}`,
    headers: { "x-user": userId },
    payload,
  });

const removeAssignment = (payload) =>
  app.inject({
    method: "DELETE",
    url: `/api/company/position-assignments/${assignmentId}`,
    headers: { "x-user": userId },
    payload,
  });

test("corrects an assignment with no dependent records and audits actor and positions", async () => {
  const state = await mountApp();
  const response = await post("correct", {
    positionId: nextPositionId,
    reason: "پست هنگام ثبت اولیه اشتباه انتخاب شده بود",
  });

  assert.equal(response.statusCode, 200);
  assert.equal(state.assignment.positionId, nextPositionId);
  assert.equal(state.getUpdateCount(), 1);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].userId, userId);
  assert.equal(
    state.audits[0].action,
    "POSITION_ASSIGNMENT_CORRECTED",
  );
  assert.equal(state.audits[0].oldValues.positionId, currentPositionId);
  assert.equal(state.audits[0].newValues.positionId, nextPositionId);
  assert.equal(
    response.json().data.changedById,
    userId,
  );
  assert.equal(response.json().data.changedAt, "2026-12-01T10:00:00.000Z");
});

for (const dependency of [
  "profileSections",
  "performanceGoals",
  "performanceEvaluations",
  "competencyAssessments",
  "evaluationAssignments",
]) {
  test(`rejects correction when ${dependency} are attached`, async () => {
    const state = await mountApp({
      dependencies: { [dependency]: 1 },
    });
    const response = await post("correct", {
      positionId: nextPositionId,
      reason: "اصلاح خطای ثبت اولیه",
    });

    assert.equal(response.statusCode, 409);
    assert.equal(
      response.json().code,
      "POSITION_ASSIGNMENT_HAS_OPERATIONAL_HISTORY",
    );
    assert.equal(state.assignment.positionId, currentPositionId);
    assert.equal(state.getUpdateCount(), 0);
    assert.equal(state.audits.length, 0);
  });
}

test("rejects a position id that is missing or belongs to another company", async () => {
  const state = await mountApp();
  const response = await post("correct", {
    positionId: "22222222-2222-4222-8222-222222222222",
    reason: "اصلاح خطای ثبت اولیه",
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().code, "INVALID_POSITION");
  assert.equal(state.getUpdateCount(), 0);
});

test("rejects correction by a user without the company admin role", async () => {
  const state = await mountApp({ authorized: false });
  const response = await post("correct", {
    positionId: nextPositionId,
    reason: "اصلاح خطای ثبت اولیه",
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
  assert.equal(state.getUpdateCount(), 0);
});

test("cancels a future assignment and persists cancellation metadata and audit", async () => {
  const state = await mountApp({ startDate: futureDate() });
  const response = await post("cancel", {
    reason: "این انتساب اشتباهی و پیش از شروع ثبت شد",
  });
  const { data } = response.json();

  assert.equal(response.statusCode, 200);
  assert.equal(state.assignment.status, "CANCELLED");
  assert.equal(state.assignment.isPrimary, false);
  assert.equal(
    state.assignment.cancellationReason,
    "این انتساب اشتباهی و پیش از شروع ثبت شد",
  );
  assert.ok(state.assignment.cancelledAt instanceof Date);
  assert.equal(state.assignment.cancelledById, userId);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].userId, userId);
  assert.equal(state.audits[0].newValues.status, "CANCELLED");
  assert.equal(data.status, "CANCELLED");
  assert.equal(data.cancelledById, userId);
  assert.ok(data.cancelledAt);
});

test("rejects cancellation after the assignment has started", async () => {
  const state = await mountApp();
  const response = await post("cancel", {
    reason: "لغو اشتباه",
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.json().code, "POSITION_ASSIGNMENT_ALREADY_STARTED");
  assert.equal(state.assignment.status, "ACTIVE");
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

for (const dependency of [
  "profileSections",
  "performanceGoals",
  "performanceEvaluations",
  "competencyAssessments",
  "evaluationAssignments",
]) {
  test(`rejects cancellation when ${dependency} are attached`, async () => {
    const state = await mountApp({
      startDate: futureDate(),
      dependencies: { [dependency]: 1 },
    });
    const response = await post("cancel", {
      reason: "این انتساب دیگر معتبر نیست",
    });

    assert.equal(response.statusCode, 409);
    assert.equal(
      response.json().code,
      "POSITION_ASSIGNMENT_HAS_OPERATIONAL_HISTORY",
    );
    assert.equal(state.assignment.status, "ACTIVE");
    assert.equal(state.getUpdateCount(), 0);
    assert.equal(state.audits.length, 0);
  });
}

test("rejects a second cancellation of a cancelled assignment", async () => {
  const state = await mountApp({
    status: "CANCELLED",
    startDate: futureDate(),
  });
  const response = await post("cancel", {
    reason: "تلاش برای لغو مجدد",
  });

  assert.equal(response.statusCode, 409);
  assert.equal(
    response.json().code,
    "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

test("rejects correction and cancellation for an ended assignment", async () => {
  const state = await mountApp({
    status: "ENDED",
    startDate: futureDate(),
  });
  const correction = await post("correct", {
    positionId: nextPositionId,
    reason: "اصلاح تاریخچه",
  });
  const cancellation = await post("cancel", {
    reason: "لغو تاریخچه",
  });

  assert.equal(correction.statusCode, 409);
  assert.equal(cancellation.statusCode, 409);
  assert.equal(
    correction.json().code,
    "ENDED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(
    cancellation.json().code,
    "ENDED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

test("rejects correction of a cancelled assignment", async () => {
  const state = await mountApp({
    status: "CANCELLED",
    startDate: futureDate(),
  });
  const response = await post("correct", {
    positionId: nextPositionId,
    reason: "اصلاح بعد از لغو",
  });

  assert.equal(response.statusCode, 409);
  assert.equal(
    response.json().code,
    "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

test("requires a non-empty reason for correction and cancellation", async () => {
  const state = await mountApp({ startDate: futureDate() });
  const correction = await post("correct", {
    positionId: nextPositionId,
    reason: "   ",
  });
  const cancellation = await post("cancel", {
    reason: "   ",
  });

  assert.equal(correction.statusCode, 400);
  assert.equal(cancellation.statusCode, 400);
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

test("soft-deletes an assignment without operational history", async () => {
  const state = await mountApp();
  const response = await removeAssignment({
    reason: "ثبت انتساب در پروفایل فعال لازم نیست",
  });

  assert.equal(response.statusCode, 200);
  assert.equal(state.assignment.deletedAt instanceof Date, true);
  assert.equal(state.assignment.deletedById, userId);
  assert.equal(
    state.assignment.deletionReason,
    "ثبت انتساب در پروفایل فعال لازم نیست",
  );
  assert.equal(state.assignment.isPrimary, false);
  assert.equal(state.assignment.status, "ACTIVE");
  assert.equal(state.getUpdateCount(), 1);
  assert.equal(state.audits.length, 1);
  assert.equal(state.audits[0].action, "POSITION_ASSIGNMENT_DELETED");
});

for (const [history, dependencies] of [
  ["performance history", { profileSections: 1 }],
  ["competency history", { competencyAssessments: 1 }],
  [
    "performance and competency history",
    { profileSections: 1, competencyAssessments: 1 },
  ],
]) {
  test(`rejects deletion when assignment has ${history}`, async () => {
    const state = await mountApp({ dependencies });
    const response = await removeAssignment({
      reason: "نباید حذف شود",
    });

    assert.equal(response.statusCode, 409);
    assert.equal(
      response.json().code,
      "POSITION_ASSIGNMENT_DELETE_BLOCKED_BY_HISTORY",
    );
    assert.equal(state.assignment.deletedAt, null);
    assert.equal(state.getUpdateCount(), 0);
    assert.equal(state.audits.length, 0);
  });
}

for (const status of ["ENDED", "CANCELLED"]) {
  test(`soft-deletes a ${status.toLowerCase()} assignment`, async () => {
    const state = await mountApp({ status });
    const response = await removeAssignment({ reason: "بایگانی انتساب" });

    assert.equal(response.statusCode, 200);
    assert.equal(state.assignment.status, status);
    assert.equal(state.assignment.deletedById, userId);
    assert.ok(state.assignment.deletedAt);
    assert.equal(state.audits[0].action, "POSITION_ASSIGNMENT_DELETED");
  });
}

test("rejects logical deletion by a user without company admin access", async () => {
  const state = await mountApp({ authorized: false });
  const response = await removeAssignment({
    reason: "دلیل حذف",
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, "FORBIDDEN");
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

test("does not allow deleting an assignment from another company", async () => {
  const state = await mountApp({ assignmentCompanyId: otherCompanyId });
  const response = await removeAssignment({
    reason: "دلیل حذف",
  });

  assert.equal(response.statusCode, 404);
  assert.equal(response.json().code, "POSITION_ASSIGNMENT_NOT_FOUND");
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});

test("rejects repeated deletion of an already deleted assignment", async () => {
  const state = await mountApp();
  state.assignment.deletedAt = new Date("2026-12-01T10:00:00.000Z");
  state.assignment.deletedById = userId;
  state.assignment.deletionReason = "قبلا حذف شده";
  const response = await removeAssignment({
    reason: "حذف دوباره",
  });

  assert.equal(response.statusCode, 409);
  assert.equal(
    response.json().code,
    "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
  assert.equal(state.audits.length, 0);
});
