import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";
import { formatEvaluationCloseReasonNotice } from "./evaluation-close-reason-copy.js";
import {
  buildAssignmentCloseAttribution,
  loadParticipantLabels,
} from "./evaluation-assignment-close-attribution.service.js";
import { notifyParticipantsForAssignmentExpired } from "./evaluation-participant-notify.service.js";
import { completeEvaluationCycleIfResolved } from "./evaluation-cycle-completion.service.js";

const isFinalPhaseWorkComplete = async (tx, { companyId, assignmentId }) => {
  const finalForm = await tx.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId, status: "SUBMITTED" },
    select: { id: true },
  });
  return Boolean(finalForm);
};

export const processFinalPhaseExpirations = async (
  prisma,
  { companyId, userId = null, now = new Date() },
) => {
  const assignments = await prisma.evaluationAssignment.findMany({
    where: {
      companyId,
      status: "ACTIVE",
      currentPhase: "FINAL",
      cycle: { status: "ACTIVE", finalEndsAt: { lt: now } },
    },
    include: { cycle: { select: { id: true, name: true, finalEndsAt: true } } },
  });

  const closed = [];

  for (const assignment of assignments) {
    const complete = await isFinalPhaseWorkComplete(prisma, {
      companyId,
      assignmentId: assignment.id,
    });
    if (complete) {
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const still = await tx.evaluationAssignment.findFirst({
        where: {
          id: assignment.id,
          companyId,
          status: "ACTIVE",
          currentPhase: "FINAL",
        },
      });
      if (!still) {
        return;
      }

      const nowAt = new Date();
      await tx.evaluationAssignment.update({
        where: { id: assignment.id },
        data: {
          status: "CLOSED",
          closeReason: "PHASE_TASKS_INCOMPLETE",
          closeReasonDetail: "مهلت مرحله نهایی: فرم نهایی ارسال نشده بود",
          closedAt: nowAt,
        },
      });

      await tx.evaluationAssignmentPhase.updateMany({
        where: { assignmentId: assignment.id, companyId, phase: "FINAL" },
        data: { status: "CLOSED", closedAt: nowAt },
      });

      if (userId) {
        await writeAuditLog(tx, {
          companyId,
          userId,
          action: "EVALUATION_ASSIGNMENT_CLOSED_FINAL_INCOMPLETE",
          entityType: "EVALUATION_ASSIGNMENT",
          entityId: assignment.id,
          newValues: { closeReason: "PHASE_TASKS_INCOMPLETE" },
        });
      }

      const closeReason = "PHASE_TASKS_INCOMPLETE";
      const closeReasonDetail = "مهلت مرحله نهایی: فرم نهایی ارسال نشده بود";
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
        title: "بستن تخصیص به‌دلیل تکمیل‌نشدن مرحله نهایی",
        body: `تخصیص ارزیابی در دوره «${assignment.cycle?.name ?? ""}» بسته شد. ${reasonLine} ${attribution.responsiblePartyLine}`,
        notificationType: "EVALUATION_FINAL_INCOMPLETE",
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: assignment.id,
        dedupeKey: `eval:admin-final-incomplete:${assignment.id}`,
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

  return { processedCount: closed.length, assignmentIds: closed };
};