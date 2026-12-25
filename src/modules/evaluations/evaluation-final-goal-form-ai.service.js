import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import {
  markEvaluationAiRunCompleted,
  markEvaluationAiRunFailed,
  markEvaluationAiRunFailedWithCode,
} from "./evaluation-ai-run.helpers.js";
import {
  logSelfAssessmentFormAiFailure,
  summarizeSelfAssessmentFormProviderResult,
} from "./evaluation-self-assessment-form-ai-log.js";
import { buildGoalAlignedFinalEvaluationSchemaFromAiPrompts } from "./evaluation-final-goal-form.service.js";
import { loadLockedGoalsForFinalForm } from "./evaluation-final-form-goals.service.js";
import { resolveFinalFormPolicy } from "./evaluation-final-form.rules.js";

const STRUCTURED_OUTPUT_NAME = "submit_final_evaluation_goal_form";
const PROMPT_VERSION = "evaluation-final-form-v3-goal-prompts";
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 2048;

const buildFormJsonSchema = (goalCount) => ({
  type: "object",
  additionalProperties: false,
  required: ["title", "goalQuestionPrompts"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    goalQuestionPrompts: {
      type: "array",
      minItems: goalCount,
      maxItems: goalCount,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
    supplementaryPrompt: { type: "string", minLength: 1, maxLength: 500 },
  },
});

export const generateGoalDerivedFinalFormWithAi = async (
  prisma,
  {
    companyId,
    assignment,
    userId,
    userPrompt = "",
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const policy = resolveFinalFormPolicy(assignment);
  const audience = policy.submitterRole;

  const { goals } = await loadLockedGoalsForFinalForm(prisma, {
    companyId,
    assignment,
  });
  if (!goals.length) {
    throw createError("هدف قفل‌شده وجود ندارد", 422, "GOALS_REQUIRED");
  }

  const submittedSelf = await prisma.evaluationSelfAssessment.findFirst({
    where: {
      companyId,
      assignmentId: assignment.id,
      status: { in: ["SUBMITTED", "ANALYZED"] },
    },
    select: { responses: true, submittedResponsesSnapshot: true },
  });

  const inputSnapshot = {
    contextKind: "FINAL_FORM_GOAL_GENERATION",
    audience,
    relationship: assignment.relationship,
    lockedGoals: goals.map((g) => ({
      title: g.title,
      successCriteria: g.successCriteria,
      ratingScale: g.ratingScale,
    })),
    evaluateeSelfAssessmentResponses:
      submittedSelf?.submittedResponsesSnapshot ??
      submittedSelf?.responses ??
      null,
    evaluatorNote: userPrompt?.trim() || null,
  };

  const aiRun = await prisma.evaluationAiRun.create({
    data: {
      companyId,
      assignmentId: assignment.id,
      kind: "FINAL_FORM_GENERATION",
      status: "RUNNING",
      inputSnapshot,
      promptVersion: PROMPT_VERSION,
      requestedById: userId,
    },
  });

  const goalCount = goals.length;
  const audienceInstruction =
    audience === "EVALUATEE"
      ? "The form is filled BY the evaluatee about themselves (خودارزیابی نهایی)."
      : "The form is filled BY the internal evaluator ABOUT the evaluatee (third person about the evaluatee; instructions may address the evaluator as «شما»).";

  const systemPrompt = `You write Persian final evaluation form question text for a 360 cycle.
${audienceInstruction}
Return ONLY via ${STRUCTURED_OUTPUT_NAME}.

Rules:
- goalQuestionPrompts MUST have exactly ${goalCount} strings, same order as lockedGoals.
- Each string is the full question prompt for that goal: refer to goal title and successCriteria; ask for a rating using the agreed scale (do NOT invent scale labels in the text).
- Use evaluateeSelfAssessmentResponses only as context to tailor wording, not as a separate question set.
- One optional supplementaryPrompt for a free-text field at the end.
- title: short Persian form title.
- All user-facing text in Persian.`;

  const userMessage = JSON.stringify(inputSnapshot, null, 2);

  let providerResult;
  try {
    providerResult = await generateEvaluationDomainStructuredOutput({
      prisma,
      aiRunId: aiRun.id,
      errorProfile: "finalForm",
      env,
      fetchImpl,
      timeoutMs: REQUEST_TIMEOUT_MS,
      systemPrompt,
      messages: [{ role: "user", content: userMessage }],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      structuredOutput: {
        name: STRUCTURED_OUTPUT_NAME,
        description:
          "Final evaluation goal question prompts (rating options applied server-side).",
        inputSchema: buildFormJsonSchema(goalCount),
      },
    });
  } catch (error) {
    logSelfAssessmentFormAiFailure("final_form_provider_error", {
      companyId,
      assignmentId: assignment.id,
      aiRunId: aiRun.id,
      promptVersion: PROMPT_VERSION,
      errorMessage: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }

  const structured = providerResult?.structuredOutput;
  if (!structured?.goalQuestionPrompts?.length) {
    await markEvaluationAiRunFailedWithCode(
      prisma,
      aiRun.id,
      "FINAL_FORM_AI_EMPTY",
    );
    throw createError("مدل فرم نهایی برنگرداند", 502, "FINAL_FORM_AI_EMPTY", {
      aiRunId: aiRun.id,
    });
  }

  let schema;
  try {
    schema = buildGoalAlignedFinalEvaluationSchemaFromAiPrompts(goals, {
      title: structured.title,
      goalQuestionPrompts: structured.goalQuestionPrompts,
      supplementaryPrompt: structured.supplementaryPrompt,
      audience,
    });
  } catch (error) {
    await markEvaluationAiRunFailed(prisma, aiRun.id, error);
    throw error;
  }

  const frozenSchema = {
    ...schema,
    aiRunId: aiRun.id,
    promptVersion: PROMPT_VERSION,
  };

  await markEvaluationAiRunCompleted(prisma, aiRun.id, {
    output: frozenSchema,
    model: providerResult.providerModel ?? providerResult.model,
  });

  return {
    aiRunId: aiRun.id,
    schema: frozenSchema,
  };
};