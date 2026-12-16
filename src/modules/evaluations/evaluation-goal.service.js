import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { suggestEvaluationGoalsWithAi } from "./evaluation-goal-ai.service.js";
import {
  approveGoalsAsEvaluatee,
  approveGoalsAsEvaluator,
  submitGoalsForAgreement,
} from "./evaluation-goal-agreement.service.js";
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
  assertAssignmentActiveInitialPhase,
  assertActorIsAssignmentEvaluator,
  assertActorIsEvaluateeOrEvaluator,
  assertInternalEmployeeEvaluator,
  loadAssignmentForParticipation,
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

const appendEvaluatorRevision = async (
  tx,
  { companyId, goalId, content, userId },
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
      source: "EVALUATOR_EDIT",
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
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentActiveInitialPhase(assignment);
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
        evaluateeGoalsApprovedAt: null,
        evaluatorGoalsApprovedAt: null,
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
  { companyId, assignmentId, userId, goalsInput },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentActiveInitialPhase(assignment);
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);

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
  if (existing.some((g) => g.status === "PENDING_AGREEMENT")) {
    throw createError(
      "در انتظار توافق؛ ویرایش مجاز نیست",
      409,
      "GOALS_PENDING_AGREEMENT",
    );
  }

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

  await prisma.$transaction(async (tx) => {
    const draftIds = new Set(
      existing.filter((g) => g.status === "DRAFT").map((g) => g.id),
    );
    const keepIds = new Set(normalized.filter((g) => g.id).map((g) => g.id));

    for (const id of draftIds) {
      if (!keepIds.has(id)) {
        await tx.evaluationGoal.delete({ where: { id } });
      }
    }

    for (const row of normalized) {
      const content = {
        title: row.title,
        successCriteria: row.successCriteria,
        ratingScale: row.ratingScale,
      };
      if (row.id && draftIds.has(row.id)) {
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
          await appendEvaluatorRevision(tx, {
            companyId,
            goalId: row.id,
            content,
            userId,
          });
        }
      } else if (!row.id) {
        await createGoalWithRevision(tx, {
          companyId,
          assignmentId,
          sortOrder: row.sortOrder,
          content,
          source: "EVALUATOR_EDIT",
          userId,
        });
      } else {
        throw createError("شناسه هدف نامعتبر است", 422, "INVALID_GOAL_ID");
      }
    }

    await tx.evaluationAssignment.update({
      where: { id: assignmentId },
      data: {
        goalsSubmittedForAgreementAt: null,
        evaluateeGoalsApprovedAt: null,
        evaluatorGoalsApprovedAt: null,
      },
    });

    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_GOALS_UPDATED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: { goalCount: normalized.length },
    });
  });

  return listAssignmentGoals(prisma, { companyId, assignmentId });
};

export const submitAssignmentGoalsForAgreement = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await assertActorIsAssignmentEvaluator(prisma, userId, companyId, assignment);
  return submitGoalsForAgreement(prisma, { companyId, assignmentId, userId });
};

export const approveAssignmentGoals = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });

  const { actorEmployeeId } = await assertActorIsEvaluateeOrEvaluator(
    prisma,
    userId,
    companyId,
    assignment,
  );

  if (actorEmployeeId === assignment.evaluateeEmployeeId) {
    return approveGoalsAsEvaluatee(prisma, {
      companyId,
      assignmentId,
      userId,
    });
  }

  return approveGoalsAsEvaluator(prisma, {
    companyId,
    assignmentId,
    userId,
  });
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