import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";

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

const isInitialPhaseComplete = async (tx, { companyId, assignmentId, assignment }) => {
  const locked = await isGoalsFullyLocked(tx, { companyId, assignmentId });
  if (!hasBilateralApproval(assignment) || !locked) {
    return false;
  }
  const self = await tx.evaluationSelfAssessment.findFirst({
    where: { companyId, assignmentId, status: "SUBMITTED" },
    select: { id: true },
  });
  return Boolean(self);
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

  for (const assignment of assignments) {
    const complete = await isInitialPhaseComplete(prisma, {
      companyId,
      assignmentId: assignment.id,
      assignment,
    });
    if (complete) {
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
            "مهلت مرحله اولیه (توافق اهداف و/یا ارسال خودارزیابی) تکمیل نشد",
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

      await notifyCompanyAdmins(tx, {
        companyId,
        title: "بستن تخصیص به‌دلیل انقضای مرحله اولیه",
        body: `تخصیص ارزیابی در دوره «${assignment.cycle?.name ?? ""}» مراحل اولیه (اهداف/خودارزیابی) تکمیل نشد.`,
        notificationType: "EVALUATION_INITIAL_EXPIRED",
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: assignment.id,
      });
    });

    closed.push(assignment.id);
  }

  return { processedCount: closed.length, assignmentIds: closed };
};