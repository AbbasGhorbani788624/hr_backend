import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasEvaluatorAndAdminGoalApproval,
  hasTriPartyGoalApproval,
  resetAssignmentGoalApprovals,
  resetGoalApprovalsAfterContentChange,
} from "../src/modules/evaluations/evaluation-goal-agreement-reset.service.js";

test("resetAssignmentGoalApprovals clears all three parties and lock metadata", () => {
  const patch = resetAssignmentGoalApprovals({ goalsWorkflowStatus: "PENDING_APPROVAL" });
  assert.equal(patch.evaluatorGoalsApprovedAt, null);
  assert.equal(patch.companyAdminGoalsApprovedAt, null);
  assert.equal(patch.evaluateeGoalsApprovedAt, null);
  assert.equal(patch.goalsLockedAt, null);
  assert.equal(patch.goalsWorkflowStatus, "PENDING_APPROVAL");
});

test("hasTriPartyGoalApproval requires evaluator admin and evaluatee", () => {
  const base = {
    evaluatorGoalsApprovedAt: new Date(),
    companyAdminGoalsApprovedAt: new Date(),
    evaluateeGoalsApprovedAt: new Date(),
  };
  assert.equal(hasTriPartyGoalApproval(base), true);
  assert.equal(
    hasTriPartyGoalApproval({ ...base, evaluateeGoalsApprovedAt: null }),
    false,
  );
});

test("resetGoalApprovalsAfterContentChange keeps evaluator approval on admin edit", () => {
  const patch = resetGoalApprovalsAfterContentChange("COMPANY_ADMIN");
  assert.equal(patch.evaluatorGoalsApprovedAt, undefined);
  assert.equal(patch.companyAdminGoalsApprovedAt, undefined);
  assert.equal(patch.evaluateeGoalsApprovedAt, null);
  assert.equal(patch.goalsWorkflowStatus, "PENDING_APPROVAL");
});

test("resetGoalApprovalsAfterContentChange clears evaluator on evaluator edit", () => {
  const patch = resetGoalApprovalsAfterContentChange("EVALUATOR");
  assert.equal(patch.evaluatorGoalsApprovedAt, null);
  assert.equal(patch.companyAdminGoalsApprovedAt, null);
});

test("evaluator submit patch records evaluator approval without separate approve step", () => {
  const now = new Date();
  const userId = "user-evaluator";
  const patch = {
    goalsSubmittedForAgreementAt: now,
    goalsWorkflowStatus: "PENDING_APPROVAL",
    ...resetAssignmentGoalApprovals(),
    evaluatorGoalsApprovedAt: now,
    evaluatorGoalsApprovedByUserId: userId,
  };
  assert.ok(patch.evaluatorGoalsApprovedAt);
  assert.equal(patch.evaluatorGoalsApprovedByUserId, userId);
  assert.equal(patch.companyAdminGoalsApprovedAt, null);
  assert.equal(patch.evaluateeGoalsApprovedAt, null);
});

test("hasEvaluatorAndAdminGoalApproval gates evaluatee approval", () => {
  assert.equal(
    hasEvaluatorAndAdminGoalApproval({
      evaluatorGoalsApprovedAt: new Date(),
      companyAdminGoalsApprovedAt: new Date(),
    }),
    true,
  );
  assert.equal(
    hasEvaluatorAndAdminGoalApproval({
      evaluatorGoalsApprovedAt: new Date(),
      companyAdminGoalsApprovedAt: null,
    }),
    false,
  );
});