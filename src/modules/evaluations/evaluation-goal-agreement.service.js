import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { assignmentHasAiGoalRevision, goalInclude } from "./evaluation-goal.helpers.js";
import {
  assertAssignmentActiveInitialPhase,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import { getAssignmentGoalAgreementStatus } from "./evaluation-goal-status.service.js";
import { mapEvaluationGoal } from "./evaluation.serialization.js";
import { syncLockedEvaluationGoalsToEvaluateeProfile } from "./evaluation-goals-profile-sync.service.js";
import { safeEvaluationNotify } from "./evaluation-notification-dedupe.service.js";
import {
  notifyEvaluateeForGoalsSubmittedForAgreement,
  notifyGoalsApprovalPending,
  notifyGoalsApprovedByParty,
  notifyGoalsFullyLocked,
} from "./evaluation-participant-notify.service.js";

export const submitGoalsForAgreement = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentActiveInitialPhase(assignment);

  const hasAi = await assignmentHasAiGoalRevision(prisma, { companyId, assignmentId });
  if (!hasAi) {
    throw createError(
      "قبل از ارسال برای توافق باید پیشنهاد AI ثبت شود",
      422,
      "AI_SUGGESTION_REQUIRED",
    );
  }

  const draftGoals = await prisma.evaluationGoal.findMany({
    where: { companyId, assignmentId, status: "DRAFT" },
  });
  if (draftGoals.length === 0) {
    throw createError("حداقل یک هدف پیش‌نویس لازم است", 422, "GOALS_REQUIRED");
  }

  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await tx.evaluationGoal.updateMany({
      where: { companyId, assignmentId, status: "DRAFT" },
      data: { status: "PENDING_AGREEMENT" },
    });

    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        goalsSubmittedForAgreementAt: now,
        evaluateeGoalsApprovedAt: null,
        evaluatorGoalsApprovedAt: null,
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_SUBMITTED_FOR_AGREEMENT",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { submittedAt: now.toISOString() },
    });

    await safeEvaluationNotify("goals-submitted-evaluatee", async () =>
      notifyEvaluateeForGoalsSubmittedForAgreement(tx, {
        companyId,
        assignmentId,
        cycleName: assignment.cycle?.name ?? null,
        evaluateeEmployeeId: assignment.evaluateeEmployeeId,
        evaluatorEmployeeId: assignment.evaluatorEmployeeId,
      }),
    );
  });

  await safeEvaluationNotify("goals-pending-evaluator", async () =>
    notifyGoalsApprovalPending(prisma, {
      companyId,
      assignmentId,
      recipientRole: "EVALUATOR",
      senderRole: "EVALUATOR",
      senderEmployeeId: assignment.evaluatorEmployeeId,
      submitBatch: now.toISOString(),
    }),
  );

  const goals = await prisma.evaluationGoal.findMany({
    where: { companyId, assignmentId },
    include: goalInclude,
    orderBy: { sortOrder: "asc" },
  });

  return {
    submittedAt: now,
    goals: goals.map(mapEvaluationGoal),
  };
};

const lockGoalsOnly = async (tx, { companyId, assignmentId, userId }) => {
  const now = new Date();

  await tx.evaluationGoal.updateMany({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
    data: { status: "LOCKED" },
  });

  await syncLockedEvaluationGoalsToEvaluateeProfile(tx, {
    companyId,
    assignmentId,
    userId,
  });

  await writeAuditLog(tx, {
    companyId,
    userId,
    action: "EVALUATION_GOALS_LOCKED",
    entityType: "EVALUATION_ASSIGNMENT",
    entityId: assignmentId,
    newValues: {
      lockedAt: now.toISOString(),
      note: "انتقال به DURING پس از ارسال خودارزیابی (فاز ۴)",
    },
  });
};

const tryFinalizeAgreement = async (tx, { companyId, assignmentId, userId }) => {
  const assignment = await tx.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (
    assignment.evaluateeGoalsApprovedAt &&
    assignment.evaluatorGoalsApprovedAt
  ) {
    await lockGoalsOnly(tx, { companyId, assignmentId, userId });
    return true;
  }
  return false;
};

export const approveGoalsAsEvaluatee = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  if (!assignment.goalsSubmittedForAgreementAt) {
    throw createError("اهداف برای توافق ارسال نشده‌اند", 409, "GOALS_NOT_SUBMITTED");
  }
  if (assignment.evaluateeGoalsApprovedAt) {
    throw createError("قبلاً تأیید شده‌اید", 409, "ALREADY_APPROVED");
  }

  const pending = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
  });
  if (pending === 0) {
    throw createError("هدفی در انتظار توافق نیست", 409, "GOALS_NOT_PENDING");
  }

  const now = new Date();
  let locked = false;

  await prisma.$transaction(async (tx) => {
    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: { evaluateeGoalsApprovedAt: now },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_APPROVED_BY_EVALUATEE",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { approvedAt: now.toISOString() },
    });

    locked = await tryFinalizeAgreement(tx, { companyId, assignmentId, userId });
  });

  await safeEvaluationNotify("goals-approved-by-evaluatee", async () => {
    if (locked) {
      await notifyGoalsFullyLocked(prisma, {
        companyId,
        assignmentId,
        actorUserId: userId,
      });
      return;
    }
    await notifyGoalsApprovedByParty(prisma, {
      companyId,
      assignmentId,
      approverRole: "EVALUATEE",
      approverEmployeeId: assignment.evaluateeEmployeeId,
      locked: false,
    });
  });

  const status = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  return { ...status, locked };
};

export const approveGoalsAsEvaluator = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  if (!assignment.goalsSubmittedForAgreementAt) {
    throw createError("اهداف برای توافق ارسال نشده‌اند", 409, "GOALS_NOT_SUBMITTED");
  }
  if (assignment.evaluatorGoalsApprovedAt) {
    throw createError("قبلاً تأیید شده‌اید", 409, "ALREADY_APPROVED");
  }

  const pending = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
  });
  if (pending === 0) {
    throw createError("هدفی در انتظار توافق نیست", 409, "GOALS_NOT_PENDING");
  }

  const now = new Date();
  let locked = false;

  await prisma.$transaction(async (tx) => {
    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: { evaluatorGoalsApprovedAt: now },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_APPROVED_BY_EVALUATOR",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { approvedAt: now.toISOString() },
    });

    locked = await tryFinalizeAgreement(tx, { companyId, assignmentId, userId });
  });

  await safeEvaluationNotify("goals-approved-by-evaluator", async () => {
    if (locked) {
      await notifyGoalsFullyLocked(prisma, {
        companyId,
        assignmentId,
        actorUserId: userId,
      });
      return;
    }
    await notifyGoalsApprovedByParty(prisma, {
      companyId,
      assignmentId,
      approverRole: "EVALUATOR",
      approverEmployeeId: assignment.evaluatorEmployeeId,
      locked: false,
    });
  });

  const status = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  return { ...status, locked };
};