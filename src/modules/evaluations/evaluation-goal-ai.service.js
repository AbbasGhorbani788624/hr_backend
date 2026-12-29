import { createHash } from "node:crypto";
import { createError } from "../../errors/error.js";
import { ProviderAdapterError, resolveProviderAdapter } from "../ai-core/provider-adapters/index.js";
import { generateDomainStructuredOutput } from "../ai-core/domain-structured-generate.service.js";
import { mapEvaluationProviderError } from "./evaluation-ai-provider-errors.js";
import {
  evaluationAiRunFailureMessage,
  markEvaluationAiRunFailedWithCode,
} from "./evaluation-ai-run.helpers.js";
import {
  normalizeAiSuggestedRatingScale,
  STANDARD_EVALUATION_RATING_LABELS,
} from "./evaluation-goal-scale.validation.js";
import {
  assertEvaluationGoalAiInputShape,
  buildEvaluationGoalSuggestionContext,
} from "./evaluation-goal-suggestion-context.service.js";

const STRUCTURED_OUTPUT_NAME = "submit_evaluation_cycle_goals";
const PROMPT_VERSION = "evaluation-goals-v4";
const MAX_GOALS = 20;
const REQUEST_TIMEOUT_MS = 90_000;
const DEFAULT_MAX_OUTPUT_TOKENS = 8192;

const ratingLevelSchema = {
  type: "object",
  additionalProperties: false,
  required: ["score", "label", "description"],
  properties: {
    score: { type: "integer", minimum: 1, maximum: 5 },
    label: { type: "string", minLength: 1, maxLength: 120 },
    description: { type: "string", minLength: 1, maxLength: 2000 },
  },
};

const buildGoalJsonSchema = (expectedGoalCount) => ({
  type: "object",
  additionalProperties: false,
  required: ["goals"],
  properties: {
    goals: {
      type: "array",
      minItems: expectedGoalCount,
      maxItems: expectedGoalCount,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "successCriteria", "ratingScale"],
        properties: {
          title: { type: "string", minLength: 1, maxLength: 300 },
          successCriteria: { type: "string", minLength: 1, maxLength: 5000 },
          ratingScale: {
            type: "object",
            additionalProperties: false,
            required: ["levels"],
            properties: {
              levels: {
                type: "array",
                minItems: 5,
                maxItems: 5,
                items: ratingLevelSchema,
              },
            },
          },
        },
      },
    },
  },
});

const DEBUG_ENV_KEYS = new Set(["1", "true", "yes", "on"]);

export const isEvaluationGoalAiDebugEnabled = (env = process.env) =>
  DEBUG_ENV_KEYS.has(String(env.EVAL_GOAL_AI_DEBUG ?? "").trim().toLowerCase());

function logEvaluationGoalAi(phase, payload, env = process.env) {
  if (!isEvaluationGoalAiDebugEnabled(env)) return;
  const line = `[evaluation-goal-ai] ${phase}`;
  try {
    console.log(line, JSON.stringify(payload, null, 2));
  } catch {
    console.log(line, payload);
  }
}

export const resolveGoalAiMaxOutputTokens = (env = process.env) => {
  const parsed = Number(env.EVAL_GOAL_AI_MAX_OUTPUT_TOKENS);
  if (Number.isFinite(parsed) && parsed >= 1024) {
    return Math.min(Math.floor(parsed), 16_384);
  }
  return DEFAULT_MAX_OUTPUT_TOKENS;
};

export const resolveGoalAiExtraRequestBody = (env = process.env) => {
  const raw = String(env.EVAL_GOAL_AI_DISABLE_THINKING ?? "1")
    .trim()
    .toLowerCase();
  if (["0", "false", "no", "off"].includes(raw)) {
    return undefined;
  }
  return { enable_thinking: false };
};

