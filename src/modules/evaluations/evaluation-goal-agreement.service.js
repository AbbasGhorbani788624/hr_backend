import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { assignmentHasAiGoalRevision, goalInclude } from "./evaluation-goal.helpers.js";
import { assertCompanyAdmin } from "../../middleware/companyAdmin.js";
import {
  assertInitialPhaseOpenForWritableOperations,
  assertActorIsAssignmentEvaluator,
  assertActorIsAssignmentEvaluatee,
  assertCanEditAssignmentGoals,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import { getAssignmentGoalAgreementStatus } from "./evaluation-goal-status.service.js";
import { mapEvaluationGoal } from "./evaluation.serialization.js";
import { syncLockedEvaluationGoalsToEvaluateeProfile } from "./evaluation-goals-profile-sync.service.js";
import { safeEvaluationNotify } from "./evaluation-notification-dedupe.service.js";
import {
  hasEvaluatorAndAdminGoalApproval,
  resetAssignmentGoalApprovals,
} from "./evaluation-goal-agreement-reset.service.js";
import { lockPendingGoalsAndComputeFingerprint } from "./evaluation-goal-lock-fingerprint.service.js";
import { notifyCompanyAdmins } from "./evaluation-admin-notify.service.js";
import { evaluationNotificationDedupeKey } from "./evaluation-notification-keys.js";
import {
  notifyEvaluateeGoalsReadyForFinalApproval,
  notifyGoalsApprovalPending,
  notifyGoalsFullyLocked,
} from "./evaluation-participant-notify.service.js";

export const submitGoalsForAgreement = async (
  prisma,
  { companyId, assignmentId, userId, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);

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

  const { role: editorRole } = await assertCanEditAssignmentGoals(
    prisma,
    userId,
    companyId,
    assignment,
  );

  await prisma.$transaction(async (tx) => {
    await tx.evaluationGoal.updateMany({
      where: { companyId, assignmentId, status: "DRAFT" },
      data: { status: "PENDING_AGREEMENT" },
    });

    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        goalsSubmittedForAgreementAt: now,
        goalsWorkflowStatus: "PENDING_APPROVAL",
        ...resetAssignmentGoalApprovals(),
        ...(editorRole === "EVALUATOR"
          ? {
              evaluatorGoalsApprovedAt: now,
              evaluatorGoalsApprovedByUserId: userId,
            }
          : {}),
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

  });

  await safeEvaluationNotify("goals-pending-company-admin", async () =>
    notifyCompanyAdmins(prisma, {
      companyId,
      title: "اهداف عملکردی در انتظار تأیید مدیرعامل",
      body: `اهداف عملکردی یک تخصیص در دوره «${assignment.cycle?.name ?? "دوره مدیریت عملکرد"}» برای بررسی و تأیید شما ارسال شده است.`,
      notificationType: "EVALUATION_GOALS_ADMIN_APPROVAL_PENDING",
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignmentId,
      dedupeKey: `eval:goals-admin-pending:${assignmentId}:${now.toISOString()}`,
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
  const { fingerprint } = await lockPendingGoalsAndComputeFingerprint(tx, {
    companyId,
    assignmentId,
  });

  await tx.evaluationAssignment.update({
    where: { id: assignmentId },
    data: {
      goalsWorkflowStatus: "LOCKED",
      goalsLockedAt: now,
      goalsLockRevisionFingerprint: fingerprint,
    },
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
      goalsLockRevisionFingerprint: fingerprint,
    },
  });
};

const tryFinalizeAgreement = async (tx, { companyId, assignmentId, userId }) => {
  const assignment = await tx.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (
    assignment.evaluatorGoalsApprovedAt &&
    assignment.companyAdminGoalsApprovedAt &&
    assignment.evaluateeGoalsApprovedAt
  ) {
    await lockGoalsOnly(tx, { companyId, assignmentId, userId });
    return true;
  }
  return false;
};

const submitBatchIso = (assignment) =>
  assignment?.goalsSubmittedForAgreementAt?.toISOString?.() ?? "unknown";

const notifyTriPartyProgressAfterApproval = async (
  prisma,
  { companyId, assignmentId, assignment, approverRole, locked },
) => {
  if (locked) {
    await safeEvaluationNotify("goals-fully-locked", async () =>
      notifyGoalsFullyLocked(prisma, {
        companyId,
        assignmentId,
        actorUserId: null,
      }),
    );
    return;
  }

  const fresh = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
    include: { cycle: { select: { name: true } } },
  });
  if (!fresh) {
    return;
  }
  const batch = submitBatchIso(fresh);
  const cycleName = fresh.cycle?.name ?? assignment.cycle?.name ?? null;

  if (approverRole === "EVALUATOR" && !fresh.companyAdminGoalsApprovedAt) {
    await safeEvaluationNotify("goals-admin-after-evaluator", async () =>
      notifyCompanyAdmins(prisma, {
        companyId,
        title: "اهداف در انتظار تأیید مدیر شرکت",
        body: `ارزیاب اهداف را تأیید کرد؛ تأیید شما در دوره «${cycleName ?? "دوره مدیریت عملکرد"}» باقی مانده است.`,
        notificationType: "EVALUATION_GOALS_ADMIN_APPROVAL_PENDING",
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: assignmentId,
        dedupeKey: evaluationNotificationDedupeKey.goalsAdminPendingAfterEvaluator(
          assignmentId,
          batch,
        ),
      }),
    );
  }

  if (approverRole === "COMPANY_ADMIN" && !fresh.evaluatorGoalsApprovedAt) {
    await safeEvaluationNotify("goals-evaluator-after-admin", async () =>
      notifyGoalsApprovalPending(prisma, {
        companyId,
        assignmentId,
        recipientRole: "EVALUATOR",
        senderRole: "EVALUATOR",
        senderEmployeeId: fresh.evaluatorEmployeeId,
        submitBatch: batch,
      }),
    );
  }

  if (
    hasEvaluatorAndAdminGoalApproval(fresh) &&
    !fresh.evaluateeGoalsApprovedAt
  ) {
    await safeEvaluationNotify("goals-ready-for-evaluatee", async () =>
      notifyEvaluateeGoalsReadyForFinalApproval(prisma, {
        companyId,
        assignmentId,
        evaluateeEmployeeId: fresh.evaluateeEmployeeId,
        cycleName,
        submitBatch: batch,
      }),
    );
  }
};

export const approveGoalsAsEvaluatee = async (
  prisma,
  { companyId, assignmentId, userId, approvalNote, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  await assertActorIsAssignmentEvaluatee(prisma, userId, companyId, assignment);
  if (!assignment.goalsSubmittedForAgreementAt) {
    throw createError("اهداف برای توافق ارسال نشده‌اند", 409, "GOALS_NOT_SUBMITTED");
  }
  if (assignment.evaluateeGoalsApprovedAt) {
    throw createError("قبلاً تأیید شده‌اید", 409, "ALREADY_APPROVED");
  }
  if (
    !assignment.evaluatorGoalsApprovedAt ||
    !assignment.companyAdminGoalsApprovedAt
  ) {
    throw createError(
      "پس از تأیید ارزیاب و مدیر شرکت می‌توانید اهداف را تأیید کنید",
      409,
      "EVALUATOR_AND_ADMIN_APPROVAL_REQUIRED",
    );
  }

  const pending = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
  });
  if (pending === 0) {
    throw createError("هدفی در انتظار توافق نیست", 409, "GOALS_NOT_PENDING");
  }

  let locked = false;

  await prisma.$transaction(async (tx) => {
    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        evaluateeGoalsApprovedAt: now,
        evaluateeGoalsApprovedByUserId: userId,
        evaluateeGoalsApprovalNote:
          typeof approvalNote === "string" && approvalNote.trim()
            ? approvalNote.trim()
            : null,
        evaluateeGoalsRejectedAt: null,
        evaluateeGoalsRejectionReason: null,
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_APPROVED_BY_EVALUATEE",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: {
        approvedAt: now.toISOString(),
        ...(typeof approvalNote === "string" && approvalNote.trim()
          ? { approvalNote: approvalNote.trim() }
          : {}),
      },
    });

    locked = await tryFinalizeAgreement(tx, { companyId, assignmentId, userId });
  });

  if (locked) {
    await notifyTriPartyProgressAfterApproval(prisma, {
      companyId,
      assignmentId,
      assignment,
      approverRole: "EVALUATEE",
      locked: true,
    });
  }

  const status = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  return { ...status, locked };
};

