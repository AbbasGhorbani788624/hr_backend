import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import { markEvaluationAiRunCompleted, markEvaluationAiRunFailed } from "./evaluation-ai-run.helpers.js";
import { validateQuestionConfig } from "./evaluation-form-question.validation.js";
import {
  diagnoseTopDownFinalFormProviderResult,
  isEvaluationFinalFormIoDebugEnabled,
  logEvaluationFinalFormIo,
  previewText,
} from "./evaluation-final-form-io.debug.js";

const STRUCTURED_OUTPUT_NAME = "submit_final_evaluation_form";
const PROMPT_VERSION = "evaluation-final-form-top-down-v2";
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 8192;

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

/** Model sometimes returns questions as a stringified array; tolerate only if valid JSON array. */
const coerceStructuredQuestions = (raw) => {
  if (Array.isArray(raw)) {
    return raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
};

const readProviderFinishReason = (providerResult) =>
  providerResult?.rawProviderResponse?.choices?.[0]?.finish_reason ?? null;

const failFinalFormAiOutput = async (
  prisma,
  aiRunId,
  {
    code = "FINAL_FORM_AI_EMPTY",
    message = "مدل فرم نهایی برنگرداند",
    cause = "EMPTY_AI_OUTPUT",
  },
) => {
  await markEvaluationAiRunFailed(prisma, aiRunId, new Error(cause));
  throw createError(message, 502, code);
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
      where: {
        companyId,
        assignmentId: assignment.id,
        status: { in: ["SUBMITTED", "ANALYZED"] },
      },
      select: {
        responses: true,
        submittedResponsesSnapshot: true,
      },
    }),
  ]);

  const inputSnapshot = {
    assignmentId: assignment.id,
    relationship: assignment.relationship,
    evaluateeEmployeeId: assignment.evaluateeEmployeeId,
    evaluatorEmployeeId: assignment.evaluatorEmployeeId,
    lockedGoals: lockedGoals.map((g) => ({
      title: g.title,
      successCriteria: g.successCriteria,
      functionalAndQuantitativeCriteria: {
        successCriteria: g.successCriteria,
        ratingScale: g.ratingScale,
      },
      ratingScale: g.ratingScale,
    })),
    selfAssessmentResponses:
      submittedSelf?.submittedResponsesSnapshot ??
      submittedSelf?.responses ??
      null,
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

  const systemPrompt = `You design a final evaluator assessment form (ارزیابی نهایی توسط ارزیاب) for TOP_DOWN 360.
The internal evaluator (ارزیاب) completes this form ABOUT the evaluatee (ارزیابی‌شونده).
Every question prompt must be written in Persian for the evaluator to answer about the evaluatee (third person about the evaluatee, instructions may use «شما» to the evaluator).
For EACH locked performance goal, include at least one question that judges the evaluatee's achievement against: goal title, functional success criteria (successCriteria), and quantitative scale levels (ratingScale).
Include scale/rating questions where appropriate using RATING_SCALE tied to that goal's ratingScale when possible.
Do NOT frame questions as self-assessment for the evaluatee.
The tool argument "questions" MUST be a JSON array of question objects, never a string.
Return only via ${STRUCTURED_OUTPUT_NAME}.`;

  const userMessage = [
    "Locked goals (use ALL of these — title, successCriteria, ratingScale):",
    JSON.stringify(inputSnapshot.lockedGoals, null, 2),
    "Evaluatee self-assessment (context only, not the form owner):",
    JSON.stringify(inputSnapshot.selfAssessmentResponses ?? {}, null, 2),
    userPrompt?.trim()
      ? `Evaluator notes: ${userPrompt.trim()}`
      : "Generate 4-12 required questions. Cover every locked goal with evidence-oriented prompts about the evaluatee's results versus agreed criteria.",
  ].join("\n\n");

  if (isEvaluationFinalFormIoDebugEnabled(env)) {
    logEvaluationFinalFormIo(
      "TOP_DOWN final-form AI request payload",
      {
        aiRunId: aiRun.id,
        assignmentId: assignment.id,
        promptVersion: PROMPT_VERSION,
        providerModel: env.ANTHROPIC_MODEL?.trim() || "qwen3.8-flash",
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        timeoutMs: REQUEST_TIMEOUT_MS,
        structuredTool: {
          name: STRUCTURED_OUTPUT_NAME,
          description:
            "Final TOP_DOWN evaluation form for evaluator about evaluatee.",
          schemaSummary: {
            required: formJsonSchema.required,
            questionsMinItems: formJsonSchema.properties.questions.minItems,
            questionsMaxItems: formJsonSchema.properties.questions.maxItems,
          },
        },
        inputSnapshotSummary: {
          lockedGoalsCount: lockedGoals.length,
          hasSelfAssessment: Boolean(submittedSelf),
          userPrompt: inputSnapshot.userPrompt,
        },
        messages: [
          {
            role: "system",
            contentLength: systemPrompt.length,
            contentPreview: previewText(systemPrompt, 1200),
          },
          {
            role: "user",
            contentLength: userMessage.length,
            contentPreview: previewText(userMessage, 6000),
          },
        ],
      },
      env,
    );
  }

  const providerResult = await generateEvaluationDomainStructuredOutput({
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
      description: "Final TOP_DOWN evaluation form for evaluator about evaluatee.",
      inputSchema: formJsonSchema,
    },
  });

  if (isEvaluationFinalFormIoDebugEnabled(env)) {
    const diagnosis = diagnoseTopDownFinalFormProviderResult(
      providerResult,
      STRUCTURED_OUTPUT_NAME,
    );
    logEvaluationFinalFormIo(
      "TOP_DOWN final-form provider response",
      {
        aiRunId: aiRun.id,
        assignmentId: assignment.id,
        lockedGoalsCount: lockedGoals.length,
        diagnosis,
      },
      env,
    );
  }

  const structured = providerResult?.structuredOutput;
  const questionList = coerceStructuredQuestions(structured?.questions);
  const finishReason = readProviderFinishReason(providerResult);

  if (!questionList?.length) {
    if (finishReason === "length") {
      await failFinalFormAiOutput(prisma, aiRun.id, {
        code: "FINAL_FORM_AI_TRUNCATED",
        message:
          "پاسخ مدل برای فرم نهایی ناقص بود (سقف توکن خروجی). لطفاً دوباره تلاش کنید.",
        cause: "TRUNCATED_AI_OUTPUT",
      });
    }
    if (typeof structured?.questions === "string") {
      await failFinalFormAiOutput(prisma, aiRun.id, {
        code: "FINAL_FORM_AI_MALFORMED",
        message:
          "مدل فهرست سؤالات را به‌صورت نامعتبر برگرداند؛ لطفاً دوباره تلاش کنید.",
        cause: "QUESTIONS_STRING_NOT_ARRAY",
      });
    }
    await failFinalFormAiOutput(prisma, aiRun.id, {});
  }

  let questions;
  try {
    questions = normalizeAiQuestions(questionList);
  } catch (error) {
    await markEvaluationAiRunFailed(prisma, aiRun.id, error);
    throw createError(
      error?.message?.includes("INVALID")
        ? "ساختار سؤالات فرم نهایی از مدل نامعتبر بود"
        : "پردازش سؤالات فرم نهایی انجام نشد",
      502,
      "FINAL_FORM_AI_INVALID",
    );
  }
  const frozenSchema = {
    title: String(structured.title ?? "ارزیابی نهایی").trim(),
    relationship: "TOP_DOWN",
    formSource: "AI_GENERATED",
    aiRunId: aiRun.id,
    promptVersion: PROMPT_VERSION,
    questions,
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