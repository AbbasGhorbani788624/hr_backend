import { createError } from "../../errors/error.js";
import { assignmentHasAiGoalRevision } from "./evaluation-goal.helpers.js";

export const getAssignmentGoalAgreementStatus = async (
  prisma,
  { companyId, assignmentId },
) => {
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    select: {
      id: true,
      goalsSubmittedForAgreementAt: true,
      goalsWorkflowStatus: true,
      evaluateeGoalsApprovedAt: true,
      evaluateeGoalsApprovedByUserId: true,
      evaluateeGoalsApprovalNote: true,
      evaluatorGoalsApprovedAt: true,
      evaluatorGoalsApprovedByUserId: true,
      companyAdminGoalsApprovedAt: true,
      companyAdminGoalsApprovedByUserId: true,
      evaluateeGoalsRejectedAt: true,
      evaluateeGoalsRejectionReason: true,
      goalsLockedAt: true,
      goalsLockRevisionFingerprint: true,
      status: true,
      currentPhase: true,
    },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  const goalCounts = await prisma.evaluationGoal.groupBy({
    by: ["status"],
    where: { companyId, assignmentId },
    _count: true,
  });

  const hasAi = await assignmentHasAiGoalRevision(prisma, { companyId, assignmentId });

  return {
    assignmentId,
    goalsSubmittedForAgreementAt: assignment.goalsSubmittedForAgreementAt,
    goalsWorkflowStatus: assignment.goalsWorkflowStatus,
    evaluateeGoalsApprovedAt: assignment.evaluateeGoalsApprovedAt,
    evaluateeGoalsApprovedByUserId: assignment.evaluateeGoalsApprovedByUserId,
    evaluateeGoalsApprovalNote: assignment.evaluateeGoalsApprovalNote,
    evaluatorGoalsApprovedAt: assignment.evaluatorGoalsApprovedAt,
    evaluatorGoalsApprovedByUserId: assignment.evaluatorGoalsApprovedByUserId,
    companyAdminGoalsApprovedAt: assignment.companyAdminGoalsApprovedAt,
    companyAdminGoalsApprovedByUserId: assignment.companyAdminGoalsApprovedByUserId,
    evaluateeGoalsRejectedAt: assignment.evaluateeGoalsRejectedAt,
    evaluateeGoalsRejectionReason: assignment.evaluateeGoalsRejectionReason,
    goalsLockedAt: assignment.goalsLockedAt,
    goalsLockRevisionFingerprint: assignment.goalsLockRevisionFingerprint,
    hasAiSuggestion: hasAi,
    goalCounts: Object.fromEntries(goalCounts.map((r) => [r.status, r._count])),
    assignmentStatus: assignment.status,
    currentPhase: assignment.currentPhase,
  };
};