export const buildSystemPrompt = () =>
  `You are an HR performance assistant for a 360 evaluation INITIAL phase (goal agreement).
Suggest individualized, measurable performance goals for the evaluatee using ONLY the structured JSON in the user message.

Context sections (read all before generating):
- employee: evaluatee history (education, workExperience, trainingAndCourses).
- department: the evaluatee's effective work unit (name, parent unit, type, organizational level, mission, process, descriptions).
- job: the evaluatee's effective primary job (title, category, level, purpose, description, qualificationConditions).
- position: the evaluatee's effective primary organizational position (parentPositionTitle, title, level, purpose, description).
- company: company strategy and identity (activityRegion, strategicGoals, mission, vision, kpi).
- companyGoals, departmentGoals, positionGoals, jobGoals: existing Expectations definitions (title and description only). Honor and align with them; do not duplicate or contradict without clear differentiation.

Rules:
- All user-facing text in Persian (Farsi).
- Each goal needs a clear successCriteria (معیار موفقیت).
- ratingScale must have exactly 5 levels with scores 1, 2, 3, 4, and 5 (each exactly once).
- Use these exact labels by score:
  1 = ${STANDARD_EVALUATION_RATING_LABELS[1]}
  2 = ${STANDARD_EVALUATION_RATING_LABELS[2]}
  3 = ${STANDARD_EVALUATION_RATING_LABELS[3]}
  4 = ${STANDARD_EVALUATION_RATING_LABELS[4]}
  5 = ${STANDARD_EVALUATION_RATING_LABELS[5]}
- For each level, description must be a complete Persian sentence describing performance at that level for this goal (no placeholders like «...» or «TBD»).
- Use ONLY facts present in the JSON. Null or missing fields are unknown — do not invent employers, units, roles, education, or strategy.
- Goals must be specific to this evaluatee's job, position, unit, and company strategy — not generic HR boilerplate repeated across unrelated roles.
- When employee history or role context is present, tailor goals so they are achievable and relevant for this person in this organizational placement.
- Produce exactly goalCount goals when goalCount is provided in the JSON.
- Do not write long internal reasoning; call ${STRUCTURED_OUTPUT_NAME} promptly with complete Persian goal content.
- Return only via function ${STRUCTURED_OUTPUT_NAME}.`;

export const serializeEvaluationGoalAiInputJson = (suggestionContext) => {
  assertEvaluationGoalAiInputShape(suggestionContext);
  const serialized = JSON.stringify(suggestionContext);
  JSON.parse(serialized);
  return serialized;
};

export const buildUserMessage = (suggestionContext) =>
  [
    "Generate performance goals for the INITIAL evaluation phase using this JSON context.",
    "Sections omitted from JSON are unknown — do not assume them.",
    serializeEvaluationGoalAiInputJson(suggestionContext),
  ].join("\n\n");

export const buildGoalAiInputSnapshot = async (
  prisma,
  assignment,
  { userPrompt = "", goalCount = 4 } = {},
) => {
  return buildEvaluationGoalSuggestionContext(prisma, {
    companyId: assignment.companyId,
    assignment,
    userPrompt,
    goalCount,
  });
};

