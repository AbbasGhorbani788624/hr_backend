import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import Fastify from "fastify";
import personPositionProfileRoutes from "../src/modules/person-profile/person-position-profile.routes.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const assignmentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const positionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";

let app;

const mountApp = async ({
  status = "ACTIVE",
  auditLogs = [],
  deletedAt = null,
} = {}) => {
  const assignment = {
    id: assignmentId,
    positionId,
    assignmentType: "PRIMARY",
    isPrimary: true,
    startDate: new Date("2020-01-01T00:00:00.000Z"),
    endDate: null,
    allocationPercentage: null,
    status,
    cancellationReason:
      status === "CANCELLED" ? "ثبت اشتباه" : null,
    cancelledAt:
      status === "CANCELLED"
        ? new Date("2026-12-01T10:00:00.000Z")
        : null,
    cancelledById: status === "CANCELLED" ? userId : null,
    deletionReason: deletedAt ? "انتساب باید از پروفایل فعال حذف شود" : null,
    deletedAt,
    deletedById: deletedAt ? userId : null,
    position: {
      id: positionId,
      positionCode: "POS-1",
      title: "کارشناس",
      description: null,
      status: "ACTIVE",
      positionType: null,
      managementLevel: null,
      department: null,
      competencies: [],
    },
    profileSections: [],
  };
  let updateCount = 0;

  const employee = {
    findFirst: async () => ({
      id: employeeId,
      companyId,
      personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    }),
  };
  const employeePositionAssignment = {
    findFirst: async () => assignment,
    findMany: async () => [assignment],
    updateMany: async () => ({ count: 0 }),
    update: async ({ data }) => {
      Object.assign(assignment, data);
      updateCount += 1;
    },
  };
  const tx = {
    employee,
    employeePositionAssignment,
    $queryRaw: async () => [],
  };
  const prisma = {
    ...tx,
    position: {
      findMany: async () => [],
    },
    auditLog: {
      findMany: async () => auditLogs,
    },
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
    }),
  );
  await app.register(personPositionProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();

  return {
    assignment,
    getUpdateCount: () => updateCount,
  };
};

afterEach(async () => {
  if (app) await app.close();
  app = null;
});

test("position assignment PATCH edits its dates and allocation", async () => {
  const state = await mountApp();
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      startDate: "2020-02-01",
      endDate: "2020-12-31",
      allocationPercentage: 75,
      assignmentType: "TEMPORARY",
    },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.startDate, "2020-02-01");
  assert.equal(response.json().data.endDate, "2020-12-31");
  assert.equal(response.json().data.allocationPercentage, 75);
  assert.equal(response.json().data.assignmentType, "TEMPORARY");
  assert.equal(state.getUpdateCount(), 1);
});

test("ending a position assignment records today's end date and clears primary", async () => {
  const state = await mountApp();
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      status: "ENDED",
    },
  });
  const today = new Date().toISOString().slice(0, 10);

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().data.status, "ENDED");
  assert.equal(response.json().data.endDate, today);
  assert.equal(response.json().data.isPrimary, false);
  assert.equal(state.assignment.isPrimary, false);
});

test("position assignment PATCH rejects an end date before its start", async () => {
  const state = await mountApp();
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      startDate: "2020-06-01",
      endDate: "2020-05-31",
    },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(state.getUpdateCount(), 0);
});

test("position assignment PATCH rejects fields outside its contract", async () => {
  const state = await mountApp();
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      positionId,
    },
  });

  assert.equal(response.statusCode, 400);
  assert.equal(state.getUpdateCount(), 0);
});

test("ended position assignments cannot be edited or reactivated", async () => {
  const state = await mountApp({ status: "ENDED" });
  state.assignment.endDate = new Date("2025-01-01T00:00:00.000Z");
  const metadataResponse = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      allocationPercentage: 50,
    },
  });
  const reactivateResponse = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      status: "ACTIVE",
    },
  });

  assert.equal(metadataResponse.statusCode, 409);
  assert.equal(reactivateResponse.statusCode, 409);
  assert.equal(metadataResponse.json().code, "ENDED_POSITION_ASSIGNMENT_IMMUTABLE");
  assert.equal(reactivateResponse.json().code, "ENDED_POSITION_ASSIGNMENT_IMMUTABLE");
  assert.equal(state.getUpdateCount(), 0);
});

test("ended position profile data cannot be edited", async () => {
  const state = await mountApp({ status: "ENDED" });
  state.assignment.endDate = new Date("2025-01-01T00:00:00.000Z");
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}/profile`,
    headers: { "x-user": userId },
    payload: {
      performance: {
        description: "نباید ذخیره شود",
      },
    },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(response.json().code, "ENDED_POSITION_ASSIGNMENT_IMMUTABLE");
  assert.equal(state.getUpdateCount(), 0);
});

test("cancelled position assignments cannot be edited or reactivated", async () => {
  const state = await mountApp({ status: "CANCELLED" });
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      status: "ACTIVE",
    },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(
    response.json().code,
    "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
});

test("soft-deleted position assignments cannot be edited or reactivated", async () => {
  const state = await mountApp({
    deletedAt: new Date("2026-12-01T10:00:00.000Z"),
  });
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: {
      status: "ACTIVE",
    },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(
    response.json().code,
    "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
});

test("cancelled position profile data cannot be edited", async () => {
  const state = await mountApp({ status: "CANCELLED" });
  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}/profile`,
    headers: { "x-user": userId },
    payload: {
      performance: {
        description: "نباید ذخیره شود",
      },
    },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(
    response.json().code,
    "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
  );
  assert.equal(state.getUpdateCount(), 0);
});

