import { createError } from "../../errors/error.js";
import {
  generateWithProvider,
  ProviderAdapterError,
  resolveProviderAdapter,
} from "../ai-studio/provider-adapters/index.js";
import {
  buildAnalysisIdempotencyKey,
  hashAnalysisInput,
} from "./evaluation-analysis-idempotency.js";

const REQUEST_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_TOKENS = 6144;
const PROMPT_VERSION = "evaluation-analysis-agents-v1";

const findingSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "detail", "severity"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    detail: { type: "string", minLength: 1, maxLength: 4000 },
    severity: { type: "string", enum: ["low", "medium", "high"] },
  },
};

const reviewReportSchema = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "findings", "recommendations"],
  properties: {
    summary: { type: "string", minLength: 1, maxLength: 6000 },
    findings: { type: "array", maxItems: 12, items: findingSchema },
    recommendations: {
      type: "array",
      maxItems: 8,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
  },
};

const synthesisReportSchema = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "executiveSummary",
    "strengths",
    "developmentAreas",
    "goalAlignmentNarrative",
    "overallNarrative",
  ],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 300 },
    executiveSummary: { type: "string", minLength: 1, maxLength: 8000 },
    strengths: {
      type: "array",
      maxItems: 10,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
    developmentAreas: {
      type: "array",
      maxItems: 10,
      items: { type: "string", minLength: 1, maxLength: 2000 },
    },
    goalAlignmentNarrative: { type: "string", minLength: 1, maxLength: 6000 },
    overallNarrative: { type: "string", minLength: 1, maxLength: 8000 },
    reviewHighlights: {
      type: "object",
      additionalProperties: false,
      properties: {
        fairness: { type: "string", maxLength: 3000 },
        completeness: { type: "string", maxLength: 3000 },
        realism: { type: "string", maxLength: 3000 },
      },
    },
  },
};

const AGENT_CONFIG = {
  FAIRNESS_REVIEW: {
    structuredName: "fairness_review_report",
    description: "Fairness review of 360 evaluation evidence and final form.",
    systemPrompt:
      "You are a fairness reviewer for 360 evaluations. Assess balance, bias, and procedural fairness using ONLY provided data. Persian user-facing text. Do NOT change or invent submitted scores/answers. Output JSON report only.",
    schema: reviewReportSchema,
  },
  COMPLETENESS_REVIEW: {
    structuredName: "completeness_review_report",
    description: "Completeness review of goals, self-assessment, during phase, and final form.",
    systemPrompt:
      "You are a completeness reviewer. Identify gaps in documentation and missing perspectives. Persian text. Do NOT modify submitted responses.",
    schema: reviewReportSchema,
  },
  REALISM_REVIEW: {
    structuredName: "realism_review_report",
    description: "Realism review: are claims aligned with goals and evidence?",
    systemPrompt:
      "You are a realism reviewer. Judge whether claims are credible vs goals and evidence. Persian text. Do NOT alter submitted ratings.",
    schema: reviewReportSchema,
  },
  SYNTHESIS_REPORT: {
    structuredName: "synthesis_evaluation_report",
    description: "Synthesis report for HR and evaluatee-facing narrative.",
    systemPrompt:
      "You synthesize prior agent reviews and assignment data into a cohesive evaluation narrative suitable for HR. Persian text. Respect submitted final form answers; provide interpretation not replacement.",
    schema: synthesisReportSchema,
  },
};

const mapProviderError = (error) => {
  if (!(error instanceof ProviderAdapterError)) {
    return createError("تحلیل AI با خطا مواجه شد", 502, "EVALUATION_ANALYSIS_AI_ERROR");
  }
  if (error.kind === "configuration") {
    return createError(
      "سرویس هوش مصنوعی پیکربندی نشده است",
      503,
      "AI_SERVICE_NOT_CONFIGURED",
    );
  }
  return createError("سرویس AI در دسترس نیست", 502, "EVALUATION_ANALYSIS_AI_ERROR");
};

