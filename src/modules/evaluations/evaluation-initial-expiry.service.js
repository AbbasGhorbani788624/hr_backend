import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { hasTriPartyGoalApproval } from "./evaluation-goal-agreement-reset.service.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";
import { formatEvaluationCloseReasonNotice } from "./evaluation-close-reason-copy.js";
import {
  loadParticipantLabels,
  buildAssignmentCloseAttribution,
} from "./evaluation-assignment-close-attribution.service.js";
import { notifyParticipantsForAssignmentExpired } from "./evaluation-participant-notify.service.js";
import { syncAdminGoalsApprovalAggregatedNotifications } from "./evaluation-admin-goals-aggregated-notify.service.js";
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

/**
 * INITIAL phase exit gate: tri-party goal agreement, all goals locked, and
 * evaluatee self-assessment submitted (analysis may still be running).
 */
export const isInitialGoalsAgreementMet = async (
  tx,
  { companyId, assignmentId, assignment },
) => {
  if (!hasTriPartyGoalApproval(assignment)) {
    return false;
  }
  const goalsLocked = await isGoalsFullyLocked(tx, { companyId, assignmentId });
  if (!goalsLocked) {
    return false;
  }
  const selfAssessment = await tx.evaluationSelfAssessment.findFirst({
    where: { companyId, assignmentId },
    select: { status: true },
  });
  if (
    !selfAssessment ||
    (selfAssessment.status !== "SUBMITTED" &&
      selfAssessment.status !== "ANALYZED")
  ) {
    return false;
  }
  return true;
};

const isSelfAssessmentSubmitted = (row) =>
  row?.status === "SUBMITTED" || row?.status === "ANALYZED";

export const resolveInitialPhaseExpiryCloseDetail = async (
  prisma,
  { companyId, assignmentId, assignment },
) => {
  if (!hasTriPartyGoalApproval(assignment)) {
    const submitted = Boolean(assignment?.goalsSubmittedForAgreementAt);
    const evaluatorOk = Boolean(assignment?.evaluatorGoalsApprovedAt);
    const adminOk = Boolean(assignment?.companyAdminGoalsApprovedAt);
    const evaluateeOk = Boolean(assignment?.evaluateeGoalsApprovedAt);
    if (submitted && evaluatorOk && !adminOk) {
      return "به‌دلیل پایان مهلت مرحله آغاز، مدیر شرکت اهداف عملکردی را تأیید نکرد و این ارزیابی بسته شد";
    }
    if (submitted && evaluatorOk && adminOk && !evaluateeOk) {
      return "به‌دلیل پایان مهلت مرحله آغاز، ارزیابی‌شونده اهداف عملکردی را تأیید نکرد";
    }
    if (submitted && !evaluatorOk) {
      return "به‌دلیل پایان مهلت مرحله آغاز، ارزیاب اهداف عملکردی را برای توافق ارسال یا تأیید نکرد";
    }
    return "به‌دلیل پایان مهلت مرحله آغاز دوره، توافق سه‌طرفهٔ اهداف عملکردی تکمیل نشد";
  }
  if (!(await isGoalsFullyLocked(prisma, { companyId, assignmentId }))) {
    return "به‌دلیل پایان مهلت مرحله آغاز دوره، اهداف عملکردی قفل نشدند";
  }
  const selfAssessment = await prisma.evaluationSelfAssessment.findFirst({
    where: { companyId, assignmentId },
    select: { status: true },
  });
  if (!isSelfAssessmentSubmitted(selfAssessment)) {
    return "به‌دلیل پایان مهلت مرحله آغاز دوره، خودارزیابی ارزیابی‌شونده در چت انجام یا ارسال نشد (الزامی است)";
  }
  return "به‌دلیل پایان مهلت مرحله آغاز دوره، شرایط خروج از مرحله اولیه تکمیل نشد";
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

      const closeReasonDetail = await resolveInitialPhaseExpiryCloseDetail(tx, {
        companyId,
        assignmentId: assignment.id,
        assignment,
      });
      const selfAssessmentRow = await tx.evaluationSelfAssessment.findFirst({
        where: { companyId, assignmentId: assignment.id },
        select: { status: true },
      });
      const selfAssessmentSubmitted = isSelfAssessmentSubmitted(
        selfAssessmentRow,
      );

      const nowAt = new Date();
      await tx.evaluationAssignment.update({
        where: { id: assignment.id },
        data: {
          status: "CLOSED",
          closeReason: "INITIAL_GOAL_AGREEMENT_EXPIRED",
          closeReasonDetail,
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
        selfAssessmentSubmitted,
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

  await syncAdminGoalsApprovalAggregatedNotifications(prisma, { companyId });

  return {
    processedCount: closed.length,
    assignmentIds: closed,
    advancedCount: advanced.length,
    advancedAssignmentIds: advanced,
  };
};