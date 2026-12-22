import assert from "node:assert/strict";
import { test } from "node:test";
import { assertCanReadAssignment } from "../src/modules/evaluations/evaluation.authorization.js";
import { assertCanReadAssignmentGoals } from "../src/modules/evaluations/evaluation-participation.authorization.js";
import {
  assertCanReadEvaluationAnalysis,
  assertCanReadEvaluationResult,
  assertCanPublishEvaluationResult,
} from "../src/modules/evaluations/evaluation-result.authorization.js";

const companyId = "11111111-1111-4111-8111-111111111111";
const assignment = {
  evaluateeEmployeeId: "ev1",
  evaluatorEmployeeId: "er1",
  evaluatorExternalContactId: null,
  relationship: "TOP_DOWN",
};

const makeTx = ({ admin = false, employeeId = null, grantRead = false } = {}) => ({
  user: {
    findUnique: async () => ({
      person: {
        employee: employeeId
          ? { id: employeeId, companyId }
          : null,
      },
    }),
  },
  userCompanyRole: {
    findFirst: async ({ where }) => {
      if (!admin) {
        return null;
      }
      if (
        where.role?.is?.code === "COMPANY_ADMIN" &&
        where.userId &&
        where.companyId === companyId
      ) {
        return { id: "admin" };
      }
      return null;
    },
  },
  rolePermission: {
    findFirst: async () => (grantRead ? { id: "grant" } : null),
  },
});

test("company admin can read any assignment in their company", async () => {
  await assertCanReadAssignment(
    makeTx({ admin: true }),
    "admin-user",
    companyId,
    assignment,
  );
});

test("HR delegate with assignments.read cannot read arbitrary assignment", async () => {
  await assert.rejects(
    () =>
      assertCanReadAssignment(
        makeTx({ grantRead: true, employeeId: "other" }),
        "delegate",
        companyId,
        assignment,
      ),
    (error) => error.code === "FORBIDDEN",
  );
});

test("evaluator can read own assignment without admin role", async () => {
  await assertCanReadAssignment(
    makeTx({ employeeId: "er1" }),
    "evaluator-user",
    companyId,
    assignment,
  );
});

test("HR delegate cannot read assignment goals without party membership", async () => {
  await assert.rejects(
    () =>
      assertCanReadAssignmentGoals(
        makeTx({ grantRead: true, employeeId: "other" }),
        "delegate",
        companyId,
        assignment,
      ),
    (error) => error.code === "FORBIDDEN",
  );
});

test("HR delegate cannot read evaluation analysis", async () => {
  await assert.rejects(
    () =>
      assertCanReadEvaluationAnalysis(
        makeTx({ grantRead: true, employeeId: "other" }),
        "delegate",
        companyId,
        assignment,
      ),
    (error) => error.code === "FORBIDDEN",
  );
});

test("evaluator can read analysis for own assignment", async () => {
  const result = await assertCanReadEvaluationAnalysis(
    makeTx({ employeeId: "er1" }),
    "evaluator-user",
    companyId,
    assignment,
  );
  assert.equal(result.role, "evaluator");
});

test("evaluatee gets pending view for unpublished evaluation result", async () => {
  const draft = await assertCanReadEvaluationResult(
    makeTx({ employeeId: "ev1" }),
    "evaluatee-user",
    companyId,
    assignment,
    { status: "DRAFT" },
  );
  assert.equal(draft.role, "evaluatee");
  assert.equal(draft.view, "pending");

  const missing = await assertCanReadEvaluationResult(
    makeTx({ employeeId: "ev1" }),
    "evaluatee-user",
    companyId,
    assignment,
    null,
  );
  assert.equal(missing.view, "pending");
});

test("publish result requires company admin or assignment evaluator", async () => {
  await assert.rejects(
    () =>
      assertCanPublishEvaluationResult(
        makeTx({ grantRead: true }),
        "delegate",
        companyId,
        assignment,
      ),
    (error) => error.code === "FORBIDDEN",
  );
});

test("assignment evaluator can publish evaluation result", async () => {
  const result = await assertCanPublishEvaluationResult(
    makeTx({ employeeId: "er1" }),
    "evaluator-user",
    companyId,
    assignment,
  );
  assert.equal(result.role, "evaluator");
});