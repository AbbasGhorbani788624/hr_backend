import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";
import { formatEvaluationCloseReasonNotice } from "./evaluation-close-reason-copy.js";
import {
  loadParticipantLabels,
  buildAssignmentCloseAttribution,
} from "./evaluation-assignment-close-attribution.service.js";
import { notifyParticipantsForAssignmentExpired } from "./evaluation-participant-notify.service.js";
import { completeEvaluationCycleIfResolved } from "./evaluation-cycle-completion.service.js";
import { advanceAssignmentToDuringPhase } from "./evaluation-phase-transition.service.js";

const isGoalsFullyLocked = async (tx, { companyId, assignmentId }) => {
  const unlocked = await tx.evaluationGoal.count({
    where: {
      companyId,
      assignmentId,
      status: { not: "LOCKED" },
    },
  });
  if (unlocked > 0) {
    return false;
  }
  const locked = await tx.evaluationGoal.count({
    where: { companyId, assignmentId, status: "LOCKED" },
  });
  return locked > 0;
};

const hasBilateralApproval = (assignment) =>
  Boolean(assignment.evaluateeGoalsApprovedAt && assignment.evaluatorGoalsApprovedAt);

/**
 * INITIAL phase goals gate only — self-assessment and AI chat are not required.
 */
export const isInitialGoalsAgreementMet = async (
  tx,
  { companyId, assignmentId, assignment },
) => {
  if (!hasBilateralApproval(assignment)) {
    return false;
  }
  return isGoalsFullyLocked(tx, { companyId, assignmentId });
};

export const processInitialPhaseExpirations = async (
  prisma,
  { companyId, userId = null, now = new Date() },
) => {
  const assignments = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      currentPhase: "INITIAL",
      cycle: { status: "ACTIVE", initialEndsAt: { lt: now } },
    },
    include: { cycle: { select: { id: true, name: true, initialEndsAt: true } } },
  });

  const closed = [];
  const advanced = [];

  for (const assignment of assignments) {
    const goalsMet = await isInitialGoalsAgreementMet(prisma, {
      companyId,
      assignmentId: assignment.id,
      assignment,
    });

    if (goalsMet) {
      let didAdvance = false;
      await prisma.$transaction(async (tx) => {
        const still = await tx.evaluationAssignment.findFirst({
          where: {
            id: assignment.id,
            companyId,
            status: "ACTIVE",
            currentPhase: "INITIAL",
          },
        });
        if (!still) {
          return;
        }

        await advanceAssignmentToDuringPhase(tx, {
          companyId,
          assignmentId: assignment.id,
          userId,
          auditAction: "EVALUATION_INITIAL_PHASE_EXPIRED_ADVANCED_TO_DURING",
        });
        didAdvance = true;
      });
      if (didAdvance) {
        advanced.push(assignment.id);
      }
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const still = await tx.evaluationAssignment.findFirst({
        where: { id: assignment.id, companyId, status: "ACTIVE", currentPhase: "INITIAL" },
      });
      if (!still) {
        return;
      }

      const nowAt = new Date();
      await tx.evaluationAssignment.update({
        where: { id: assignment.id },
        data: {
          status: "CLOSED",
          closeReason: "INITIAL_GOAL_AGREEMENT_EXPIRED",
          closeReasonDetail:
            "به‌دلیل پایان مهلت مرحله آغاز دوره، توافق و قفل اهداف عملکردی تکمیل نشد",
          closedAt: nowAt,
        },
      });

      await tx.evaluationAssignmentPhase.updateMany({
        where: { assignmentId: assignment.id, companyId, phase: "INITIAL" },
        data: { status: "CLOSED", closedAt: nowAt },
      });

      if (userId) {
        await writeAuditLog(tx, {
          companyId,
          userId,
          action: "EVALUATION_ASSIGNMENT_CLOSED_INITIAL_EXPIRED",
          entityType: "EVALUATION_ASSIGNMENT",
          entityId: assignment.id,
          newValues: { closeReason: "INITIAL_GOAL_AGREEMENT_EXPIRED" },
        });
      }

      const closeReason = "INITIAL_GOAL_AGREEMENT_EXPIRED";
      const closeReasonDetail =
        "به‌دلیل پایان مهلت مرحله آغاز دوره، توافق و قفل اهداف عملکردی تکمیل نشد";
      const reasonLine = formatEvaluationCloseReasonNotice(
        closeReason,
        closeReasonDetail,
      );

      const labels = await loadParticipantLabels(tx, companyId, assignment);
      const attribution = buildAssignmentCloseAttribution({
        assignment,
        closeReason,
        evaluateeLabel: labels.evaluateeLabel,
        evaluatorLabel: labels.evaluatorLabel,
      });
      await notifyCompanyAdmins(tx, {
        companyId,
        title: "بستن تخصیص به‌دلیل انقضای مرحله اولیه",
        body: `تخصیص ارزیابی در دوره «${assignment.cycle?.name ?? ""}» بسته شد. ${reasonLine} ${attribution.responsiblePartyLine}`,
        notificationType: "EVALUATION_INITIAL_EXPIRED",
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: assignment.id,
        dedupeKey: `eval:admin-initial-expired:${assignment.id}`,
      });

      await notifyParticipantsForAssignmentExpired(tx, {
        companyId,
        assignment,
        cycleName: assignment.cycle?.name ?? null,
        closeReason,
        closeReasonDetail,
      });
    });

    await completeEvaluationCycleIfResolved(prisma, {
      companyId,
      cycleId: assignment.cycleId,
    });
    closed.push(assignment.id);
  }

  return {
    processedCount: closed.length,
    assignmentIds: closed,
    advancedCount: advanced.length,
    advancedAssignmentIds: advanced,
  };
};