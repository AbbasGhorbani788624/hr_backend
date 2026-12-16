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
      evaluateeGoalsApprovedAt: true,
      evaluatorGoalsApprovedAt: true,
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
    evaluateeGoalsApprovedAt: assignment.evaluateeGoalsApprovedAt,
    evaluatorGoalsApprovedAt: assignment.evaluatorGoalsApprovedAt,
    hasAiSuggestion: hasAi,
    goalCounts: Object.fromEntries(goalCounts.map((r) => [r.status, r._count])),
    assignmentStatus: assignment.status,
    currentPhase: assignment.currentPhase,
  };
};