export const approveGoalsAsEvaluator = async (
  prisma,
  { companyId, assignmentId, userId, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);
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

  let locked = false;

  await prisma.$transaction(async (tx) => {
    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        evaluatorGoalsApprovedAt: now,
        evaluatorGoalsApprovedByUserId: userId,
      },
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

  await notifyTriPartyProgressAfterApproval(prisma, {
    companyId,
    assignmentId,
    assignment,
    approverRole: "EVALUATOR",
    locked,
  });

  const status = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  return { ...status, locked };
};

export const approveGoalsAsCompanyAdmin = async (
  prisma,
  { companyId, assignmentId, userId, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  await assertCompanyAdmin(prisma, userId, companyId);
  if (!assignment.goalsSubmittedForAgreementAt) {
    throw createError("اهداف برای توافق ارسال نشده‌اند", 409, "GOALS_NOT_SUBMITTED");
  }
  if (assignment.companyAdminGoalsApprovedAt) {
    throw createError("قبلاً تأیید شده‌اید", 409, "ALREADY_APPROVED");
  }

  const pending = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
  });
  if (pending === 0) {
    throw createError("هدفی در انتظار توافق نیست", 409, "GOALS_NOT_PENDING");
  }

  let locked = false;

  await prisma.$transaction(async (tx) => {
    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        companyAdminGoalsApprovedAt: now,
        companyAdminGoalsApprovedByUserId: userId,
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_APPROVED_BY_COMPANY_ADMIN",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { approvedAt: now.toISOString() },
    });

    locked = await tryFinalizeAgreement(tx, { companyId, assignmentId, userId });
  });

  await notifyTriPartyProgressAfterApproval(prisma, {
    companyId,
    assignmentId,
    assignment,
    approverRole: "COMPANY_ADMIN",
    locked,
  });

  const status = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  return { ...status, locked };
};

