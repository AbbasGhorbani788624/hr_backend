/**
 * Clears tri-party goal approvals on an assignment after content changes or resubmit.
 */
export const resetAssignmentGoalApprovals = (extra = {}) => ({
  evaluatorGoalsApprovedAt: null,
  evaluatorGoalsApprovedByUserId: null,
  companyAdminGoalsApprovedAt: null,
  companyAdminGoalsApprovedByUserId: null,
  evaluateeGoalsApprovedAt: null,
  evaluateeGoalsApprovedByUserId: null,
  evaluateeGoalsApprovalNote: null,
  evaluateeGoalsRejectedAt: null,
  evaluateeGoalsRejectionReason: null,
  goalsLockedAt: null,
  goalsLockRevisionFingerprint: null,
  ...extra,
});

export const hasTriPartyGoalApproval = (assignment) =>
  Boolean(
    assignment?.evaluatorGoalsApprovedAt &&
      assignment?.companyAdminGoalsApprovedAt &&
      assignment?.evaluateeGoalsApprovedAt,
  );

export const hasEvaluatorAndAdminGoalApproval = (assignment) =>
  Boolean(
    assignment?.evaluatorGoalsApprovedAt && assignment?.companyAdminGoalsApprovedAt,
  );

/**
 * After goal content changes while in PENDING_AGREEMENT:
 * - COMPANY_ADMIN edit: keep evaluator approval; only evaluatee must (re-)approve.
 * - EVALUATOR edit: clear all party approvals (evaluator must confirm again).
 */
export const resetGoalApprovalsAfterContentChange = (editorRole) => {
  const clearEvaluateeAndLock = {
    evaluateeGoalsApprovedAt: null,
    evaluateeGoalsApprovedByUserId: null,
    evaluateeGoalsApprovalNote: null,
    evaluateeGoalsRejectedAt: null,
    evaluateeGoalsRejectionReason: null,
    goalsLockedAt: null,
    goalsLockRevisionFingerprint: null,
  };

  if (editorRole === "COMPANY_ADMIN") {
    return {
      ...clearEvaluateeAndLock,
      goalsWorkflowStatus: "PENDING_APPROVAL",
    };
  }

  return resetAssignmentGoalApprovals({
    goalsWorkflowStatus: "PENDING_APPROVAL",
  });
};