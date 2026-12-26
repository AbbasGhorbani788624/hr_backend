import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import { mapAssignment, mapCycle } from "./evaluation.serialization.js";
import {
  buildAssignmentPhaseTimeline,
  isPhasePastDeadlineButOpen,
  resolveAssignmentFailedPhase,
  resolveCurrentPhaseRemainingMs,
} from "./evaluation-participation-phase-display.js";

/**
 * Company-wide goal approvals for participation cartable (not /evaluation hub).
 * Matches reminder criteria: evaluator approved, admin pending, active INITIAL cycle.
 *
 * D7 (product): Stricter than approveGoalsAsCompanyAdmin alone — items appear only
 * after evaluatorGoalsApprovedAt. The API may still allow company-admin approval
 * in other edge cases; this queue is intentionally aligned with reminder emails.
 */
export const getParticipationAdminGoalApprovals = async (
  prisma,
  { companyId, userId, now = new Date() },
) => {
  await assertCompanyAdmin(prisma, userId, companyId);

  const rows = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      currentPhase: "INITIAL",
      goalsSubmittedForAgreementAt: { not: null },
      evaluatorGoalsApprovedAt: { not: null },
      companyAdminGoalsApprovedAt: null,
      goalsWorkflowStatus: "PENDING_APPROVAL",
      cycle: { status: "ACTIVE" },
    },
    include: {
      evaluatee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      evaluatorEmployee: {
        select: {
          id: true,
          employeeCode: true,
          person: { select: { firstName: true, lastName: true } },
        },
      },
      phases: { orderBy: { phase: "asc" } },
      cycle: true,
    },
    orderBy: [{ goalsSubmittedForAgreementAt: "asc" }],
  });

  return {
    generatedAt: now.toISOString(),
    items: rows.map((row) => {
      const mapped = mapAssignment(row);
      return {
        ...mapped,
        cycle: row.cycle ? mapCycle(row.cycle) : null,
        participationRole: null,
        phaseOverdue: isPhasePastDeadlineButOpen(row, now),
        currentPhaseRemainingMs: resolveCurrentPhaseRemainingMs(row, now),
        phaseTimeline: buildAssignmentPhaseTimeline(row, now),
        failedPhase: resolveAssignmentFailedPhase(row),
        selfAssessmentDisplayStatus: "NOT_STARTED",
      };
    }),
  };
};