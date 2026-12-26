import { randomUUID } from "node:crypto";
import { getOrCreateSharedAssignmentAiConversation } from "./evaluation-assignment-ai-conversation.service.js";
import { getEvaluationResultForAssignment } from "./evaluation-result.service.js";
import { buildFinalGoalEvaluationGenerativePayload } from "./evaluation-goal-analysis-ui.service.js";
import { getFinalFormForAssignment } from "./evaluation-final-form.service.js";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "./evaluation-assignment-ai-provider-error-copy.js";

const FINAL_ANALYSIS_CHAT_MARKER = "تحلیل نهایی ارزیابی";
const PUBLISHED_RESULT_FOOTER =
  "این تحلیل به‌عنوان نتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد.";

/** Front-end / polling تشخیص تحلیل نهایی در تایم‌لاین چت به این پیشوند متکی است. */
export const decorateFinalAnalysisChatContent = (body) => {
  const trimmed = String(body ?? "").trim();
  if (!trimmed) {
    return FINAL_ANALYSIS_CHAT_MARKER;
  }
  if (trimmed.startsWith(FINAL_ANALYSIS_CHAT_MARKER)) {
    return trimmed.includes(PUBLISHED_RESULT_FOOTER)
      ? trimmed
      : `${trimmed}\n\n${PUBLISHED_RESULT_FOOTER}`;
  }
  const withFooter = trimmed.includes(PUBLISHED_RESULT_FOOTER)
    ? trimmed
    : `${trimmed}\n\n${PUBLISHED_RESULT_FOOTER}`;
  return `${FINAL_ANALYSIS_CHAT_MARKER}\n\n${withFooter}`;
};

export const isFinalEvaluationAnalysisAiContent = (content) =>
  String(content ?? "")
    .trimStart()
    .startsWith(FINAL_ANALYSIS_CHAT_MARKER) ||
  String(content ?? "").includes("نتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد");

export const buildFinalAnalysisChatPayloadFromPublishedResult = async (
  prisma,
  { companyId, assignmentId },
) => {
  const result = await getEvaluationResultForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (!result || result.status !== "PUBLISHED") {
    return null;
  }
  const snapshot = result.publishedSnapshot ?? result.draftSnapshot?.synthesis?.report;
  if (!snapshot) {
    return null;
  }

  const finalFormRow = await getFinalFormForAssignment(prisma, {
    companyId,
    assignmentId,
  });

  const report = {
    title: snapshot.title ?? "نتیجه ارزیابی نهایی",
    executiveSummary: snapshot.executiveSummary ?? "",
    strengths: snapshot.strengths ?? [],
    developmentAreas: snapshot.developmentAreas ?? [],
    goalAlignmentNarrative: snapshot.goalAlignmentNarrative ?? "",
    overallNarrative: snapshot.overallNarrative ?? "",
  };

  const generative = buildFinalGoalEvaluationGenerativePayload({
    report,
    schema: finalFormRow?.formSchema,
    responses: finalFormRow?.responses,
  });
  if (generative.responseBlocks) {
    return {
      ...generative,
      content: decorateFinalAnalysisChatContent(generative.content),
    };
  }

  const lines = [
    `## ${report.title}`,
    "",
    report.executiveSummary,
  ];
  return {
    content: decorateFinalAnalysisChatContent(lines.join("\n").trim()),
    responseBlocks: null,
  };
};

/**
 * یک پیام تحلیل نهایی در مکالمه مشترک (بدون تکرار در صورت وجود).
 */
export const deliverFinalEvaluationAnalysisToChat = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    conversationId: conversationIdInput,
    humanMessageId = null,
  },
) => {
  const payload = await buildFinalAnalysisChatPayloadFromPublishedResult(prisma, {
    companyId,
    assignmentId,
  });
  if (!payload?.content && !payload?.responseBlocks) {
    return null;
  }

  let conversationId = conversationIdInput;
  if (!conversationId) {
    const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
      companyId,
      assignmentId,
      createdByUserId: userId,
    });
    conversationId = conversation.id;
  }

  const existing = await prisma.evaluationAssignmentAiMessage.findFirst({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      OR: [
        { content: { startsWith: FINAL_ANALYSIS_CHAT_MARKER } },
        {
          content: {
            contains: "نتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد",
          },
        },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return existing;
  }

  const content = decorateFinalAnalysisChatContent(
    payload.content ?? FINAL_ANALYSIS_CHAT_MARKER,
  );

  return prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content,
      responseBlocks: payload.responseBlocks ?? null,
      humanMessageId,
    },
  });
};

/** وقتی pipeline تحلیل بعد از ارسال فرم نهایی (غیر TOP_DOWN) شکست می‌خورد. */
export const deliverFinalEvaluationAnalysisFailureToChat = async (
  prisma,
  { companyId, assignmentId, userId, conversationId: conversationIdInput },
) => {
  const body = [
    "ارزیابی نهایی ثبت شد، اما تحلیل و انتشار نتیجه در این لحظه انجام نشد.",
    "",
    EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
  ].join("\n");
  const payload = {
    content: decorateFinalAnalysisChatContent(body),
    responseBlocks: null,
  };

  let conversationId = conversationIdInput;
  if (!conversationId) {
    const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
      companyId,
      assignmentId,
      createdByUserId: userId,
    });
    conversationId = conversation.id;
  }

  const existing = await prisma.evaluationAssignmentAiMessage.findFirst({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      OR: [
        { content: { startsWith: FINAL_ANALYSIS_CHAT_MARKER } },
        {
          content: {
            contains: "نتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد",
          },
        },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) {
    return existing;
  }

  return prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content: payload.content,
      responseBlocks: null,
      humanMessageId: null,
    },
  });
};