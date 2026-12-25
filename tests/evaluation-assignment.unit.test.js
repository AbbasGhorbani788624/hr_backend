import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertAssignmentEvaluatorValid,
  previewCycleParticipants,
  resolveEligibleEmployeeIds,
} from "../src/modules/evaluations/evaluation-assignment.service.js";
import {
  resolveDepartmentManagerEmployeeId,
  resolveDepartmentManagerProposal,
} from "../src/modules/evaluations/evaluation-default-evaluator.js";

const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const employeeA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const employeeB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const external = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

test("assertAssignmentEvaluatorValid rejects evaluator equal to evaluatee", () => {
  assert.throws(
    () =>
      assertAssignmentEvaluatorValid({
        evaluateeEmployeeId: employeeA,
        evaluatorEmployeeId: employeeA,
        evaluatorExternalContactId: null,
      }),
    (error) => error.code === "SELF_EVALUATION" && error.statusCode === 422,
  );
});

test("assertAssignmentEvaluatorValid rejects both internal and external evaluator", () => {
  assert.throws(
    () =>
      assertAssignmentEvaluatorValid({
        evaluateeEmployeeId: employeeA,
        evaluatorEmployeeId: employeeB,
        evaluatorExternalContactId: external,
      }),
    (error) => error.code === "EVALUATOR_CONFLICT" && error.statusCode === 422,
  );
});

test("assertAssignmentEvaluatorValid accepts internal evaluator only", () => {
  assert.doesNotThrow(() =>
    assertAssignmentEvaluatorValid({
      evaluateeEmployeeId: employeeA,
      evaluatorEmployeeId: employeeB,
      evaluatorExternalContactId: null,
    }),
  );
});

test("resolveEligibleEmployeeIds includes employees in selected department descendants", async () => {
  const departmentRows = [
    { id: "department-root", parentId: null },
    { id: "department-child", parentId: "department-root" },
    { id: "department-other", parentId: null },
  ];
  let employeeQuery;
  const prisma = {
    department: {
      findMany: async ({ where }) =>
        where.id?.in
          ? departmentRows.filter((department) =>
              where.id.in.includes(department.id),
            )
          : departmentRows,
    },
    employee: {
      findMany: async ({ where }) => {
        employeeQuery = where;
        return [{ id: employeeA }];
      },
    },
  };

  const result = await resolveEligibleEmployeeIds(prisma, companyId, {
    departmentIds: ["department-root"],
  });

  assert.deepEqual(result, [employeeA]);
  const departmentIds =
    employeeQuery.positionAssignments.some.OR[0].position.departmentId.in;
  assert.deepEqual(departmentIds.sort(), [
    "department-child",
    "department-root",
  ]);
});

test("resolveEligibleEmployeeIds can exclude selected department descendants", async () => {
  const departmentRows = [
    { id: "department-root", parentId: null },
    { id: "department-child", parentId: "department-root" },
  ];
  let employeeQuery;
  const prisma = {
    department: {
      findMany: async ({ where }) =>
        where.id?.in
          ? departmentRows.filter((department) =>
              where.id.in.includes(department.id),
            )
          : departmentRows,
    },
    employee: {
      findMany: async ({ where }) => {
        employeeQuery = where;
        return [{ id: employeeA }];
      },
    },
  };

  await resolveEligibleEmployeeIds(prisma, companyId, {
    departmentIds: ["department-root"],
    includeDescendants: false,
  });

  assert.deepEqual(
    employeeQuery.positionAssignments.some.OR[0].position.departmentId.in,
    ["department-root"],
  );
});

test("participant preview returns incomplete manual proposals without writing assignments", async () => {
  const cycleId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const prisma = {
    evaluationCycle: {
      findFirst: async () => ({
        id: cycleId,
        companyId,
        status: "DRAFT",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
      }),
    },
    employee: {
      findMany: async ({ select }) =>
        select.person
          ? [
              {
                id: employeeA,
                employeeCode: "E-1",
                person: { firstName: "Employee", lastName: "One" },
              },
            ]
          : [{ id: employeeA }],
    },
  };

  const result = await previewCycleParticipants(prisma, {
    companyId,
    cycleId,
    payload: { relationship: "PEER", employeeIds: [employeeA] },
  });

  assert.equal(result.assignments.length, 1);
  assert.equal(result.assignments[0].status, "INCOMPLETE");
  assert.equal(result.assignments[0].source, "MANUAL");
  assert.equal(result.summary.incompleteCount, 1);
});

