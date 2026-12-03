import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import Fastify from "fastify";
import { assertValidWorkDepartment } from "../src/modules/departments/department.validation.js";
import { resolveWorkDepartmentId } from "../src/modules/departments/work-department.js";
import personPositionProfileRoutes from "../src/modules/person-profile/person-position-profile.routes.js";
import {
  createPersonPositionAssignment,
  updatePersonPositionAssignment,
} from "../src/modules/person-profile/person-position-profile.service.js";

const userId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const otherCompanyId = "22222222-2222-4222-8222-222222222222";
const assignmentId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const positionId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const workDeptId = "11111111-1111-4111-8111-111111111111";
const posDeptId = "99999999-9999-4999-8999-999999999999";
const foreignDeptId = "88888888-8888-4888-8888-888888888888";

let app;

const activeDepartments = new Map([
  [`${companyId}:${workDeptId}`, true],
  [`${otherCompanyId}:${foreignDeptId}`, true],
]);

const departmentFindFirst = async ({ where }) => {
  const key = `${where.companyId}:${where.id}`;
  if (where.status === "ACTIVE" && activeDepartments.get(key)) {
    return { id: where.id };
  }
  return null;
};

test("assertValidWorkDepartment accepts active department in company", async () => {
  const tx = { department: { findFirst: departmentFindFirst } };
  await assert.doesNotReject(() =>
    assertValidWorkDepartment(tx, companyId, workDeptId),
  );
});

test("assertValidWorkDepartment rejects missing department", async () => {
  const tx = { department: { findFirst: async () => null } };
  await assert.rejects(
    () => assertValidWorkDepartment(tx, companyId, workDeptId),
    (error) => error.code === "WORK_DEPARTMENT_NOT_FOUND",
  );
});

test("assertValidWorkDepartment rejects department in another company", async () => {
  const tx = { department: { findFirst: departmentFindFirst } };
  await assert.rejects(
    () => assertValidWorkDepartment(tx, companyId, foreignDeptId),
    (error) => error.code === "WORK_DEPARTMENT_NOT_FOUND",
  );
});

test("resolveWorkDepartmentId falls back to position department", () => {
  assert.equal(
    resolveWorkDepartmentId({ workDepartmentId: null }, { departmentId: posDeptId }),
    posDeptId,
  );
  assert.equal(
    resolveWorkDepartmentId({ workDepartmentId: workDeptId }, { departmentId: posDeptId }),
    workDeptId,
  );
});

const buildAssignmentHarness = ({
  workDepartmentId = null,
  positionDepartmentId = posDeptId,
} = {}) => {
  const assignment = {
    id: assignmentId,
    companyId,
    employeeId,
    positionId,
    workDepartmentId,
    assignmentType: "PRIMARY",
    isPrimary: true,
    startDate: new Date("2020-01-01"),
    endDate: null,
    allocationPercentage: null,
    status: "ACTIVE",
    cancellationReason: null,
    cancelledAt: null,
    cancelledById: null,
    deletionReason: null,
    deletedAt: null,
    deletedById: null,
    position: {
      id: positionId,
      positionCode: "POS-1",
      title: "کارشناس",
      description: null,
      status: "ACTIVE",
      positionType: null,
      managementLevel: null,
      departmentId: positionDepartmentId,
      department: positionDepartmentId
        ? { id: positionDepartmentId, name: "Unit A" }
        : null,
      competencies: [],
    },
    profileSections: [],
  };

  const tx = {
    employee: {
      findFirst: async () => ({
        id: employeeId,
        companyId,
        personId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      }),
    },
    department: { findFirst: departmentFindFirst },
    employeePositionAssignment: {
      findFirst: async () => assignment,
      findMany: async () => [assignment],
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }) => {
        Object.assign(assignment, { id: assignmentId, ...data });
        return { id: assignmentId };
      },
      update: async ({ data }) => {
        Object.assign(assignment, data);
        return assignment;
      },
    },
    $queryRaw: async () => [{ id: positionId }],
  };

  const fastify = {
    prisma: {
      ...tx,
      position: { findMany: async () => [] },
      auditLog: { findMany: async () => [] },
      $transaction: async (callback) => callback(tx),
    },
  };

  return { fastify, assignment };
};

