import { createError } from "../../errors/error.js";
import { generateDomainStructuredOutput } from "../ai-core/domain-structured-generate.service.js";
import { mapEvaluationProviderError } from "./evaluation-ai-provider-errors.js";

const STRUCTURED_OUTPUT_NAME = "submit_self_assessment_analysis";
const PROMPT_VERSION = "evaluation-self-assessment-analysis-v1";
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 4096;

const analysisJsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "strengths", "growthAreas", "goalAlignmentNotes"],
  properties: {
    summary: { type: "string", minLength: 1, maxLength: 8000 },
    strengths: {
      type: "array",
      minItems: 1,
      maxItems: 8,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
    growthAreas: {
      type: "array",
      minItems: 1,
      maxItems: 8,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
    goalAlignmentNotes: { type: "string", minLength: 1, maxLength: 4000 },
  },
};

export const runSelfAssessmentAnalysis = async (
  prisma,
  {
    companyId,
    assignmentId,
    selfAssessmentId,
    userId,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const row = await prisma.evaluationSelfAssessment.findFirst({
    where: { id: selfAssessmentId, companyId, assignmentId },
    include: { formSnapshot: true },
  });
  if (!row) {
    throw createError("خودارزیابی یافت نشد", 404, "SELF_ASSESSMENT_NOT_FOUND");
  }
  if (row.status !== "SUBMITTED" && row.status !== "ANALYZED") {
    throw createError(
      "تحلیل فقط پس از ارسال فرم مجاز است",
      409,
      "SELF_ASSESSMENT_NOT_SUBMITTED",
    );
  }
  if (row.status === "ANALYZED" && row.analysisOutput) {
    return row;
  }

  const responses = row.submittedResponsesSnapshot ?? row.responses ?? {};
  const schema = row.formSnapshot?.schema ?? {};
  const inputSnapshot = {
    assignmentId,
    selfAssessmentId: row.id,
    submittedAt: row.submittedAt?.toISOString?.() ?? null,
    formTitle: schema.title ?? null,
    questions: schema.questions ?? [],
    responses,
    capturedAt: new Date().toISOString(),
  };

  const aiRun = await prisma.evaluationAiRun.create({
    data: {
      companyId,
      assignmentId,
      kind: "SELF_ASSESSMENT_ANALYSIS",
      status: "RUNNING",
      inputSnapshot,
      promptVersion: PROMPT_VERSION,
      requestedById: userId,
    },
  });

  await prisma.evaluationSelfAssessment.update({
    where: { id: row.id },
    data: {
      analysisAiRunId: aiRun.id,
      analysisError: null,
    },
  });

  try {
    const providerResult = await generateDomainStructuredOutput({
      env,
      fetchImpl,
      timeoutMs: REQUEST_TIMEOUT_MS,
      systemPrompt: `You analyze a submitted employee self-assessment for a 360 evaluation INITIAL phase.
Use only the provided questions and answers. All output text in Persian (Farsi).
Return only via ${STRUCTURED_OUTPUT_NAME}.`,
      messages: [
        {
          role: "user",
          content: JSON.stringify(inputSnapshot, null, 2),
        },
      ],
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      structuredOutput: {
        name: STRUCTURED_OUTPUT_NAME,
        description: "Persian analysis of submitted self-assessment answers.",
        inputSchema: analysisJsonSchema,
      },
    });

    const structured = providerResult?.structuredOutput;
    if (!structured?.summary) {
      throw new Error("EMPTY_ANALYSIS_OUTPUT");
    }

    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: {
        status: "COMPLETED",
        output: structured,
        model: providerResult.providerModel ?? providerResult.model ?? null,
      },
    });

    return prisma.evaluationSelfAssessment.update({
      where: { id: row.id },
      data: {
        status: "ANALYZED",
        analysisOutput: structured,
        analysisError: null,
      },
      include: {
        formSnapshot: true,
        aiRun: { select: { id: true, status: true, kind: true } },
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "AI_ERROR";
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "FAILED", error: message },
    });
    await prisma.evaluationSelfAssessment.update({
      where: { id: row.id },
      data: {
        analysisError: message,
        status: "SUBMITTED",
      },
    });
    throw mapEvaluationProviderError(error, "selfAssessmentAnalysis");
  }
};