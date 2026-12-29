import { randomUUID } from "node:crypto";
import { getOrCreateSharedAssignmentAiConversation } from "./evaluation-assignment-ai-conversation.service.js";
import { getEvaluationResultForAssignment } from "./evaluation-result.service.js";
import { buildFinalGoalEvaluationGenerativePayload } from "./evaluation-goal-analysis-ui.service.js";
import { getFinalFormForAssignment } from "./evaluation-final-form.service.js";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "./evaluation-assignment-ai-provider-error-copy.js";

const FINAL_ANALYSIS_CHAT_MARKER = "تحلیل نهایی ارزیابی";
const PUBLISHED_RESULT_FOOTER =
  "این تحلیل به‌عنوان نتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد.";

export const FINAL_EVALUATION_ANALYSIS_FAILURE_SIGNAL =
  "تحلیل و انتشار نتیجه در این لحظه انجام نشد";

export const isFinalEvaluationAnalysisFailureContent = (content) =>
  String(content ?? "").includes(FINAL_EVALUATION_ANALYSIS_FAILURE_SIGNAL);

export const stripMisleadingPublishedFooterFromFailure = (content) => {
  const raw = String(content ?? "");
  if (!isFinalEvaluationAnalysisFailureContent(raw)) {
    return raw;
  }
  return raw
    .split("\n")
    .filter((line) => !line.includes(PUBLISHED_RESULT_FOOTER))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

const shouldIncludePublishedFooter = (body, options = {}) => {
  if (options.includePublishedFooter === false) {
    return false;
  }
  if (options.includePublishedFooter === true) {
    return true;
  }
  return !isFinalEvaluationAnalysisFailureContent(body);
};

/** Front-end / polling تشخیص تحلیل نهایی در تایم‌لاین چت به این پیشوند متکی است. */
export const decorateFinalAnalysisChatContent = (body, options = {}) => {
  const trimmed = String(body ?? "").trim();
  const addFooter = shouldIncludePublishedFooter(trimmed, options);
  if (!trimmed) {
    return FINAL_ANALYSIS_CHAT_MARKER;
  }
  if (trimmed.startsWith(FINAL_ANALYSIS_CHAT_MARKER)) {
    if (!addFooter || trimmed.includes(PUBLISHED_RESULT_FOOTER)) {
      return trimmed;
    }
    return `${trimmed}\n\n${PUBLISHED_RESULT_FOOTER}`;
  }
  const withFooter =
    !addFooter || trimmed.includes(PUBLISHED_RESULT_FOOTER)
      ? trimmed
      : `${trimmed}\n\n${PUBLISHED_RESULT_FOOTER}`;
  return `${FINAL_ANALYSIS_CHAT_MARKER}\n\n${withFooter}`;
};

const findLatestFinalAnalysisChatMessage = async (
  prisma,
  { companyId, assignmentId, conversationId },
) =>
  prisma.evaluationAssignmentAiMessage.findFirst({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content: { startsWith: FINAL_ANALYSIS_CHAT_MARKER },
    },
    orderBy: { createdAt: "desc" },
  });

const resolveFinalFormSubmitHumanMessageId = async (
  prisma,
  { companyId, assignmentId, conversationId, humanMessageId },
) => {
  if (humanMessageId) {
    return humanMessageId;
  }
  const priorAnalysis = await findLatestFinalAnalysisChatMessage(prisma, {
    companyId,
    assignmentId,
    conversationId,
  });
  const human = await prisma.evaluationAssignmentAiMessage.findFirst({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: "EVALUATOR",
      ...(priorAnalysis?.createdAt
        ? { createdAt: { lt: priorAnalysis.createdAt } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
  });
  return human?.id ?? null;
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

  const existing = await findLatestFinalAnalysisChatMessage(prisma, {
    companyId,
    assignmentId,
    conversationId,
  });
  const content = decorateFinalAnalysisChatContent(
    payload.content ?? FINAL_ANALYSIS_CHAT_MARKER,
    { includePublishedFooter: true },
  );

  if (existing) {
    if (isFinalEvaluationAnalysisFailureContent(existing.content)) {
      return prisma.evaluationAssignmentAiMessage.update({
        where: { id: existing.id },
        data: {
          content,
          responseBlocks: payload.responseBlocks ?? null,
          humanMessageId:
            humanMessageId ?? existing.humanMessageId ?? undefined,
        },
      });
    }
    return existing;
  }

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
  {
    companyId,
    assignmentId,
    userId,
    conversationId: conversationIdInput,
    humanMessageId: humanMessageIdInput = null,
  },
) => {
  const body = [
    "ارزیابی نهایی ثبت شد، اما تحلیل و انتشار نتیجه در این لحظه انجام نشد.",
    "",
    EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
  ].join("\n");
  const content = stripMisleadingPublishedFooterFromFailure(
    decorateFinalAnalysisChatContent(body, {
      includePublishedFooter: false,
    }),
  );

  let conversationId = conversationIdInput;
  if (!conversationId) {
    const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
      companyId,
      assignmentId,
      createdByUserId: userId,
    });
    conversationId = conversation.id;
  }

  const humanMessageId = await resolveFinalFormSubmitHumanMessageId(prisma, {
    companyId,
    assignmentId,
    conversationId,
    humanMessageId: humanMessageIdInput,
  });

  const existing = await findLatestFinalAnalysisChatMessage(prisma, {
    companyId,
    assignmentId,
    conversationId,
  });
  if (existing) {
    if (isFinalEvaluationAnalysisFailureContent(existing.content)) {
      if (existing.content !== content) {
        return prisma.evaluationAssignmentAiMessage.update({
          where: { id: existing.id },
          data: { content },
        });
      }
      return existing;
    }
    return existing;
  }

  return prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content,
      responseBlocks: null,
      humanMessageId,
    },
  });
};