test("createPersonPositionAssignment stores workDepartmentId when valid", async () => {
  const { fastify, assignment } = buildAssignmentHarness();
  const created = await createPersonPositionAssignment(fastify, userId, {
    positionId,
    assignmentType: "PRIMARY",
    startDate: "2020-01-01",
    workDepartmentId: workDeptId,
  });
  assert.equal(assignment.workDepartmentId, workDeptId);
  assert.equal(created.workDepartmentId, workDeptId);
  assert.equal(created.effectiveWorkDepartmentId, workDeptId);
});

test("createPersonPositionAssignment allows explicit null workDepartmentId", async () => {
  const { fastify, assignment } = buildAssignmentHarness();
  const created = await createPersonPositionAssignment(fastify, userId, {
    positionId,
    assignmentType: "TEMPORARY",
    startDate: "2020-01-01",
    workDepartmentId: null,
  });
  assert.equal(assignment.workDepartmentId, null);
  assert.equal(created.effectiveWorkDepartmentId, posDeptId);
});

test("createPersonPositionAssignment rejects foreign company department", async () => {
  const { fastify } = buildAssignmentHarness();
  await assert.rejects(
    () =>
      createPersonPositionAssignment(fastify, userId, {
        positionId,
        assignmentType: "PRIMARY",
        startDate: "2020-01-01",
        workDepartmentId: foreignDeptId,
      }),
    (error) => error.code === "WORK_DEPARTMENT_NOT_FOUND",
  );
});

test("updatePersonPositionAssignment changes workDepartmentId", async () => {
  const { fastify, assignment } = buildAssignmentHarness({ workDepartmentId: null });
  const updated = await updatePersonPositionAssignment(
    fastify,
    userId,
    assignmentId,
    { workDepartmentId: workDeptId },
  );
  assert.equal(assignment.workDepartmentId, workDeptId);
  assert.equal(updated.workDepartmentId, workDeptId);
});

test("updatePersonPositionAssignment clears workDepartmentId with null", async () => {
  const { fastify, assignment } = buildAssignmentHarness({ workDepartmentId: workDeptId });
  const updated = await updatePersonPositionAssignment(
    fastify,
    userId,
    assignmentId,
    { workDepartmentId: null },
  );
  assert.equal(assignment.workDepartmentId, null);
  assert.equal(updated.effectiveWorkDepartmentId, posDeptId);
});

test("updatePersonPositionAssignment preserves workDepartmentId when omitted", async () => {
  const { fastify, assignment } = buildAssignmentHarness({ workDepartmentId: workDeptId });
  await updatePersonPositionAssignment(fastify, userId, assignmentId, {
    allocationPercentage: 50,
  });
  assert.equal(assignment.workDepartmentId, workDeptId);
  assert.equal(assignment.allocationPercentage, 50);
});

const mountHttpApp = (initialWorkDepartmentId = workDeptId) => {
  const { fastify: harness, assignment } = buildAssignmentHarness({
    workDepartmentId: initialWorkDepartmentId,
  });
  return { harness, assignment };
};

afterEach(async () => {
  if (app) await app.close();
  app = null;
});

test("PATCH route rejects unknown field (tenant auth unchanged)", async () => {
  const { harness } = mountHttpApp();
  app = Fastify();
  app.decorate("authenticate", async (request, reply) => {
    if (!request.headers["x-user"]) {
      return reply.code(401).send({ success: false, code: "UNAUTHORIZED" });
    }
    request.auth = { userId: request.headers["x-user"] };
  });
  app.decorate("prisma", harness.prisma);
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 400).send({
      success: false,
      message: error.message,
      code: error.code,
    }),
  );
  await app.register(personPositionProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();

  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: { rogueField: true },
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().code, "INVALID_POSITION_ASSIGNMENT_FIELD");
});

test("PATCH route updates workDepartmentId through HTTP", async () => {
  const { harness, assignment } = mountHttpApp(null);
  app = Fastify();
  app.decorate("authenticate", async (request, reply) => {
    request.auth = { userId: request.headers["x-user"] };
  });
  app.decorate("prisma", harness.prisma);
  app.setErrorHandler((error, request, reply) =>
    reply.code(error.statusCode ?? 400).send({
      success: false,
      message: error.message,
      code: error.code,
    }),
  );
  await app.register(personPositionProfileRoutes, {
    prefix: "/api/me/profile/person",
  });
  await app.ready();

  const response = await app.inject({
    method: "PATCH",
    url: `/api/me/profile/person/positions/${assignmentId}`,
    headers: { "x-user": userId },
    payload: { workDepartmentId: workDeptId },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(assignment.workDepartmentId, workDeptId);
  assert.equal(response.json().data.effectiveWorkDepartmentId, workDeptId);
});