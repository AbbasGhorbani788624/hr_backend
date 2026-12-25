import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import {
  markEvaluationAiRunCompleted,
  markEvaluationAiRunFailed,
  markEvaluationAiRunFailedWithCode,
} from "./evaluation-ai-run.helpers.js";
import {
  assertSelfAssessmentFormAiContextShape,
  buildSelfAssessmentFormAiContext,
} from "./evaluation-self-assessment-form-ai-context.service.js";
import {
  logSelfAssessmentFormAiFailure,
  summarizeSelfAssessmentFormProviderResult,
} from "./evaluation-self-assessment-form-ai-log.js";
import { buildGoalAlignedSelfAssessmentSchemaFromAiPrompts } from "./evaluation-self-assessment-goal-form.service.js";

const STRUCTURED_OUTPUT_NAME = "submit_self_assessment_form";
const PROMPT_VERSION = "evaluation-self-assessment-v3-goal-prompts";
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

export const generateSelfAssessmentFormWithAi = async (
  prisma,
  {
    companyId,
    assignment,
    lockedGoals,
    userId,
    userPrompt = "",
    messageSenderRole = "EVALUATEE",
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const goals = Array.isArray(lockedGoals) ? lockedGoals : [];
  if (!goals.length) {
    throw createError("هدف قفل‌شده وجود ندارد", 422, "GOALS_REQUIRED");
  }

  const inputSnapshot = assertSelfAssessmentFormAiContextShape(
    buildSelfAssessmentFormAiContext({
      lockedGoals,
      orgSnapshot: assignment.orgSnapshot,
      evaluateeNote: userPrompt,
      messageSenderRole,
    }),
  );

  const aiRun = await prisma.evaluationAiRun.create({
    data: {
      companyId,
      assignmentId: assignment.id,
      kind: "SELF_ASSESSMENT_FORM",
      status: "RUNNING",
      inputSnapshot,
      promptVersion: PROMPT_VERSION,
      requestedById: userId,
    },
  });

  const goalCount = goals.length;
  const systemPrompt = `You write Persian self-assessment question text (خودارزیابی اولیه) for a 360 evaluation.
You receive JSON context with lockedGoals (performance goals already agreed and locked). subjectRole is always EVALUATEE.
Return ONLY via ${STRUCTURED_OUTPUT_NAME}.

Rules:
- goalQuestionPrompts MUST have exactly ${goalCount} strings, same order as lockedGoals.
- Each string is the full question prompt for that goal: refer to the goal title and successCriteria naturally; ask the evaluatee to rate their own performance on that goal using the agreed scale (do NOT invent scale labels or options in the text).
- Do NOT add extra goals or merge goals. One prompt per locked goal.
- supplementaryPrompt: one optional Persian label for a single optional free-text field at the end (default idea: توضیحات تکمیلی). Keep it short.
- title: short Persian form title (e.g. خودارزیابی).
- Use evaluateeNote when present for tone or emphasis only; never change the number of goals.
- All user-facing text in Persian.`;

  const userMessage = JSON.stringify(inputSnapshot, null, 2);

  let providerResult;
  try {
    providerResult = await generateEvaluationDomainStructuredOutput({
      prisma,
      aiRunId: aiRun.id,
      errorProfile: "selfAssessmentForm",
      env,
      fetchImpl,
      timeoutMs: REQUEST_TIMEOUT_MS,
      systemPrompt,
      messages: [{ role: "user", content: userMessage }],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      structuredOutput: {
        name: STRUCTURED_OUTPUT_NAME,
        description:
          "Self-assessment goal question prompts (rating options are applied server-side).",
        inputSchema: buildFormJsonSchema(goalCount),
      },
    });
  } catch (error) {
    logSelfAssessmentFormAiFailure("provider_error", {
      companyId,
      assignmentId: assignment.id,
      aiRunId: aiRun.id,
      promptVersion: PROMPT_VERSION,
      errorMessage: error instanceof Error ? error.message : String(error),
      errorName: error instanceof Error ? error.name : undefined,
      errorCode: error?.code,
      providerKind: error?.kind,
      providerStatus: error?.status,
      providerSummary: summarizeSelfAssessmentFormProviderResult(providerResult),
    });
    throw error;
  }

  const structured = providerResult?.structuredOutput;
  if (!structured?.goalQuestionPrompts?.length) {
    logSelfAssessmentFormAiFailure("empty_structured_output", {
      companyId,
      assignmentId: assignment.id,
      aiRunId: aiRun.id,
      promptVersion: PROMPT_VERSION,
      providerSummary: summarizeSelfAssessmentFormProviderResult(providerResult),
    });
    await markEvaluationAiRunFailedWithCode(
      prisma,
      aiRun.id,
      "SELF_ASSESSMENT_AI_EMPTY",
    );
    throw createError("مدل فرم خودارزیابی برنگرداند", 502, "SELF_ASSESSMENT_AI_EMPTY", {
      aiRunId: aiRun.id,
    });
  }

  let schema;
  try {
    schema = buildGoalAlignedSelfAssessmentSchemaFromAiPrompts(goals, {
      title: structured.title,
      goalQuestionPrompts: structured.goalQuestionPrompts,
      supplementaryPrompt: structured.supplementaryPrompt,
    });
  } catch (error) {
    logSelfAssessmentFormAiFailure("merge_goal_prompts_failed", {
      companyId,
      assignmentId: assignment.id,
      aiRunId: aiRun.id,
      promptVersion: PROMPT_VERSION,
      errorMessage: error instanceof Error ? error.message : String(error),
      errorCode: error?.code,
      structuredOutput: structured,
      providerSummary: summarizeSelfAssessmentFormProviderResult(providerResult),
    });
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
    model: providerResult.providerModel ?? providerResult.model ?? null,
  };
};