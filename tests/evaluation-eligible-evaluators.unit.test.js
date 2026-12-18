import assert from "node:assert/strict";
import { test } from "node:test";
import { assertEvaluatorEligibleForAssignment } from "../src/modules/evaluations/evaluation-eligible-evaluators.service.js";
import { getActiveDepartmentSubtreeIds } from "../src/modules/evaluations/evaluation-department-scope.util.js";

const companyId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const employeeA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const asOfDate = new Date("2026-01-01T00:00:00.000Z");

test("assertEvaluatorEligibleForAssignment rejects self evaluation", async () => {
  await assert.rejects(
    assertEvaluatorEligibleForAssignment(
      { employee: { findFirst: async () => null } },
      {
        companyId,
        evaluateeEmployeeId: employeeA,
        evaluatorEmployeeId: employeeA,
        relationship: "TOP_DOWN",
        asOfDate,
      },
    ),
    (error) => error.code === "SELF_EVALUATION" && error.statusCode === 422,
  );
});

test("getActiveDepartmentSubtreeIds walks descendants", async () => {
  const prisma = {
    department: {
      findMany: async () => [
        { id: "root", parentId: null },
        { id: "child", parentId: "root" },
      ],
    },
  };
  const ids = await getActiveDepartmentSubtreeIds(prisma, companyId, ["root"]);
  assert.deepEqual(ids.sort(), ["child", "root"]);
});

test("assertEvaluatorEligibleForAssignment rejects unknown structural evaluator", async () => {
  const prisma = {
    employee: {
      findFirst: async ({ where }) =>
        where.id === employeeA ? { id: employeeA } : null,
      findMany: async () => [],
    },
    department: { findMany: async () => [] },
    position: { findFirst: async () => null },
    employeePositionAssignment: { findMany: async () => [] },
    employeeJobAssignment: { findMany: async () => [] },
    positionRelation: { findFirst: async () => null },
  };

  await assert.rejects(
    assertEvaluatorEligibleForAssignment(prisma, {
      companyId,
      evaluateeEmployeeId: employeeA,
      evaluatorEmployeeId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      relationship: "TOP_DOWN",
      asOfDate,
    }),
    (error) =>
      error.code === "INVALID_STRUCTURAL_EVALUATOR" && error.statusCode === 422,
  );
});