test("TOP_DOWN preview excludes company-admin evaluatee", async () => {
  const cycleId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const prisma = {
    evaluationCycle: {
      findFirst: async () => ({
        id: cycleId,
        companyId,
        status: "DRAFT",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
      }),
    },
    department: {
      findMany: async () => [{ id: "department-root" }],
    },
    employee: {
      findMany: async ({ where, select }) => {
        if (where?.person?.user?.companyRoles) {
          return [{ id: employeeA }];
        }
        if (select?.person) {
          return [
            {
              id: employeeB,
              employeeCode: "E-2",
              person: { firstName: "Staff", lastName: "Two" },
            },
          ];
        }
        return [{ id: employeeA }, { id: employeeB }];
      },
      findFirst: async () => ({ id: employeeB }),
    },
    employeePositionAssignment: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
    positionRelation: { findMany: async () => [] },
    position: { findFirst: async () => null, findMany: async () => [] },
  };

  const result = await previewCycleParticipants(prisma, {
    companyId,
    cycleId,
    payload: {
      relationship: "TOP_DOWN",
      departmentIds: ["department-root"],
      includeDescendants: false,
    },
  });

  assert.equal(result.assignments.length, 1);
  assert.equal(result.assignments[0].evaluateeEmployeeId, employeeB);
  assert.equal(
    result.assignments.some((row) => row.evaluateeEmployeeId === employeeA),
    false,
  );
});

test("TOP_DOWN preview assigns UNIT_DELEGATED evaluator to scoped employees", async () => {
  const cycleId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const delegatedEvaluator = employeeA;
  const prisma = {
    evaluationCycle: {
      findFirst: async () => ({
        id: cycleId,
        companyId,
        status: "DRAFT",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
      }),
    },
    department: {
      findMany: async () => [{ id: "department-root" }],
    },
    employee: {
      findMany: async ({ where, select }) => {
        if (where?.person?.user?.companyRoles) {
          return [{ id: employeeA }];
        }
        if (select?.person) {
          const rows = [
            {
              id: employeeA,
              employeeCode: "E-1",
              person: { firstName: "Delegate", lastName: "Evaluator" },
            },
            {
              id: employeeB,
              employeeCode: "E-2",
              person: { firstName: "Staff", lastName: "Two" },
            },
          ];
          const ids = where?.id?.in;
          if (!ids) {
            return rows;
          }
          const allowed = new Set(ids);
          return rows.filter((row) => allowed.has(row.id));
        }
        return [{ id: employeeA }, { id: employeeB }];
      },
      findFirst: async ({ where }) =>
        where?.id === delegatedEvaluator ? { id: delegatedEvaluator } : null,
    },
    employeePositionAssignment: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
    positionRelation: { findMany: async () => [] },
    position: { findFirst: async () => null, findMany: async () => [] },
  };

  const result = await previewCycleParticipants(prisma, {
    companyId,
    cycleId,
    payload: {
      relationship: "TOP_DOWN",
      departmentIds: ["department-root"],
      includeDescendants: false,
      topDownDelegatedEvaluatorEmployeeId: delegatedEvaluator,
    },
  });

  assert.equal(result.assignments.length, 1);
  assert.equal(result.assignments[0].evaluateeEmployeeId, employeeB);
  assert.equal(result.assignments[0].evaluatorEmployeeId, delegatedEvaluator);
  assert.equal(result.assignments[0].source, "UNIT_DELEGATED");
});

