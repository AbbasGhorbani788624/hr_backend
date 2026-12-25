import { createError } from "../../errors/error.js";
import { loadLockedGoalsForFinalForm } from "./evaluation-final-form-goals.service.js";
import { resolveFinalFormPolicy } from "./evaluation-final-form.rules.js";
import { createFinalFormDraftFromSnapshot } from "./evaluation-final-form-draft.service.js";
import {
  buildGoalAlignedFinalEvaluationSchema,
} from "./evaluation-final-goal-form.service.js";

export const createGoalDerivedFinalFormSnapshot = async (
  prisma,
  {
    companyId,
    assignment,
    userId,
    userPrompt = null,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const policy = resolveFinalFormPolicy(assignment);
  if (policy.formStrategy !== "GOAL_DERIVED") {
    throw createError(
      "فرم مبتنی بر اهداف برای این روش اعمال نمی‌شود",
      422,
      "FINAL_FORM_GOAL_DERIVED_NOT_APPLICABLE",
    );
  }

  const { goals, goalsAssignmentId } = await loadLockedGoalsForFinalForm(
    prisma,
    {
      companyId,
      assignment,
    },
  );

  const audience =
    policy.submitterRole === "EVALUATEE" ? "EVALUATEE" : "EVALUATOR";
  const schemaForSnapshot = buildGoalAlignedFinalEvaluationSchema(goals, {
    audience,
  });
  const aiRunId = null;

  if (userPrompt?.trim()) {
    schemaForSnapshot.generationContext = {
      requestNote: userPrompt.trim(),
      goalsAssignmentId,
    };
  }

  return prisma.$transaction(async (tx) => {
    const snapshot = await tx.evaluationFormSnapshot.create({
      data: {
        companyId,
        assignmentId: assignment.id,
        kind: "FINAL_EVALUATION",
        formSource: "GOAL_DERIVED",
        templateId: null,
        templateVersion: null,
        schema: schemaForSnapshot,
      },
    });

    const response = await createFinalFormDraftFromSnapshot(tx, {
      companyId,
      assignmentId: assignment.id,
      snapshotId: snapshot.id,
      aiRunId,
      userId,
    });

    return tx.evaluationFormResponse.findFirst({
      where: { id: response.id },
      include: {
        formSnapshot: true,
        aiRun: { select: { id: true, status: true, kind: true } },
      },
    });
  });
};