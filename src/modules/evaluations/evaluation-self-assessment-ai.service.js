import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import { markEvaluationAiRunCompleted, markEvaluationAiRunFailed } from "./evaluation-ai-run.helpers.js";
import { validateQuestionConfig } from "./evaluation-form-question.validation.js";
import {
  assertSelfAssessmentFormAiContextShape,
  buildSelfAssessmentFormAiContext,
} from "./evaluation-self-assessment-form-ai-context.service.js";

const STRUCTURED_OUTPUT_NAME = "submit_self_assessment_form";
const PROMPT_VERSION = "evaluation-self-assessment-v2";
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

  const systemPrompt = `You design an initial self-assessment form (خودارزیابی اولیه) for a 360 evaluation.
You receive a single JSON context object. subjectRole is always EVALUATEE: the self-assessment is about that person only.
Use lockedGoals, org (work unit, position title, job title), and evaluateeNote when present.
If evaluateeNote is null, still produce 4-8 varied questions (text, rating scale, yes/no, choices) aligned with the goals.
messageSenderRole identifies who requested generation; do not confuse the sender with the subject.
All user-facing form text in Persian. Return only via ${STRUCTURED_OUTPUT_NAME}.`;

  const userMessage = JSON.stringify(inputSnapshot, null, 2);

  const providerResult = await generateEvaluationDomainStructuredOutput({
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
      description: "Self-assessment form definition for evaluatee.",
      inputSchema: formJsonSchema,
    },
  });

  const structured = providerResult?.structuredOutput;
  if (!structured?.questions?.length) {
    await markEvaluationAiRunFailed(prisma, aiRun.id, new Error("EMPTY_AI_OUTPUT"));
    throw createError("مدل فرم خودارزیابی برنگرداند", 502, "SELF_ASSESSMENT_AI_EMPTY");
  }

  const questions = normalizeAiQuestions(structured.questions);
  const frozenSchema = {
    title: String(structured.title ?? "خودارزیابی اولیه").trim(),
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