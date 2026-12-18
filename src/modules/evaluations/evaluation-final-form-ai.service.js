import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import { markEvaluationAiRunCompleted, markEvaluationAiRunFailed } from "./evaluation-ai-run.helpers.js";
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
      description: "Final evaluation form for TOP_DOWN evaluatee.",
      inputSchema: formJsonSchema,
    },
  });

  const structured = providerResult?.structuredOutput;
  if (!structured?.questions?.length) {
    await markEvaluationAiRunFailed(prisma, aiRun.id, new Error("EMPTY_AI_OUTPUT"));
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