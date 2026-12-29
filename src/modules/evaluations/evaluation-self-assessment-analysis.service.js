import { createError } from "../../errors/error.js";
import { generateDomainStructuredOutput } from "../ai-core/domain-structured-generate.service.js";
import { buildSelfAssessmentAnalysisUserPayload } from "./evaluation-self-assessment-analysis-user-payload.service.js";
import { expandFormSnapshotResponses } from "./evaluation-rating-scale-response.js";
import { mapEvaluationProviderError } from "./evaluation-ai-provider-errors.js";

const STRUCTURED_OUTPUT_NAME = "submit_self_assessment_analysis";
const PROMPT_VERSION = "evaluation-self-assessment-analysis-v2";
const REQUEST_TIMEOUT_MS = 90_000;
const MAX_OUTPUT_TOKENS = 4096;

export const SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE =
  "SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS";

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

const rowInclude = {
  formSnapshot: true,
  aiRun: { select: { id: true, status: true, kind: true } },
};

const lockSelfAssessmentRow = async (tx, { companyId, assignmentId, selfAssessmentId }) => {
  await tx.$executeRaw`
    SELECT id FROM evaluation_self_assessments
    WHERE id = ${selfAssessmentId}::uuid
      AND company_id = ${companyId}::uuid
      AND assignment_id = ${assignmentId}::uuid
    FOR UPDATE
  `;
  return tx.evaluationSelfAssessment.findFirst({
    where: { id: selfAssessmentId, companyId, assignmentId },
    include: { formSnapshot: true },
  });
};

const loadAnalysisAiRun = async (tx, { companyId, analysisAiRunId }) => {
  if (!analysisAiRunId) {
    return null;
  }
  return tx.evaluationAiRun.findFirst({
    where: { id: analysisAiRunId, companyId },
  });
};

/**
 * @returns {{ type: 'done', row } | { type: 'in_progress', row } | { type: 'acquired', row, aiRun }}
 */
const acquireAnalysisExecutionSlot = async (
  prisma,
  { companyId, assignmentId, selfAssessmentId, userId },
) =>
  prisma.$transaction(async (tx) => {
    const row = await lockSelfAssessmentRow(tx, {
      companyId,
      assignmentId,
      selfAssessmentId,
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
      return { type: "done", row };
    }

    const existingRun = await loadAnalysisAiRun(tx, {
      companyId,
      analysisAiRunId: row.analysisAiRunId,
    });
    if (existingRun?.status === "RUNNING") {
      return { type: "in_progress", row };
    }

    if (
      existingRun?.status === "COMPLETED" &&
      existingRun.output &&
      typeof existingRun.output === "object"
    ) {
      const repaired = await tx.evaluationSelfAssessment.update({
        where: { id: row.id },
        data: {
          status: "ANALYZED",
          analysisOutput: existingRun.output,
          analysisError: null,
        },
        include: rowInclude,
      });
      return { type: "done", row: repaired };
    }

    const schema = row.formSnapshot?.schema ?? {};
    const responses = expandFormSnapshotResponses(
      schema,
      row.submittedResponsesSnapshot ?? row.responses ?? {},
    );
    const capturedAt = new Date().toISOString();
    const analysisUserPayload = buildSelfAssessmentAnalysisUserPayload(
      schema,
      responses,
    );
    const inputSnapshot = {
      audit: {
        assignmentId,
        selfAssessmentId: row.id,
        submittedAt: row.submittedAt?.toISOString?.() ?? null,
        formTitle: schema.title ?? null,
        questions: schema.questions ?? [],
        responses,
        capturedAt,
      },
      analysisUserPayload,
    };

    const aiRun = await tx.evaluationAiRun.create({
      data: {
        companyId,
        assignmentId,
        kind: "SELF_ASSESSMENT_ANALYSIS",
        status: "RUNNING",
        inputSnapshot,
        promptVersion: PROMPT_VERSION,
        requestedById: userId ?? null,
      },
    });

    const updated = await tx.evaluationSelfAssessment.update({
      where: { id: row.id },
      data: {
        analysisAiRunId: aiRun.id,
        analysisError: null,
      },
      include: { formSnapshot: true },
    });

    return {
      type: "acquired",
      row: updated,
      aiRun,
      inputSnapshot,
      analysisUserPayload,
    };
  });

export const runSelfAssessmentAnalysis = async (
  prisma,
  {
    companyId,
    assignmentId,
    selfAssessmentId,
    userId,
    env = process.env,
    fetchImpl = globalThis.fetch,
    inProgressPolicy = "throw",
  },
) => {
  const slot = await acquireAnalysisExecutionSlot(prisma, {
    companyId,
    assignmentId,
    selfAssessmentId,
    userId,
  });

  if (slot.type === "done") {
    return prisma.evaluationSelfAssessment.findFirst({
      where: { id: selfAssessmentId, companyId, assignmentId },
      include: rowInclude,
    });
  }

  if (slot.type === "in_progress") {
    if (inProgressPolicy === "skip") {
      return prisma.evaluationSelfAssessment.findFirst({
        where: { id: selfAssessmentId, companyId, assignmentId },
        include: rowInclude,
      });
    }
    throw createError(
      "تحلیل خودارزیابی در حال انجام است",
      409,
      SELF_ASSESSMENT_ANALYSIS_IN_PROGRESS_CODE,
    );
  }

  const { row, aiRun, analysisUserPayload } = slot;

  try {
    const providerResult = await generateDomainStructuredOutput({
      env,
      fetchImpl,
      timeoutMs: REQUEST_TIMEOUT_MS,
      systemPrompt: `You analyze a submitted employee self-assessment for a 360 evaluation INITIAL phase.
Use only the provided formTitle, sections (goals, scale options, and selection), and supplementaryNote. All output text in Persian (Farsi).
Return only via ${STRUCTURED_OUTPUT_NAME}.`,
      messages: [
        {
          role: "user",
          content: JSON.stringify(analysisUserPayload, null, 2),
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
      include: rowInclude,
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