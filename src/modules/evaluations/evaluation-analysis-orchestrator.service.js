import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  prepareSynthesisInputSnapshot,
  synthesisAuditCapturedAt,
} from "./evaluation-synthesis-input-snapshot.service.js";
import { runEvaluationAnalysisAgent } from "./evaluation-analysis-agents.service.js";
import {
  publishEvaluationResult,
  upsertDraftEvaluationResult,
} from "./evaluation-result.service.js";
import { mapAgentReport } from "./evaluation.serialization.js";
import {
  deliverFinalEvaluationAnalysisFailureToChat,
  deliverFinalEvaluationAnalysisToChat,
} from "./evaluation-final-result-chat.service.js";
import { getEvaluationResultForAssignment } from "./evaluation-result.service.js";

/** تحلیل نهایی: یک فراخوانی AI (SYNTHESIS_REPORT) برای همهٔ روش‌های ارزیابی. */
export const runAssignmentAnalysisPipeline = async (
  prisma,
  { companyId, assignmentId, userId, forceRetry = false, env, fetchImpl },
) => {
  const inputSnapshot = await prepareSynthesisInputSnapshot(prisma, {
    companyId,
    assignmentId,
  });

  const synthesis = await runEvaluationAnalysisAgent(prisma, {
    companyId,
    assignmentId,
    kind: "SYNTHESIS_REPORT",
    inputSnapshot,
    priorReports: {},
    userId,
    forceRetry,
    env,
    fetchImpl,
  });

  const draftSnapshot = {
    inputCapturedAt: synthesisAuditCapturedAt(inputSnapshot),
    reviews: {},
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
        mode: "SINGLE_SYNTHESIS",
      },
    });
  });

  return {
    assignmentId,
    resultId: result.id,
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
  setImmediate(async () => {
    try {
      await runAndPublishAssignmentAnalysis(prisma, params);
      await deliverFinalEvaluationAnalysisToChat(prisma, {
        companyId: params.companyId,
        assignmentId: params.assignmentId,
        userId: params.userId,
        conversationId: params.conversationId,
        humanMessageId: params.humanMessageId ?? null,
      });
    } catch {
      try {
        await deliverFinalEvaluationAnalysisFailureToChat(prisma, {
          companyId: params.companyId,
          assignmentId: params.assignmentId,
          userId: params.userId,
          conversationId: params.conversationId,
          humanMessageId: params.humanMessageId ?? null,
        });
      } catch {
        // Submit already succeeded; chat delivery is best-effort.
      }
    }
  });
};

/** تحلیل مجدد + انتشار + به‌روزرسانی پیام چت (جایگزینی پیام خطا در صورت موفقیت). */
export const retryFinalEvaluationAnalysisAndChat = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    conversationId,
    humanMessageId = null,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  try {
    await runAndPublishAssignmentAnalysis(prisma, {
      companyId,
      assignmentId,
      userId,
      forceRetry: true,
      env,
      fetchImpl,
    });
    const row = await deliverFinalEvaluationAnalysisToChat(prisma, {
      companyId,
      assignmentId,
      userId,
      conversationId,
      humanMessageId,
    });
    return { phase: "delivered", messageId: row?.id ?? null };
  } catch {
    const row = await deliverFinalEvaluationAnalysisFailureToChat(prisma, {
      companyId,
      assignmentId,
      userId,
      conversationId,
      humanMessageId,
    });
    return { phase: "failure_notified", messageId: row?.id ?? null };
  }
};

/** همان pipeline تحلیل + چت برای همهٔ روش‌ها (جایگزین مسیر جداگانه TOP_DOWN). */
export const scheduleFinalEvaluationAnalysisAndPublish = scheduleAssignmentAnalysisPipeline;

/** اگر نتیجه منتشر شده ولی پیام چت نیامده (مثلاً پس از باگ قدیمی)، یک‌بار تحویل می‌دهد. */
export const ensureFinalEvaluationAnalysisChatDelivered = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const published = await getEvaluationResultForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (published?.status === "PUBLISHED") {
    const row = await deliverFinalEvaluationAnalysisToChat(prisma, {
      companyId,
      assignmentId,
      userId,
    });
    return { phase: "delivered", messageId: row?.id ?? null };
  }

  const submittedForm = await prisma.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId, status: "SUBMITTED" },
    select: { id: true },
  });
  if (!submittedForm) {
    return { phase: "no_submitted_form" };
  }

  const agents = await getAssignmentAnalysisStatus(prisma, {
    companyId,
    assignmentId,
  });
  const synthesis = agents.agents?.SYNTHESIS_REPORT;
  if (synthesis?.status === "FAILED") {
    const row = await deliverFinalEvaluationAnalysisFailureToChat(prisma, {
      companyId,
      assignmentId,
      userId,
    });
    return { phase: "failure_notified", messageId: row?.id ?? null };
  }

  return { phase: "pending" };
};

export const getAssignmentAnalysisStatus = async (prisma, { companyId, assignmentId }) => {
  const runs = await prisma.evaluationAiRun.findMany({
    where: {
      companyId,
      assignmentId,
      kind: "SYNTHESIS_REPORT",
    },
    orderBy: { createdAt: "desc" },
    take: 1,
    include: { agentReport: true },
  });

  const latest = runs[0] ?? null;
  const synthesis = latest
    ? {
        aiRunId: latest.id,
        status: latest.status,
        error: latest.error,
        hasReport: Boolean(latest.agentReport),
        createdAt: latest.createdAt,
      }
    : null;

  return {
    assignmentId,
    mode: "SINGLE_SYNTHESIS",
    agents: {
      SYNTHESIS_REPORT: synthesis,
    },
  };
};

export const listAssignmentAgentReports = async (prisma, { companyId, assignmentId }) => {
  const rows = await prisma.evaluationAgentReport.findMany({
    where: {
      companyId,
      assignmentId,
      agentKind: "SYNTHESIS_REPORT",
    },
    orderBy: { createdAt: "desc" },
    include: {
      aiRun: { select: { id: true, status: true, kind: true, error: true } },
    },
  });
  return rows.map(mapAgentReport);
};