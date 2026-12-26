import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { suggestEvaluationGoalsWithAi } from "./evaluation-goal-ai.service.js";
import {
  approveGoalsAsCompanyAdmin,
  approveGoalsAsEvaluatee,
  approveGoalsAsEvaluator,
  rennotifyGoalApprovalsAfterContentChange,
  submitGoalsForAgreement,
} from "./evaluation-goal-agreement.service.js";
import {
  resetAssignmentGoalApprovals,
  resetGoalApprovalsAfterContentChange,
} from "./evaluation-goal-agreement-reset.service.js";
import { GOAL_REJECT_API_POLICY } from "./goal-agreement-reject.policy.js";
import {
  assignmentHasAiGoalRevision,
  goalInclude,
} from "./evaluation-goal.helpers.js";
import {
  goalContentSnapshot,
  normalizeRatingScale,
} from "./evaluation-goal-scale.validation.js";
import { getAssignmentGoalAgreementStatus } from "./evaluation-goal-status.service.js";
import {
  assertInitialPhaseOpenForWritableOperations,
  assertActorIsAssignmentEvaluator,
  assertCanEditAssignmentGoals,
  assertInternalEmployeeEvaluator,
  loadAssignmentForParticipation,
  resolveGoalApprovalActorRole,
} from "./evaluation-participation.authorization.js";
import { mapEvaluationGoal } from "./evaluation.serialization.js";

const assertNoLockedGoalsBeingEdited = (goals) => {
  if (goals.some((g) => g.status === "LOCKED")) {
    throw createError("اهداف قفل‌شده قابل ویرایش نیستند", 409, "GOALS_LOCKED");
  }
};

const createGoalWithRevision = async (
  tx,
  {
    companyId,
    assignmentId,
    sortOrder,
    content,
    source,
    userId,
    aiRunId = null,
  },
) => {
  const goal = await tx.evaluationGoal.create({
    data: {
      companyId,
      assignmentId,
      sortOrder,
      title: content.title,
      successCriteria: content.successCriteria,
      ratingScale: content.ratingScale,
      status: "DRAFT",
    },
  });

  await tx.evaluationGoalRevision.create({
    data: {
      companyId,
      goalId: goal.id,
      revisionNo: 1,
      source,
      aiRunId,
      snapshot: goalContentSnapshot(content),
      createdById: userId,
    },
  });

  return goal;
};

const appendGoalContentRevision = async (
  tx,
  { companyId, goalId, content, userId, source },
) => {
  const last = await tx.evaluationGoalRevision.findFirst({
    where: { companyId, goalId },
    orderBy: { revisionNo: "desc" },
    select: { revisionNo: true },
  });
  const revisionNo = (last?.revisionNo ?? 0) + 1;

  await tx.evaluationGoalRevision.create({
    data: {
      companyId,
      goalId,
      revisionNo,
      source,
      snapshot: goalContentSnapshot(content),
      createdById: userId,
    },
  });
};

export const listAssignmentGoals = async (prisma, { companyId, assignmentId }) => {
  const rows = await prisma.evaluationGoal.findMany({
    where: { companyId, assignmentId },
    include: goalInclude,
    orderBy: { sortOrder: "asc" },
  });
  return rows.map(mapEvaluationGoal);
};

