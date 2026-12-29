import { createError } from "../../errors/error.js";
import { generateEvaluationDomainStructuredOutput } from "./evaluation-domain-ai-generate.service.js";
import { markEvaluationAiRunFailed } from "./evaluation-ai-run.helpers.js";
import {
  buildAnalysisIdempotencyKey,
  hashAnalysisInput,
} from "./evaluation-analysis-idempotency.js";

const REQUEST_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_TOKENS = 6144;
const PROMPT_VERSION = "evaluation-analysis-agents-v5-compact-all-relationships";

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
      "You are a fairness reviewer for 360 evaluations. Assess balance, bias, and procedural fairness using ONLY provided data. Interpret finalForm.questions by matching each question's text, type, config, options, and answer. These questions come from the immutable assignment snapshot; never infer or fetch a live template. Persian user-facing text. Do NOT change or invent submitted scores/answers. Output JSON report only.",
    schema: reviewReportSchema,
  },
  COMPLETENESS_REVIEW: {
    structuredName: "completeness_review_report",
    description: "Completeness review of goals, self-assessment, during phase, and final form.",
    systemPrompt:
      "You are a completeness reviewer. Identify gaps in documentation and missing perspectives. Interpret finalForm.questions using each question's snapshot text, type, required flag, config, options, and answer. These are frozen for this assignment; never infer or fetch a live template. Persian text. Do NOT modify submitted responses.",
    schema: reviewReportSchema,
  },
  REALISM_REVIEW: {
    structuredName: "realism_review_report",
    description: "Realism review: are claims aligned with goals and evidence?",
    systemPrompt:
      "You are a realism reviewer. Judge whether claims are credible vs goals and evidence. Interpret finalForm.questions from the immutable assignment snapshot and match each answer to its question text and config. Never infer or fetch a live template. Persian text. Do NOT alter submitted ratings.",
    schema: reviewReportSchema,
  },
  SYNTHESIS_REPORT: {
    structuredName: "synthesis_evaluation_report",
    description: "Single-pass final evaluation analysis for HR and evaluatee.",
    systemPrompt:
      "You produce the complete final evaluation analysis in ONE pass (no separate sub-agents). Internally consider fairness, completeness, and realism of goals, self-assessment, during-phase notes, evidence, and the submitted final form—but output one cohesive Persian narrative suitable for HR and the evaluatee. Use finalForm.questions to interpret each answer against the immutable assignment snapshot; never infer or fetch a live template. Do NOT change or invent submitted scores/answers. Populate reviewHighlights.fairness, reviewHighlights.completeness, and reviewHighlights.realism with brief Persian bullets when helpful. Respect all relationship types (TOP_DOWN, BOTTOM_UP, PEER, etc.).",
    compactSynthesisSystemPrompt:
      "You produce the complete final evaluation analysis in ONE pass for any 360 relationship (TOP_DOWN, PEER, BOTTOM_UP, etc.). Use ONLY: evaluateeSelfAssessment (INITIAL AI analysis + goal-aligned self-assessment form with sections), conversation (initial, during, final chat and during-phase published notes), and evaluatorFinalAssessment. If evaluatorFinalAssessment has sections, it is goal-derived (TOP_DOWN): use goal ratings and supplementaryNote. If it has questions, it is an admin cycle template: each item has type, text (question wording), config from the frozen snapshot, and answer (TEXT string, RATING_SCALE score object, choice value/label, etc.)—interpret answers using config, not goal sections. Compare self-assessment goals vs evaluator goal ratings only when both use sections. In conversation.final, evaluatee chat messages are excluded by design. All output text in Persian (Farsi). Do NOT invent scores, messages, or goals. Populate reviewHighlights when helpful. Return structured output only.",
    schema: synthesisReportSchema,
  },
};

const isCompactSynthesisInput = (kind, inputSnapshot) =>
  kind === "SYNTHESIS_REPORT" && Boolean(inputSnapshot?.synthesisUserPayload);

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

  const compactSynthesis = isCompactSynthesisInput(kind, inputSnapshot);
  const agentInput = compactSynthesis
    ? {
        audit: inputSnapshot.audit,
        synthesisUserPayload: inputSnapshot.synthesisUserPayload,
        priorReports: priorReports ?? {},
      }
  : {
        ...inputSnapshot,
        priorReports: kind === "SYNTHESIS_REPORT" ? priorReports : undefined,
      };
  const providerUserPayload = compactSynthesis
    ? inputSnapshot.synthesisUserPayload
    : agentInput;
  const inputHash = hashAnalysisInput(
    compactSynthesis
      ? { synthesisUserPayload: inputSnapshot.synthesisUserPayload }
      : agentInput,
  );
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

  const systemPrompt =
    compactSynthesis && config.compactSynthesisSystemPrompt
      ? config.compactSynthesisSystemPrompt
      : config.systemPrompt;

  const providerResult = await generateEvaluationDomainStructuredOutput({
    prisma,
    aiRunId: aiRun.id,
    errorProfile: "analysisAgents",
    env,
    fetchImpl,
    timeoutMs: REQUEST_TIMEOUT_MS,
    systemPrompt,
    messages: [
      {
        role: "user",
        content: JSON.stringify(providerUserPayload, null, 2),
      },
    ],
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    structuredOutput: {
      name: config.structuredName,
      description: config.description,
      inputSchema: config.schema,
    },
  });

  const providerConfig = { model: providerResult.providerModel ?? providerResult.model };

  const structured = providerResult?.structuredOutput;
  if (!structured?.summary && !structured?.executiveSummary) {
    await markEvaluationAiRunFailed(prisma, aiRun.id, new Error("EMPTY_AI_OUTPUT"));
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