export const suggestEvaluationGoalsWithAi = async (
  prisma,
  {
    companyId,
    assignment,
    userId,
    userPrompt = "",
    goalCount = 4,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const boundedCount = Math.min(Math.max(Number(goalCount) || 4, 2), MAX_GOALS);
  const inputSnapshot = await buildGoalAiInputSnapshot(prisma, assignment, {
    userPrompt,
    goalCount: boundedCount,
  });
  const inputHash = createHash("sha256")
    .update(JSON.stringify(inputSnapshot))
    .digest("hex");

  const aiRun = await prisma.evaluationAiRun.create({
    data: {
      companyId,
      assignmentId: assignment.id,
      kind: "GOAL_SUGGESTION",
      status: "RUNNING",
      inputSnapshot,
      promptVersion: PROMPT_VERSION,
      requestedById: userId,
    },
  });

  const { adapter, config } = resolveProviderAdapter(env);
  const maxOutputTokens = resolveGoalAiMaxOutputTokens(env);
  const extraRequestBody = resolveGoalAiExtraRequestBody(env);

  const providerInput = {
    systemPrompt: buildSystemPrompt(),
    messages: [
      {
        role: "user",
        content: buildUserMessage(inputSnapshot),
      },
    ],
    maxOutputTokens,
    extraRequestBody,
    structuredOutput: {
      name: STRUCTURED_OUTPUT_NAME,
      description: "Submit evaluation cycle performance goals with 5-level rubric.",
      inputSchema: buildGoalJsonSchema(boundedCount),
    },
  };

  const providerRequest = adapter.createRequest(config, providerInput, {
    stream: false,
  });

  logEvaluationGoalAi(
    "request",
    {
      aiRunId: aiRun.id,
      promptVersion: PROMPT_VERSION,
      model: config.model,
      maxOutputTokens,
      extraRequestBody: extraRequestBody ?? null,
      aiInputJson: inputSnapshot,
      httpRequestBody: providerRequest.body,
    },
    env,
  );

  let providerResult;
  try {
    providerResult = await generateDomainStructuredOutput({
      env,
      fetchImpl,
      timeoutMs: REQUEST_TIMEOUT_MS,
      systemPrompt: providerInput.systemPrompt,
      messages: providerInput.messages,
      maxOutputTokens: providerInput.maxOutputTokens,
      extraRequestBody: providerInput.extraRequestBody,
      structuredOutput: providerInput.structuredOutput,
    });
  } catch (error) {
    logEvaluationGoalAi(
      "provider_error",
      {
        aiRunId: aiRun.id,
        message: error instanceof Error ? error.message : String(error),
        kind: error instanceof ProviderAdapterError ? error.kind : undefined,
        status: error instanceof ProviderAdapterError ? error.status : undefined,
      },
      env,
    );
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: {
        status: "FAILED",
        error: evaluationAiRunFailureMessage(error),
      },
    });
    throw mapEvaluationProviderError(error, "goal");
  }

  logEvaluationGoalAi(
    "response",
    {
      aiRunId: aiRun.id,
      model: providerResult?.model ?? config.model,
      structuredOutput: providerResult?.structuredOutput ?? null,
      parts: providerResult?.parts ?? null,
      usage: providerResult?.usage ?? null,
      rawProviderResponse: providerResult?.rawProviderResponse ?? null,
    },
    env,
  );

  const structured = providerResult?.structuredOutput;
  const goals = Array.isArray(structured?.goals) ? structured.goals : null;
  if (!goals?.length) {
    const choice = providerResult?.rawProviderResponse?.choices?.[0];
    logEvaluationGoalAi(
      "empty_output",
      {
        aiRunId: aiRun.id,
        structuredKeys:
          structured && typeof structured === "object"
            ? Object.keys(structured)
            : null,
        structuredType: structured === null ? "null" : typeof structured,
        finishReason: choice?.finish_reason ?? null,
        hasReasoningContent: Boolean(choice?.message?.reasoning_content),
        reasoningLength:
          typeof choice?.message?.reasoning_content === "string"
            ? choice.message.reasoning_content.length
            : 0,
      },
      env,
    );
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "FAILED", error: "EMPTY_AI_OUTPUT" },
    });
    throw createError(
      "مدل پاسخی با ساختار اهداف برنگرداند",
      502,
      "EVAL_GOAL_AI_EMPTY",
    );
  }

  if (goals.length !== boundedCount) {
    await markEvaluationAiRunFailedWithCode(prisma, aiRun.id, "GOAL_COUNT_MISMATCH");
    throw createError(
      `تعداد اهداف باید دقیقاً ${boundedCount} باشد`,
      502,
      "EVAL_GOAL_AI_GOAL_COUNT",
    );
  }

  let normalizedGoals;
  try {
    normalizedGoals = goals.map((g) => ({
      title: String(g.title ?? "").trim(),
      successCriteria: String(g.successCriteria ?? "").trim(),
      ratingScale: normalizeAiSuggestedRatingScale(g.ratingScale),
    }));

    for (const g of normalizedGoals) {
      if (!g.title || !g.successCriteria) {
        throw createError(
          "پاسخ AI فیلدهای ناقص دارد",
          502,
          "EVAL_GOAL_AI_INVALID",
        );
      }
    }
  } catch (error) {
    await markEvaluationAiRunFailedWithCode(
      prisma,
      aiRun.id,
      error?.code === "INVALID_RATING_SCALE"
        ? "INVALID_RATING_SCALE"
        : "INVALID_GOAL_FIELDS",
    );
    if (error && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    throw createError(
      "پاسخ AI معتبر نیست",
      502,
      "EVAL_GOAL_AI_INVALID",
    );
  }

  await prisma.evaluationAiRun.update({
    where: { id: aiRun.id },
    data: {
      status: "COMPLETED",
      output: { goals: normalizedGoals, inputHash },
      model: providerResult.providerModel ?? providerResult.model ?? config.model ?? null,
    },
  });

  return {
    aiRunId: aiRun.id,
    goals: normalizedGoals,
    model: providerResult.providerModel ?? providerResult.model ?? config.model ?? null,
  };
};