export const suggestGoalsForAssignment = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    userPrompt,
    goalCount,
    env = process.env,
    fetchImpl = globalThis.fetch,
    now = new Date(),
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  assertInternalEmployeeEvaluator(assignment);
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);

  const locked = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "LOCKED" },
  });
  if (locked > 0) {
    throw createError("اهداف قفل شده‌اند", 409, "GOALS_LOCKED");
  }

  const pending = await prisma.evaluationGoal.count({
    where: { companyId, assignmentId, status: "PENDING_AGREEMENT" },
  });
  if (pending > 0) {
    throw createError(
      "در انتظار توافق؛ پیشنهاد AI مجاز نیست",
      409,
      "GOALS_PENDING_AGREEMENT",
    );
  }

  const aiResult = await suggestEvaluationGoalsWithAi(prisma, {
    companyId,
    assignment,
    userId,
    userPrompt,
    goalCount,
    env,
    fetchImpl,
  });

  const created = await prisma.$transaction(async (tx) => {
    await tx.evaluationGoal.deleteMany({
      where: { companyId, assignmentId, status: "DRAFT" },
    });

    const rows = [];
    for (let i = 0; i < aiResult.goals.length; i += 1) {
      const content = aiResult.goals[i];
      const goal = await createGoalWithRevision(tx, {
        companyId,
        assignmentId,
        sortOrder: i,
        content,
        source: "AI_SUGGESTION",
        userId,
        aiRunId: aiResult.aiRunId,
      });
      rows.push(goal);
    }

    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        goalsSubmittedForAgreementAt: null,
        goalsWorkflowStatus: "DRAFT",
        ...resetAssignmentGoalApprovals(),
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_AI_SUGGESTED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { aiRunId: aiResult.aiRunId, goalCount: rows.length },
    });

    return rows;
  });

  const withInclude = await prisma.evaluationGoal.findMany({
    where: { id: { in: created.map((g) => g.id) } },
    include: goalInclude,
    orderBy: { sortOrder: "asc" },
  });

  return {
    aiRunId: aiResult.aiRunId,
    goals: withInclude.map(mapEvaluationGoal),
  };
};

export const replaceDraftGoalsForAssignment = async (
  prisma,
  { companyId, assignmentId, userId, goalsInput, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertInitialPhaseOpenForWritableOperations(assignment, now);
  const { role: editorRole } = await assertCanEditAssignmentGoals(
    prisma,
    userId,
    companyId,
    assignment,
  );
  const revisionSource =
    editorRole === "COMPANY_ADMIN" ? "COMPANY_ADMIN_EDIT" : "EVALUATOR_EDIT";

  if (
    editorRole === "COMPANY_ADMIN" &&
    assignment.companyAdminGoalsApprovedAt
  ) {
    throw createError(
      "پس از تأیید شما، ویرایش اهداف عملکردی مجاز نیست",
      409,
      "GOALS_ADMIN_ALREADY_APPROVED",
    );
  }

  const hasAi = await assignmentHasAiGoalRevision(prisma, { companyId, assignmentId });
  if (!hasAi) {
    throw createError(
      "قبل از ویرایش باید حداقل یک پیشنهاد AI ثبت شود",
      422,
      "AI_SUGGESTION_REQUIRED",
    );
  }

  if (!Array.isArray(goalsInput) || goalsInput.length === 0) {
    throw createError("حداقل یک هدف لازم است", 422, "GOALS_REQUIRED");
  }

  const existing = await prisma.evaluationGoal.findMany({
    where: { companyId, assignmentId },
  });
  assertNoLockedGoalsBeingEdited(existing);
  const editableStatuses = new Set(["DRAFT", "PENDING_AGREEMENT"]);
  const editableGoals = existing.filter((g) => editableStatuses.has(g.status));

  const normalized = goalsInput.map((row, index) => {
    const title = typeof row.title === "string" ? row.title.trim() : "";
    const successCriteria =
      typeof row.successCriteria === "string" ? row.successCriteria.trim() : "";
    if (!title || !successCriteria) {
      throw createError(`هدف ${index + 1}: عنوان و معیار الزامی است`, 422, "INVALID_GOAL");
    }
    return {
      id: row.id ?? null,
      sortOrder: index,
      title,
      successCriteria,
      ratingScale: normalizeRatingScale(row.ratingScale),
    };
  });

  const wasSubmittedForAgreement = Boolean(assignment.goalsSubmittedForAgreementAt);
  let contentChanged = false;
  const SORT_ORDER_REORDER_BASE = 10_000;

  await prisma.$transaction(async (tx) => {
    const editableIds = new Set(editableGoals.map((g) => g.id));
    const keepIds = new Set(normalized.filter((g) => g.id).map((g) => g.id));

    for (const id of editableIds) {
      if (!keepIds.has(id)) {
        contentChanged = true;
        await tx.evaluationGoal.delete({ where: { id } });
      }
    }

    let reorderIndex = 0;
    for (const row of normalized) {
      if (row.id && editableIds.has(row.id)) {
        await tx.evaluationGoal.update({
          where: { id: row.id },
          data: { sortOrder: SORT_ORDER_REORDER_BASE + reorderIndex },
        });
        reorderIndex += 1;
      }
    }

    for (const row of normalized) {
      const content = {
        title: row.title,
        successCriteria: row.successCriteria,
        ratingScale: row.ratingScale,
      };
      if (row.id && editableIds.has(row.id)) {
        const current = existing.find((g) => g.id === row.id);
        const changed =
          current.title !== row.title ||
          current.successCriteria !== row.successCriteria ||
          JSON.stringify(current.ratingScale) !== JSON.stringify(row.ratingScale) ||
          current.sortOrder !== row.sortOrder;

        await tx.evaluationGoal.update({
          where: { id: row.id },
          data: {
            sortOrder: row.sortOrder,
            title: row.title,
            successCriteria: row.successCriteria,
            ratingScale: row.ratingScale,
          },
        });

        if (changed) {
          contentChanged = true;
          await appendGoalContentRevision(tx, {
            companyId,
            goalId: row.id,
            content,
            userId,
            source: revisionSource,
          });
        }
      } else if (!row.id) {
        contentChanged = true;
        await createGoalWithRevision(tx, {
          companyId,
          assignmentId,
          sortOrder: row.sortOrder,
          content,
          source: revisionSource,
          userId,
        });
      } else {
        throw createError("شناسه هدف نامعتبر است", 422, "INVALID_GOAL_ID");
      }
    }

    if (contentChanged) {
      const assignmentPatch = wasSubmittedForAgreement
        ? resetGoalApprovalsAfterContentChange(editorRole)
        : {
            goalsSubmittedForAgreementAt: null,
            goalsWorkflowStatus: "DRAFT",
            ...resetAssignmentGoalApprovals(),
          };
      await tx.evaluationAssignment.update({
        where: { id: assignmentId },
        data: assignmentPatch,
      });
    }

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_UPDATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: {
        goalCount: normalized.length,
        approvalsInvalidated: contentChanged,
      },
    });
  });

  if (contentChanged && wasSubmittedForAgreement) {
    const batch = new Date().toISOString();
    await rennotifyGoalApprovalsAfterContentChange(prisma, {
      companyId,
      assignmentId,
      assignment,
      submitBatch: batch,
      editorRole,
    });
  }

  return listAssignmentGoals(prisma, { companyId, assignmentId });
};

