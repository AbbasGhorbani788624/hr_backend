import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import {
  generateWithProvider,
  ProviderAdapterError,
  resolveProviderAdapter,
} from "../ai-studio/provider-adapters/index.js";
import { validateQuestionConfig } from "./evaluation-form-question.validation.js";

const STRUCTURED_OUTPUT_NAME = "submit_final_evaluation_form";
const PROMPT_VERSION = "evaluation-final-form-top-down-v1";
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 4096;

const questionTypes = [
  "TEXT",
  "SINGLE_CHOICE",
  "MULTIPLE_CHOICE",
  "YES_NO",
  "RATING_SCALE",
];

const questionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["questionType", "prompt", "required"],
  properties: {
    questionType: { type: "string", enum: questionTypes },
    prompt: { type: "string", minLength: 1, maxLength: 2000 },
    required: { type: "boolean" },
    config: { type: "object" },
  },
};

const formJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "questions"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    questions: {
      type: "array",
      minItems: 3,
      maxItems: 15,
      items: questionSchema,
    },
  },
};

const mapProviderError = (error) => {
  if (!(error instanceof ProviderAdapterError)) {
    return createError(
      "تولید فرم نهایی با خطا مواجه شد",
      502,
      "FINAL_FORM_AI_ERROR",
    );
  }
  if (error.kind === "configuration") {
    return createError(
      "سرویس هوش مصنوعی پیکربندی نشده است (ANTHROPIC_API_KEY)",
      503,
      "AI_SERVICE_NOT_CONFIGURED",
    );
  }
  return createError(
    "سرویس AI در دسترس نیست یا پاسخ نامعتبر بود",
    502,
    "FINAL_FORM_AI_ERROR",
  );
};

const normalizeAiQuestions = (rawQuestions) =>
  rawQuestions.map((q, index) => {
    const config = validateQuestionConfig(q.questionType, q.config ?? {});
    return {
      id: randomUUID(),
      sortOrder: index,
      questionType: q.questionType,
      prompt: String(q.prompt).trim(),
      required: q.required !== false,
      config,
    };
  });

export const generateTopDownFinalFormWithAi = async (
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
  const [lockedGoals, submittedSelf] = await Promise.all([
    prisma.evaluationGoal.findMany({
      where: { companyId, assignmentId: assignment.id, status: "LOCKED" },
      orderBy: { sortOrder: "asc" },
    }),
    prisma.evaluationSelfAssessment.findFirst({
      where: { companyId, assignmentId: assignment.id, status: "SUBMITTED" },
      select: { responses: true },
    }),
  ]);

  const inputSnapshot = {
    assignmentId: assignment.id,
    relationship: assignment.relationship,
    evaluateeEmployeeId: assignment.evaluateeEmployeeId,
    evaluatorEmployeeId: assignment.evaluatorEmployeeId,
    orgSnapshot: assignment.orgSnapshot,
    lockedGoals: lockedGoals.map((g) => ({
      title: g.title,
      successCriteria: g.successCriteria,
      ratingScale: g.ratingScale,
    })),
    selfAssessmentResponses: submittedSelf?.responses ?? null,
    userPrompt: userPrompt?.trim() || null,
    capturedAt: new Date().toISOString(),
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

  const { adapter, config } = resolveProviderAdapter(env);

  const systemPrompt = `You design a final self-evaluation form (ارزیابی نهایی) for TOP_DOWN 360.
The evaluatee completes this form about their cycle performance versus locked goals.
All user-facing text in Persian. Return only via ${STRUCTURED_OUTPUT_NAME}.`;

  const userMessage = [
    "Locked goals:",
    JSON.stringify(inputSnapshot.lockedGoals, null, 2),
    "Self-assessment responses if any:",
    JSON.stringify(inputSnapshot.selfAssessmentResponses ?? {}, null, 2),
    "Org context:",
    JSON.stringify(assignment.orgSnapshot ?? {}, null, 2),
    userPrompt?.trim()
      ? `Notes: ${userPrompt.trim()}`
      : "Generate 4-10 questions suitable for final reflection and evidence of goal achievement.",
  ].join("\n\n");

  let providerResult;
  try {
    providerResult = await generateWithProvider(
      adapter,
      config,
      {
        systemPrompt,
        messages: [{ role: "user", content: userMessage }],
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        structuredOutput: {
          name: STRUCTURED_OUTPUT_NAME,
          description: "Final evaluation form for TOP_DOWN evaluatee.",
          inputSchema: formJsonSchema,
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
  if (!structured?.questions?.length) {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "FAILED", error: "EMPTY_AI_OUTPUT" },
    });
    throw createError("مدل فرم نهایی برنگرداند", 502, "FINAL_FORM_AI_EMPTY");
  }

  const questions = normalizeAiQuestions(structured.questions);
  const frozenSchema = {
    title: String(structured.title ?? "ارزیابی نهایی").trim(),
    relationship: "TOP_DOWN",
    formSource: "AI_GENERATED",
    aiRunId: aiRun.id,
    promptVersion: PROMPT_VERSION,
    questions,
  };

  await prisma.evaluationAiRun.update({
    where: { id: aiRun.id },
    data: {
      status: "COMPLETED",
      output: frozenSchema,
      model: config.model ?? null,
    },
  });

  return { aiRunId: aiRun.id, schema: frozenSchema, model: config.model ?? null };
};