test("GET position profile exposes immutable correction history with actor", async () => {
  const historyEvent = {
    id: "99999999-9999-4999-8999-999999999999",
    entityId: assignmentId,
    userId,
    action: "POSITION_ASSIGNMENT_CORRECTED",
    oldValues: {
      positionId,
      positionCode: "POS-OLD",
      positionTitle: "پست قبلی",
    },
    newValues: {
      positionId: "11111111-1111-4111-8111-111111111111",
      positionCode: "POS-NEW",
      positionTitle: "پست صحیح",
      reason: "اشتباه اولیه",
    },
    createdAt: new Date("2026-12-01T10:00:00.000Z"),
    user: {
      id: userId,
      username: "admin",
      person: {
        firstName: "مدیر",
        lastName: "شرکت",
      },
    },
  };
  const cancellationEvent = {
    id: "88888888-8888-4888-8888-888888888888",
    entityId: assignmentId,
    userId,
    action: "POSITION_ASSIGNMENT_CANCELLED",
    oldValues: {
      status: "ACTIVE",
      positionId,
      positionCode: "POS-OLD",
      positionTitle: "پست قبلی",
    },
    newValues: {
      status: "CANCELLED",
      reason: "پست عملیاتی نشده بود",
      cancelledAt: "2026-12-01T11:00:00.000Z",
    },
    createdAt: new Date("2026-12-01T11:00:00.000Z"),
    user: {
      id: userId,
      username: "admin",
      person: {
        firstName: "مدیر",
        lastName: "شرکت",
      },
    },
  };
  const deletionEvent = {
    id: "77777777-7777-4777-8777-777777777777",
    entityId: assignmentId,
    userId,
    action: "POSITION_ASSIGNMENT_DELETED",
    oldValues: {
      status: "ACTIVE",
      positionId,
      positionCode: "POS-1",
      positionTitle: "کارشناس",
    },
    newValues: {
      status: "ACTIVE",
      deleted: true,
      reason: "انتساب باید از پروفایل فعال حذف شود",
      deletedAt: "2026-12-01T12:00:00.000Z",
    },
    createdAt: new Date("2026-12-01T12:00:00.000Z"),
    user: {
      id: userId,
      username: "admin",
      person: {
        firstName: "مدیر",
        lastName: "شرکت",
      },
    },
  };
  await mountApp({ auditLogs: [historyEvent, cancellationEvent, deletionEvent] });
  const response = await app.inject({
    method: "GET",
    url: "/api/me/profile/person/positions",
    headers: { "x-user": userId },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data.assignments[0].history[0], {
    id: historyEvent.id,
    action: "POSITION_ASSIGNMENT_CORRECTED",
    previousPosition: {
      id: positionId,
      positionCode: "POS-OLD",
      title: "پست قبلی",
    },
    newPosition: {
      id: "11111111-1111-4111-8111-111111111111",
      positionCode: "POS-NEW",
      title: "پست صحیح",
    },
    reason: "اشتباه اولیه",
    actor: {
      id: userId,
      username: "admin",
      displayName: "مدیر شرکت",
    },
    createdAt: "2026-12-01T10:00:00.000Z",
  });
  assert.deepEqual(response.json().data.assignments[0].history[1], {
    id: cancellationEvent.id,
    action: "POSITION_ASSIGNMENT_CANCELLED",
    previousPosition: {
      id: positionId,
      positionCode: "POS-OLD",
      title: "پست قبلی",
    },
    newPosition: null,
    reason: "پست عملیاتی نشده بود",
    actor: {
      id: userId,
      username: "admin",
      displayName: "مدیر شرکت",
    },
    createdAt: "2026-12-01T11:00:00.000Z",
  });
  assert.equal(response.json().data.assignments[0].history[2].action, deletionEvent.action);
  assert.equal(response.json().data.assignments[0].history[2].reason, deletionEvent.newValues.reason);
  assert.equal(
    response.json().data.assignments[0].history[2].actor.displayName,
    "مدیر شرکت",
  );
});

test("deleted assignments are excluded from active profiles and returned in archive history", async () => {
  const deletedAt = new Date("2026-12-01T12:00:00.000Z");
  await mountApp({ deletedAt });

  const response = await app.inject({
    method: "GET",
    url: "/api/me/profile/person/positions",
    headers: { "x-user": userId },
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().data.assignments, []);
  assert.equal(response.json().data.deletedAssignments.length, 1);
  assert.equal(
    response.json().data.deletedAssignments[0].deletionReason,
    "انتساب باید از پروفایل فعال حذف شود",
  );
  assert.equal(
    response.json().data.deletedAssignments[0].deletedAt,
    deletedAt.toISOString(),
  );
});
