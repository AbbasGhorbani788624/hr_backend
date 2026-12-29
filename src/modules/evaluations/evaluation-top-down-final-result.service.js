import { createError } from "../../errors/error.js";
import { writeAuditLog } from "../audit-log/audit-log.writer.js";
import {
  prepareSynthesisInputSnapshot,
  synthesisAuditCapturedAt,
} from "./evaluation-synthesis-input-snapshot.service.js";
import { runEvaluationAnalysisAgent } from "./evaluation-analysis-agents.service.js";
import {
  getEvaluationResultForAssignment,
  publishEvaluationResult,
  upsertDraftEvaluationResult,
} from "./evaluation-result.service.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";
import { buildFinalGoalEvaluationGenerativePayload } from "./evaluation-goal-analysis-ui.service.js";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "./evaluation-assignment-ai-provider-error-copy.js";
import { deliverFinalEvaluationAnalysisToChat } from "./evaluation-final-result-chat.service.js";

const formatSynthesisReportForChat = (report) => {
  const title = report?.title ?? "نتیجه ارزیابی نهایی";
  const lines = [
    `## ${title}`,
    "",
    report?.executiveSummary ?? "",
    "",
  ];
  if (Array.isArray(report?.strengths) && report.strengths.length) {
    lines.push("### نقاط قوت", ...report.strengths.map((s) => `- ${s}`), "");
  }
  if (Array.isArray(report?.developmentAreas) && report.developmentAreas.length) {
    lines.push(
      "### زمینه‌های توسعه",
      ...report.developmentAreas.map((s) => `- ${s}`),
      "",
    );
  }
  if (report?.goalAlignmentNarrative) {
    lines.push("### هم‌راستایی با اهداف", report.goalAlignmentNarrative, "");
  }
  if (report?.overallNarrative) {
    lines.push("### جمع‌بندی", report.overallNarrative, "");
  }
  lines.push(
    "",
    "این تحلیل به‌عنوان نتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد.",
  );
  return lines.join("\n").trim();
};

const buildChatPayloadFromReport = (report, { schema, responses } = {}) => {
  const generative = buildFinalGoalEvaluationGenerativePayload({
    report,
    schema,
    responses,
  });
  if (generative.responseBlocks) {
    return generative;
  }
  const content = formatSynthesisReportForChat(report);
  return { content, responseBlocks: null };
};

/**
 * Single synthesis + auto-publish after TOP_DOWN final form submit.
 * Idempotent when result is already PUBLISHED with the same draft.
 */
export const runTopDownFinalEvaluationSynthesisAndPublish = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  if (assignment.relationship !== "TOP_DOWN") {
    throw createError(
      "انتشار خودکار نتیجه فقط برای ارزیابی ارزیابی توسط مدیر است",
      422,
      "TOP_DOWN_REQUIRED",
    );
  }

  const finalFormRow = await prisma.evaluationFormResponse.findFirst({
    where: { companyId, assignmentId },
    include: { formSnapshot: true },
  });

  const existing = await getEvaluationResultForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (existing?.status === "PUBLISHED" && existing.publishedSnapshot) {
    const report = {
      title: existing.publishedSnapshot.title,
      executiveSummary: existing.publishedSnapshot.executiveSummary,
      strengths: existing.publishedSnapshot.strengths ?? [],
      developmentAreas: existing.publishedSnapshot.developmentAreas ?? [],
      goalAlignmentNarrative: existing.publishedSnapshot.goalAlignmentNarrative,
      overallNarrative: existing.publishedSnapshot.overallNarrative,
    };
    return {
      ...buildChatPayloadFromReport(report, {
        schema: finalFormRow?.formSnapshot?.schema,
        responses:
          finalFormRow?.submittedResponsesSnapshot ?? finalFormRow?.responses,
      }),
      alreadyPublished: true,
    };
  }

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
    forceRetry: false,
    env,
    fetchImpl,
  });

  const report = synthesis.report?.report ?? synthesis.report;
  if (!report?.executiveSummary && !report?.summary) {
    throw createError("گزارش تحلیل آماده نیست", 502, "EVALUATION_SYNTHESIS_MISSING");
  }

  const draftSnapshot = {
    inputCapturedAt: synthesisAuditCapturedAt(inputSnapshot),
    reviews: {},
    synthesis: {
      aiRunId: synthesis.aiRun.id,
      report,
      cached: synthesis.cached,
    },
  };

  await upsertDraftEvaluationResult(prisma, {
    companyId,
    assignmentId,
    draftSnapshot,
    synthesisAiRunId: synthesis.aiRun.id,
    userId,
  });

  await publishEvaluationResult(prisma, {
    companyId,
    assignmentId,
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
        mode: "TOP_DOWN_AUTO_PUBLISH",
        synthesisAiRunId: synthesis.aiRun.id,
      },
    });
  });

  return {
    ...buildChatPayloadFromReport(report, {
      schema: finalFormRow?.formSnapshot?.schema,
      responses:
        finalFormRow?.submittedResponsesSnapshot ?? finalFormRow?.responses,
    }),
    alreadyPublished: false,
  };
};

export { scheduleFinalEvaluationAnalysisAndPublish as scheduleTopDownFinalEvaluationSynthesisAndPublish } from "./evaluation-analysis-orchestrator.service.js";

export const buildTopDownFinalAnalysisFailureChatPayload = () => ({
  content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
  responseBlocks: null,
});