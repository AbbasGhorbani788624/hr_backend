import { createHash } from "node:crypto";
import { createError } from "../../errors/error.js";
import {
  generateWithProvider,
  ProviderAdapterError,
  resolveProviderAdapter,
} from "../ai-studio/provider-adapters/index.js";
import { normalizeRatingScale } from "./evaluation-goal-scale.validation.js";

const STRUCTURED_OUTPUT_NAME = "submit_evaluation_cycle_goals";
const PROMPT_VERSION = "evaluation-goals-v1";
const MAX_GOALS = 6;
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 4096;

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

const goalJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["goals"],
  properties: {
    goals: {
      type: "array",
      minItems: 2,
      maxItems: MAX_GOALS,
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
};

const mapProviderError = (error) => {
  if (!(error instanceof ProviderAdapterError)) {
    return createError(
      "تولید پیشنهاد اهداف با خطا مواجه شد",
      502,
      "EVAL_GOAL_AI_PROVIDER_ERROR",
    );
  }
  if (error.kind === "configuration") {
    return createError(
      "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
      503,
      "AI_SERVICE_NOT_CONFIGURED",
    );
  }
  if (error.kind === "rate_limit") {
    return createError(
      "محدودیت درخواست به سرویس AI؛ کمی بعد دوباره تلاش کنید",
      429,
      "AI_RATE_LIMIT",
    );
  }
  if (error.kind === "timeout") {
    return createError(
      "زمان پاسخ سرویس AI به پایان رسید",
      504,
      "AI_TIMEOUT",
    );
  }
  return createError(
    "سرویس AI در دسترس نیست یا پاسخ نامعتبر بود",
    502,
    "EVAL_GOAL_AI_PROVIDER_ERROR",
  );
};

const buildSystemPrompt = () =>
  `You are an HR performance assistant for a 360 evaluation INITIAL phase (goal agreement).
Suggest measurable performance goals for ONE evaluatee in one evaluation assignment.

Rules:
- All user-facing text in Persian (Farsi).
- Each goal needs a clear successCriteria (معیار موفقیت).
- ratingScale must have exactly 5 levels (scores 1..5) with label and description per level.
- Goals should fit the evaluatee org context (department, position, job).
- Return only via function ${STRUCTURED_OUTPUT_NAME}.`;

const buildUserMessage = ({
  assignment,
  evaluateeName,
  goalCount,
  userPrompt,
}) => {
  const lines = [
    `Relationship: ${assignment.relationship}`,
    `Evaluatee: ${evaluateeName ?? assignment.evaluateeEmployeeId}`,
    `Cycle: ${assignment.cycle?.name ?? ""}`,
    `Goal count: about ${goalCount}`,
    "Org context (snapshot at assignment):",
    JSON.stringify(assignment.orgSnapshot ?? {}, null, 2),
  ];
  if (userPrompt?.trim()) {
    lines.push(`Evaluator notes: ${userPrompt.trim()}`);
  } else {
    lines.push(
      "Evaluator notes: اهداف عملکردی متنوع، قابل ارزیابی با مقیاس ۵ سطحی، متناسب با نقش.",
    );
  }
  return lines.join("\n\n");
};

export const buildGoalAiInputSnapshot = async (prisma, assignment) => {
  const evaluatee = await prisma.employee.findFirst({
    where: { id: assignment.evaluateeEmployeeId, companyId: assignment.companyId },
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });
  const evaluateeName = evaluatee?.person
    ? `${evaluatee.person.firstName ?? ""} ${evaluatee.person.lastName ?? ""}`.trim()
    : null;

  return {
    assignmentId: assignment.id,
    cycleId: assignment.cycleId,
    relationship: assignment.relationship,
    evaluateeEmployeeId: assignment.evaluateeEmployeeId,
    evaluateeName,
    orgSnapshot: assignment.orgSnapshot,
    capturedAt: new Date().toISOString(),
  };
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
  const inputSnapshot = await buildGoalAiInputSnapshot(prisma, assignment);
  const inputHash = createHash("sha256")
    .update(JSON.stringify(inputSnapshot))
    .digest("hex");

  const aiRun = await prisma.evaluationAiRun.create({
    data: {
      companyId,
      assignmentId: assignment.id,
      kind: "GOAL_SUGGESTION",
      status: "RUNNING",
      inputSnapshot: { ...inputSnapshot, userPrompt: userPrompt?.trim() || null },
      promptVersion: PROMPT_VERSION,
      requestedById: userId,
    },
  });

  const { adapter, config } = resolveProviderAdapter(env);

  let providerResult;
  try {
    providerResult = await generateWithProvider(
      adapter,
      config,
      {
        systemPrompt: buildSystemPrompt(),
        messages: [
          {
            role: "user",
            content: buildUserMessage({
              assignment,
              evaluateeName: inputSnapshot.evaluateeName,
              goalCount: boundedCount,
              userPrompt,
            }),
          },
        ],
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        structuredOutput: {
          name: STRUCTURED_OUTPUT_NAME,
          description: "Submit evaluation cycle performance goals with 5-level rubric.",
          inputSchema: goalJsonSchema,
        },
      },
      { fetchImpl, timeoutMs: REQUEST_TIMEOUT_MS },
    );
  } catch (error) {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: {
        status: "FAILED",
        error: error instanceof Error ? error.message : "AI_ERROR",
      },
    });
    throw mapProviderError(error);
  }

  const structured = providerResult?.structuredOutput;
  const goals = Array.isArray(structured?.goals) ? structured.goals : null;
  if (!goals?.length) {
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

  const normalizedGoals = goals.map((g) => ({
    title: String(g.title ?? "").trim(),
    successCriteria: String(g.successCriteria ?? "").trim(),
    ratingScale: normalizeRatingScale(g.ratingScale),
  }));

  for (const g of normalizedGoals) {
    if (!g.title || !g.successCriteria) {
      await prisma.evaluationAiRun.update({
        where: { id: aiRun.id },
        data: { status: "FAILED", error: "INVALID_GOAL_FIELDS" },
      });
      throw createError("پاسخ AI فیلدهای ناقص دارد", 502, "EVAL_GOAL_AI_INVALID");
    }
  }

  await prisma.evaluationAiRun.update({
    where: { id: aiRun.id },
    data: {
      status: "COMPLETED",
      output: { goals: normalizedGoals, inputHash },
      model: config.model ?? null,
    },
  });

  return {
    aiRunId: aiRun.id,
    goals: normalizedGoals,
    model: config.model ?? null,
  };
};