test("TOP_DOWN preview errors when only company-admin remains", async () => {
  const cycleId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const prisma = {
    evaluationCycle: {
      findFirst: async () => ({
        id: cycleId,
        companyId,
        status: "DRAFT",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
      }),
    },
    department: {
      findMany: async () => [{ id: "department-root" }],
    },
    employee: {
      findMany: async ({ where }) => {
        if (where?.person?.user?.companyRoles) {
          return [{ id: employeeA }];
        }
        return [{ id: employeeA }];
      },
      findFirst: async () => null,
    },
    employeePositionAssignment: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
    positionRelation: { findMany: async () => [] },
    position: { findFirst: async () => null, findMany: async () => [] },
  };

  await assert.rejects(
    () =>
      previewCycleParticipants(prisma, {
        companyId,
        cycleId,
        payload: {
          relationship: "TOP_DOWN",
          departmentIds: ["department-root"],
          includeDescendants: false,
        },
      }),
    (error) =>
      error.code === "NO_ELIGIBLE_EVALUATEES" && error.statusCode === 422,
  );
});

test("PEER preview still includes company-admin as evaluatee", async () => {
  const cycleId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const prisma = {
    evaluationCycle: {
      findFirst: async () => ({
        id: cycleId,
        companyId,
        status: "DRAFT",
        startDate: new Date("2026-01-01T00:00:00.000Z"),
      }),
    },
    employee: {
      findMany: async ({ select }) =>
        select.person
          ? [
              {
                id: employeeA,
                employeeCode: "E-1",
                person: { firstName: "Admin", lastName: "One" },
              },
            ]
          : [{ id: employeeA }],
    },
  };

  const result = await previewCycleParticipants(prisma, {
    companyId,
    cycleId,
    payload: { relationship: "PEER", employeeIds: [employeeA] },
  });

  assert.equal(result.assignments.length, 1);
  assert.equal(result.assignments[0].evaluateeEmployeeId, employeeA);
});

test("resolveEligibleEmployeeIds does not support selecting all employees", async () => {
  await assert.rejects(
    resolveEligibleEmployeeIds({}, companyId, { allEligible: true }),
    (error) =>
      error.code === "PARTICIPANTS_REQUIRED" && error.statusCode === 422,
  );
});

test("resolveDepartmentManagerEmployeeId follows parent departments", async () => {
  const prisma = {
    department: {
      findMany: async () => [
        {
          id: "department-child",
          parentId: "department-parent",
          managerPositionId: null,
        },
        {
          id: "department-parent",
          parentId: null,
          managerPositionId: "manager-position",
        },
      ],
    },
    position: { findFirst: async () => ({ id: "manager-position" }) },
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "manager-assignment",
          employeeId: employeeB,
          positionId: "manager-position",
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01T00:00:00.000Z"),
          endDate: null,
          employee: {
            id: employeeB,
            person: { firstName: "Manager", lastName: "Person" },
          },
        },
      ],
    },
    employee: { findFirst: async () => ({ id: employeeB }) },
  };

  const managerId = await resolveDepartmentManagerEmployeeId(prisma, {
    companyId,
    departmentId: "department-child",
    asOfDate: new Date("2026-01-01T00:00:00.000Z"),
  });

  assert.equal(managerId, employeeB);
});

test("resolveDepartmentManagerProposal identifies the source department", async () => {
  const prisma = {
    department: {
      findMany: async () => [
        {
          id: "department-child",
          parentId: "department-parent",
          managerPositionId: null,
        },
        {
          id: "department-parent",
          parentId: null,
          managerPositionId: "manager-position",
        },
      ],
    },
    position: { findFirst: async () => ({ id: "manager-position" }) },
    employeePositionAssignment: {
      findMany: async () => [
        {
          id: "manager-assignment",
          employeeId: employeeB,
          positionId: "manager-position",
          assignmentType: "PRIMARY",
          startDate: new Date("2020-01-01T00:00:00.000Z"),
          endDate: null,
          employee: {
            id: employeeB,
            person: { firstName: "Manager", lastName: "Person" },
          },
        },
      ],
    },
    employee: { findFirst: async () => ({ id: employeeB }) },
  };

  const proposal = await resolveDepartmentManagerProposal(prisma, {
    companyId,
    departmentId: "department-child",
    asOfDate: new Date("2026-01-01T00:00:00.000Z"),
  });

  assert.deepEqual(proposal, {
    evaluatorEmployeeId: employeeB,
    sourceDepartmentId: "department-parent",
  });
});