export const submitAssignmentGoalsForAgreement = async (
  prisma,
  { companyId, assignmentId, userId, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await assertCanEditAssignmentGoals(prisma, userId, companyId, assignment);
  return submitGoalsForAgreement(prisma, {
    companyId,
    assignmentId,
    userId,
    now,
  });
};

export const approveAssignmentGoals = async (
  prisma,
  { companyId, assignmentId, userId, evaluateeApprovalNote, now = new Date() },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });

  const { role } = await resolveGoalApprovalActorRole(
    prisma,
    userId,
    companyId,
    assignment,
  );

  // ارزیابی‌شونده فقط تأیید نهایی دارد (بدون ویرایش یا رد از API).
  if (role === "EVALUATEE") {
    return approveGoalsAsEvaluatee(prisma, {
      companyId,
      assignmentId,
      userId,
      approvalNote: evaluateeApprovalNote,
      now,
    });
  }
  if (role === "EVALUATOR") {
    return approveGoalsAsEvaluator(prisma, {
      companyId,
      assignmentId,
      userId,
      now,
    });
  }
  return approveGoalsAsCompanyAdmin(prisma, {
    companyId,
    assignmentId,
    userId,
    now,
  });
};

/** @see goal-agreement-reject.policy.js — evaluatee-only reject removed; no role may reject. */
export const rejectAssignmentGoals = async (
  _prisma,
  { companyId: _companyId, assignmentId: _assignmentId, userId: _userId, reason: _reason },
) => {
  throw createError(
    "رد اهداف در جریان توافق پشتیبانی نمی‌شود",
    GOAL_REJECT_API_POLICY.httpStatus,
    GOAL_REJECT_API_POLICY.errorCode,
  );
};

export const assertGoalNotLockedForPatch = async (prisma, { companyId, goalId }) => {
  const goal = await prisma.evaluationGoal.findFirst({
    where: { id: goalId, companyId },
  });
  if (!goal) {
    throw createError("هدف یافت نشد", 404, "EVALUATION_GOAL_NOT_FOUND");
  }
  if (goal.status === "LOCKED") {
    throw createError("هدف قفل شده است", 409, "GOAL_LOCKED");
  }
  return goal;
};