const isIdempotencyConflict = (error) => error?.code === "P2002";

export const runEvaluationAnalysisAgent = async (
  prisma,
  {
    companyId,
    assignmentId,
    kind,
    inputSnapshot,
    priorReports = {},
    userId,
    forceRetry = false,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const config = AGENT_CONFIG[kind];
  if (!config) {
    throw createError("نوع agent نامعتبر است", 422, "INVALID_ANALYSIS_AGENT");
  }

  const agentInput = {
    ...inputSnapshot,
    priorReports: kind === "SYNTHESIS_REPORT" ? priorReports : undefined,
  };
  const inputHash = hashAnalysisInput(agentInput);
  const idempotencyKey = buildAnalysisIdempotencyKey({
    assignmentId,
    kind,
    inputHash,
    promptVersion: PROMPT_VERSION,
  });

  let aiRun = await prisma.evaluationAiRun.findFirst({
    where: { companyId, idempotencyKey },
    include: { agentReport: true },
  });

  if (aiRun?.status === "COMPLETED" && aiRun.agentReport && !forceRetry) {
    return { aiRun, report: aiRun.agentReport, cached: true };
  }

  if (aiRun?.status === "RUNNING" && !forceRetry) {
    throw createError("تحلیل در حال اجراست", 409, "ANALYSIS_ALREADY_RUNNING");
  }

  if (!aiRun || forceRetry) {
    if (aiRun && forceRetry) {
      await prisma.evaluationAiRun.update({
        where: { id: aiRun.id },
        data: { status: "RUNNING", error: null, output: null },
      });
    } else {
      try {
        aiRun = await prisma.evaluationAiRun.create({
          data: {
            companyId,
            assignmentId,
            kind,
            status: "RUNNING",
            inputSnapshot: agentInput,
            promptVersion: PROMPT_VERSION,
            idempotencyKey,
            requestedById: userId,
          },
        });
      } catch (error) {
        if (isIdempotencyConflict(error)) {
          aiRun = await prisma.evaluationAiRun.findFirst({
            where: { companyId, idempotencyKey },
            include: { agentReport: true },
          });
          if (aiRun?.status === "COMPLETED" && aiRun.agentReport && !forceRetry) {
            return { aiRun, report: aiRun.agentReport, cached: true };
          }
        } else {
          throw error;
        }
      }
    }
  }

  const { adapter, config: providerConfig } = resolveProviderAdapter(env);

  let providerResult;
  try {
    providerResult = await generateWithProvider(
      adapter,
      providerConfig,
      {
        systemPrompt: config.systemPrompt,
        messages: [
          {
            role: "user",
            content: JSON.stringify(agentInput, null, 2),
          },
        ],
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        structuredOutput: {
          name: config.structuredName,
          description: config.description,
          inputSchema: config.schema,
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
  if (!structured?.summary && !structured?.executiveSummary) {
    await prisma.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: { status: "FAILED", error: "EMPTY_AI_OUTPUT" },
    });
    throw createError("خروجی تحلیل خالی بود", 502, "EVALUATION_ANALYSIS_EMPTY");
  }

  const completed = await prisma.$transaction(async (tx) => {
    const run = await tx.evaluationAiRun.update({
      where: { id: aiRun.id },
      data: {
        status: "COMPLETED",
        output: structured,
        model: providerConfig.model ?? null,
      },
    });

    const existingReport = await tx.evaluationAgentReport.findFirst({
      where: { companyId, aiRunId: run.id },
    });

    const report = existingReport
      ? await tx.evaluationAgentReport.update({
          where: { id: existingReport.id },
          data: { report: structured },
        })
      : await tx.evaluationAgentReport.create({
          data: {
            companyId,
            assignmentId,
            aiRunId: run.id,
            agentKind: kind,
            report: structured,
          },
        });

    return { run, report };
  });

  return { aiRun: completed.run, report: completed.report, cached: false };
};