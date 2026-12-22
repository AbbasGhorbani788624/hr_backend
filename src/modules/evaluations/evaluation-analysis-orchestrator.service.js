import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import { buildEvaluationAnalysisInputSnapshot } from "./evaluation-analysis-context.service.js";
import { runEvaluationAnalysisAgent } from "./evaluation-analysis-agents.service.js";
import {
  publishEvaluationResult,
  upsertDraftEvaluationResult,
} from "./evaluation-result.service.js";
import { mapAgentReport } from "./evaluation.serialization.js";

const REVIEW_KINDS = ["FAIRNESS_REVIEW", "COMPLETENESS_REVIEW", "REALISM_REVIEW"];

export const runAssignmentAnalysisPipeline = async (
  prisma,
  { companyId, assignmentId, userId, forceRetry = false, env, fetchImpl },
) => {
  const inputSnapshot = await buildEvaluationAnalysisInputSnapshot(prisma, {
    companyId,
    assignmentId,
  });

  const reviewOutputs = {};

  for (const kind of REVIEW_KINDS) {
    const { aiRun, report, cached } = await runEvaluationAnalysisAgent(prisma, {
      companyId,
      assignmentId,
      kind,
      inputSnapshot,
      userId,
      forceRetry,
      env,
      fetchImpl,
    });
    reviewOutputs[kind] = { aiRunId: aiRun.id, report: report.report, cached };
  }

  const priorReports = {
    fairness: reviewOutputs.FAIRNESS_REVIEW.report,
    completeness: reviewOutputs.COMPLETENESS_REVIEW.report,
    realism: reviewOutputs.REALISM_REVIEW.report,
  };

  const synthesis = await runEvaluationAnalysisAgent(prisma, {
    companyId,
    assignmentId,
    kind: "SYNTHESIS_REPORT",
    inputSnapshot,
    priorReports,
    userId,
    forceRetry,
    env,
    fetchImpl,
  });

  const draftSnapshot = {
    inputCapturedAt: inputSnapshot.capturedAt,
    reviews: reviewOutputs,
    synthesis: {
      aiRunId: synthesis.aiRun.id,
      report: synthesis.report.report,
      cached: synthesis.cached,
    },
  };

  const result = await upsertDraftEvaluationResult(prisma, {
    companyId,
    assignmentId,
    draftSnapshot,
    synthesisAiRunId: synthesis.aiRun.id,
    userId,
  });

  await prisma.$transaction(async (tx) => {
    await writeAuditLog(tx, {
      companyId,
      userId,
      action: "EVALUATION_ANALYSIS_COMPLETED",
      entityType: "EVALUATION_ASSIGNMENT",
      entityId: assignmentId,
      newValues: {
        resultId: result.id,
        synthesisAiRunId: synthesis.aiRun.id,
      },
    });
  });

  return {
    assignmentId,
    resultId: result.id,
    reviews: reviewOutputs,
    synthesis: draftSnapshot.synthesis,
  };
};

export const runAndPublishAssignmentAnalysis = async (prisma, params) => {
  const pipeline = await runAssignmentAnalysisPipeline(prisma, params);
  const report = pipeline?.synthesis?.report;
  if (!report?.executiveSummary && !report?.summary) {
    throw new Error("EVALUATION_ANALYSIS_INCOMPLETE");
  }
  return publishEvaluationResult(prisma, {
    companyId: params.companyId,
    assignmentId: params.assignmentId,
    userId: params.userId,
  });
};

/** After final-form submit: publish into evaluatee workbench only when analysis succeeds. */
export const scheduleAssignmentAnalysisPipeline = (prisma, params) => {
  setImmediate(() => {
    runAndPublishAssignmentAnalysis(prisma, params).catch(() => {
      // Do not publish a partial/failed analysis.
    });
  });
};

export const getAssignmentAnalysisStatus = async (prisma, { companyId, assignmentId }) => {
  const runs = await prisma.evaluationAiRun.findMany({
    where: {
      companyId,
      assignmentId,
      kind: {
        in: [
          "FAIRNESS_REVIEW",
          "COMPLETENESS_REVIEW",
          "REALISM_REVIEW",
          "SYNTHESIS_REPORT",
        ],
      },
    },
    orderBy: { createdAt: "desc" },
    include: { agentReport: true },
  });

  const byKind = {};
  for (const kind of [...REVIEW_KINDS, "SYNTHESIS_REPORT"]) {
    const latest = runs.find((run) => run.kind === kind);
    byKind[kind] = latest
      ? {
          aiRunId: latest.id,
          status: latest.status,
          error: latest.error,
          hasReport: Boolean(latest.agentReport),
          createdAt: latest.createdAt,
        }
      : null;
  }

  return { assignmentId, agents: byKind };
};

export const listAssignmentAgentReports = async (prisma, { companyId, assignmentId }) => {
  const rows = await prisma.evaluationAgentReport.findMany({
    where: { companyId, assignmentId },
    orderBy: { createdAt: "desc" },
    include: {
      aiRun: { select: { id: true, status: true, kind: true, error: true } },
    },
  });
  return rows.map(mapAgentReport);
};