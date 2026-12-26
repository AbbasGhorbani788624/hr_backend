import assert from "node:assert/strict";
import { test } from "node:test";
import { GOAL_REJECT_API_POLICY } from "../src/modules/evaluations/goal-agreement-reject.policy.js";
import { rejectAssignmentGoals } from "../src/modules/evaluations/evaluation-goal.service.js";
import { evaluationNotificationDedupeKey } from "../src/modules/evaluations/evaluation-notification-keys.js";
import { isInitialGoalsAgreementMet } from "../src/modules/evaluations/evaluation-initial-expiry.service.js";
import { assertCanEditAssignmentGoals } from "../src/modules/evaluations/evaluation-participation.authorization.js";

test("reject API policy: no role is allowed (evaluatee-only flow retired)", () => {
  assert.deepEqual(GOAL_REJECT_API_POLICY.allowedRoles, []);
  assert.equal(GOAL_REJECT_API_POLICY.errorCode, "GOAL_REJECT_NOT_ALLOWED");
  assert.equal(GOAL_REJECT_API_POLICY.routes.length, 2);
});

test("rejectAssignmentGoals is forbidden for every caller", async () => {
  await assert.rejects(
    () =>
      rejectAssignmentGoals({}, {
        companyId: "c",
        assignmentId: "a",
        userId: "u",
        reason: "test",
      }),
    (err) => err.code === GOAL_REJECT_API_POLICY.errorCode,
  );
});

test("evaluatee final approval notification dedupe key is stable per batch", () => {
  const batch = "2026-01-01T00:00:00.000Z";
  const key = evaluationNotificationDedupeKey.goalsEvaluateeFinalApprovalPending(
    "assign-1",
    batch,
  );
  assert.equal(key, `eval:goals-evaluatee-final:assign-1:${batch}`);
});

test("isInitialGoalsAgreementMet requires tri-party approval and locked goals", async () => {
  const assignment = {
    evaluatorGoalsApprovedAt: new Date(),
    companyAdminGoalsApprovedAt: new Date(),
    evaluateeGoalsApprovedAt: new Date(),
  };
  const prisma = {
    evaluationGoal: {
      count: async ({ where }) => {
        if (where.status?.not === "LOCKED") return 0;
        if (where.status === "LOCKED") return 2;
        return 0;
      },
    },
    evaluationSelfAssessment: {
      findFirst: async () => ({ status: "SUBMITTED" }),
    },
  };
  assert.equal(
    await isInitialGoalsAgreementMet(prisma, {
      companyId: "c",
      assignmentId: "a",
      assignment,
    }),
    true,
  );

  assert.equal(
    await isInitialGoalsAgreementMet(prisma, {
      companyId: "c",
      assignmentId: "a",
      assignment: {
        ...assignment,
        companyAdminGoalsApprovedAt: null,
      },
    }),
    false,
  );
});

test("assertCanEditAssignmentGoals allows company admin without evaluator role", async () => {
  const companyId = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const assignment = {
    evaluatorEmployeeId: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    evaluateeEmployeeId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
  };
  const tx = {
    user: {
      findUnique: async () => ({
        person: { employee: null },
      }),
    },
    userCompanyRole: {
      findFirst: async () => ({ id: "admin-role-row" }),
    },
  };
  const role = await assertCanEditAssignmentGoals(
    tx,
    "admin-user",
    companyId,
    assignment,
  );
  assert.equal(role.role, "COMPANY_ADMIN");
});