export const rennotifyGoalApprovalsAfterContentChange = async (
  prisma,
  {
    companyId,
    assignmentId,
    assignment,
    submitBatch,
    editorRole = "EVALUATOR",
  },
) => {
  const batch = submitBatch ?? new Date().toISOString();
  const cycleName = assignment.cycle?.name ?? "دوره مدیریت عملکرد";

  if (editorRole === "COMPANY_ADMIN") {
    await safeEvaluationNotify("goals-pending-admin-after-edit", async () =>
      notifyCompanyAdmins(prisma, {
        companyId,
        title: "به‌روزرسانی اهداف — تأیید شما",
        body: `اهداف ویرایش شد؛ پس از تأیید شما فقط ارزیابی‌شونده برای تأیید نهایی باقی می‌ماند. دوره: «${cycleName}».`,
        notificationType: "EVALUATION_GOALS_ADMIN_APPROVAL_PENDING",
        referenceType: "EVALUATION_ASSIGNMENT",
        referenceId: assignmentId,
        dedupeKey: `eval:goals-admin-pending:${assignmentId}:${batch}`,
      }),
    );
    return;
  }

  await safeEvaluationNotify("goals-pending-evaluator-after-edit", async () =>
    notifyGoalsApprovalPending(prisma, {
      companyId,
      assignmentId,
      recipientRole: "EVALUATOR",
      senderRole: "EVALUATOR",
      senderEmployeeId: assignment.evaluatorEmployeeId,
      submitBatch: batch,
    }),
  );
  await safeEvaluationNotify("goals-pending-admin-after-edit", async () =>
    notifyCompanyAdmins(prisma, {
      companyId,
      title: "به‌روزرسانی اهداف — تأیید مجدد لازم است",
      body: `پس از ویرایش اهداف توسط ارزیاب، تأیید شما در دوره «${cycleName}» دوباره لازم است.`,
      notificationType: "EVALUATION_GOALS_ADMIN_APPROVAL_PENDING",
      referenceType: "EVALUATION_ASSIGNMENT",
      referenceId: assignmentId,
      dedupeKey: `eval:goals-admin-pending:${assignmentId}:${batch}`,
    }),
  );
};