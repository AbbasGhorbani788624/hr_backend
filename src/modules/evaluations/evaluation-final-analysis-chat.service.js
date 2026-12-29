import { createError } from "../../errors/error.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";
import { runAndPublishAssignmentAnalysis } from "./evaluation-analysis-orchestrator.service.js";
import { buildTopDownFinalAnalysisFailureChatPayload } from "./evaluation-top-down-final-result.service.js";
import { getEvaluationResultForAssignment } from "./evaluation-result.service.js";
import {
  buildFinalAnalysisChatPayloadFromPublishedResult,
  decorateFinalAnalysisChatContent,
} from "./evaluation-final-result-chat.service.js";

/**
 * پس از ارسال فرم نهایی از چت: تحلیل + انتشار + آماده‌سازی payload پیام AI.
 */
export const runFinalEvaluationAnalysisPublishForChat = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    conversationId,
    humanMessageId,
    env = process.env,
    fetchImpl = globalThis.fetch,
    forceRetry = false,
  },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });

  const existingPublished = await getEvaluationResultForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (existingPublished?.status === "PUBLISHED") {
    const payload = await buildFinalAnalysisChatPayloadFromPublishedResult(
      prisma,
      { companyId, assignmentId },
    );
    return payload ?? { content: "نتیجه ارزیابی نهایی قبلاً منتشر شده است.", responseBlocks: null };
  }

  try {
    await runAndPublishAssignmentAnalysis(prisma, {
      companyId,
      assignmentId,
      userId,
      forceRetry,
      env,
      fetchImpl,
    });

    const payload = await buildFinalAnalysisChatPayloadFromPublishedResult(
      prisma,
      { companyId, assignmentId },
    );
    if (!payload) {
      throw createError("گزارش تحلیل آماده نیست", 502, "EVALUATION_SYNTHESIS_MISSING");
    }
    return {
      ...payload,
      content: decorateFinalAnalysisChatContent(payload.content),
    };
  } catch {
    const failure = buildTopDownFinalAnalysisFailureChatPayload();
    return {
      ...failure,
      content: decorateFinalAnalysisChatContent(
        [
          "ارزیابی نهایی ثبت شد، اما تحلیل و انتشار نتیجه در این لحظه انجام نشد.",
          "",
          failure.content,
        ].join("\n"),
        { includePublishedFooter: false },
      ),
    };
  }
};