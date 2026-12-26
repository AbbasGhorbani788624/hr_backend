import { randomUUID } from "node:crypto";
import { getOrCreateSharedAssignmentAiConversation } from "./evaluation-assignment-ai-conversation.service.js";
import { buildGoalAlignedAnalysisGenerativePayload } from "./evaluation-goal-analysis-ui.service.js";

const ANALYSIS_MESSAGE_PREFIX = "تحلیل خودارزیابی";

export const formatSelfAssessmentAnalysisChatContent = (analysis) => {
  if (!analysis || typeof analysis !== "object") {
    return "تحلیل خودارزیابی آماده شد.";
  }
  const lines = [];
  if (analysis.summary) {
    lines.push(`**جمع‌بندی**\n${analysis.summary}`);
  }
  if (Array.isArray(analysis.strengths) && analysis.strengths.length) {
    lines.push(
      `**نقاط قوت**\n${analysis.strengths.map((s) => `• ${s}`).join("\n")}`,
    );
  }
  if (Array.isArray(analysis.growthAreas) && analysis.growthAreas.length) {
    lines.push(
      `**حوزه‌های رشد**\n${analysis.growthAreas.map((s) => `• ${s}`).join("\n")}`,
    );
  }
  if (analysis.goalAlignmentNotes) {
    lines.push(`**هم‌راستایی با اهداف**\n${analysis.goalAlignmentNotes}`);
  }
  return lines.length
    ? lines.join("\n\n")
    : "تحلیل خودارزیابی آماده شد.";
};

const buildAnalysisMessageData = ({
  analysisOutput,
  formSchema,
  responses,
}) => {
  const generative = buildGoalAlignedAnalysisGenerativePayload({
    heading: "تحلیل خودارزیابی",
    analysis: analysisOutput,
    schema: formSchema,
    responses,
  });
  return {
    content: generative.content,
    responseBlocks: generative.responseBlocks,
  };
};

const claimLegacyAnalysisMessages = async (
  tx,
  {
    companyId,
    assignmentId,
    conversationId,
    selfAssessmentId,
  },
) => {
  const legacy = await tx.evaluationAssignmentAiMessage.findMany({
    where: {
      companyId,
      assignmentId,
      conversationId,
      senderRole: "AI",
      content: { startsWith: ANALYSIS_MESSAGE_PREFIX },
      OR: [{ selfAssessmentId: null }, { selfAssessmentId: selfAssessmentId }],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  const unclaimed = legacy.filter(
    (row) =>
      !row.selfAssessmentId ||
      row.selfAssessmentId === selfAssessmentId,
  );
  if (!unclaimed.length) {
    return null;
  }

  const keeper = unclaimed[0];
  if (keeper.selfAssessmentId !== selfAssessmentId) {
    await tx.evaluationAssignmentAiMessage.update({
      where: { id: keeper.id },
      data: { selfAssessmentId },
    });
  }

  const extraIds = unclaimed
    .slice(1)
    .map((row) => row.id)
    .filter((id) => id !== keeper.id);
  if (extraIds.length) {
    await tx.evaluationAssignmentAiMessage.deleteMany({
      where: { id: { in: extraIds } },
    });
  }

  return keeper.id;
};

export const resolveSelfAssessmentAnalysisConversation = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    selfAssessmentRow = null,
    analysisChatContext = null,
  },
) => {
  const ctxConversationId = analysisChatContext?.conversationId
    ? String(analysisChatContext.conversationId).trim()
    : "";
  const ctxHumanMessageId =
    analysisChatContext?.humanMessageId != null
      ? String(analysisChatContext.humanMessageId).trim() || null
      : null;

  if (ctxConversationId) {
    return {
      conversationId: ctxConversationId,
      humanMessageId: ctxHumanMessageId,
    };
  }

  const rowConversationId = selfAssessmentRow?.conversationId
    ? String(selfAssessmentRow.conversationId).trim()
    : "";
  if (rowConversationId) {
    return { conversationId: rowConversationId, humanMessageId: null };
  }

  const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: userId,
  });

  if (selfAssessmentRow?.id && !rowConversationId) {
    await prisma.evaluationSelfAssessment.update({
      where: { id: selfAssessmentRow.id },
      data: { conversationId: conversation.id },
    });
  }

  return { conversationId: conversation.id, humanMessageId: null };
};

export const postSelfAssessmentAnalysisChatMessage = async (
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    selfAssessmentId,
    humanMessageId,
    analysisOutput,
    formSchema = null,
    responses = null,
    evaluationAiRunId = null,
  },
) => {
  if (!selfAssessmentId) {
    throw new Error("SELF_ASSESSMENT_ID_REQUIRED_FOR_ANALYSIS_CHAT");
  }

  const { content, responseBlocks } = buildAnalysisMessageData({
    analysisOutput,
    formSchema,
    responses,
  });

  const runId =
    evaluationAiRunId != null && String(evaluationAiRunId).trim()
      ? String(evaluationAiRunId).trim()
      : null;
  const linkedHumanId =
    humanMessageId != null && String(humanMessageId).trim()
      ? String(humanMessageId).trim()
      : null;

  return prisma.$transaction(async (tx) => {
    const bySelfAssessment = await tx.evaluationAssignmentAiMessage.findFirst({
      where: { companyId, selfAssessmentId },
    });

    const legacyId = bySelfAssessment
      ? null
      : await claimLegacyAnalysisMessages(tx, {
          companyId,
          assignmentId,
          conversationId,
          selfAssessmentId,
        });

    const updateData = {
      content,
      responseBlocks,
      evaluationAiRunId: runId,
      humanMessageId: linkedHumanId,
      selfAssessmentId,
      conversationId,
      assignmentId,
      senderRole: "AI",
    };

    if (bySelfAssessment) {
      return tx.evaluationAssignmentAiMessage.update({
        where: { id: bySelfAssessment.id },
        data: updateData,
      });
    }

    if (legacyId) {
      return tx.evaluationAssignmentAiMessage.update({
        where: { id: legacyId },
        data: updateData,
      });
    }

    try {
      return await tx.evaluationAssignmentAiMessage.create({
        data: {
          id: randomUUID(),
          companyId,
          assignmentId,
          conversationId,
          senderRole: "AI",
          content,
          responseBlocks,
          humanMessageId: linkedHumanId,
          evaluationAiRunId: runId,
          selfAssessmentId,
        },
      });
    } catch (error) {
      if (error?.code === "P2002") {
        const raced = await tx.evaluationAssignmentAiMessage.findFirst({
          where: { companyId, selfAssessmentId },
        });
        if (raced) {
          return tx.evaluationAssignmentAiMessage.update({
            where: { id: raced.id },
            data: updateData,
          });
        }
      }
      throw error;
    }
  });
};

export const ensureSelfAssessmentAnalysisChatMessagePosted = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    analyzedRow,
    analysisChatContext = null,
  },
) => {
  if (!analyzedRow?.analysisOutput || analyzedRow.status !== "ANALYZED") {
    return null;
  }

  const { conversationId, humanMessageId: resolvedHumanId } =
    await resolveSelfAssessmentAnalysisConversation(prisma, {
      companyId,
      assignmentId,
      userId,
      selfAssessmentRow: analyzedRow,
      analysisChatContext,
    });

  const humanMessageId =
    analysisChatContext?.humanMessageId != null
      ? String(analysisChatContext.humanMessageId).trim() || null
      : resolvedHumanId;

  return postSelfAssessmentAnalysisChatMessage(prisma, {
    companyId,
    assignmentId,
    conversationId,
    selfAssessmentId: analyzedRow.id,
    humanMessageId,
    analysisOutput: analyzedRow.analysisOutput,
    formSchema: analyzedRow.formSnapshot?.schema,
    responses:
      analyzedRow.submittedResponsesSnapshot ?? analyzedRow.responses,
    evaluationAiRunId: analyzedRow.analysisAiRunId ?? null,
  });
};

export const deliverSelfAssessmentAnalysisToChat = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    analyzedRow,
    analysisChatContext = null,
  },
) => {
  let message;
  try {
    message = await ensureSelfAssessmentAnalysisChatMessagePosted(prisma, {
      companyId,
      assignmentId,
      userId,
      analyzedRow,
      analysisChatContext,
    });
    if (!message) {
      throw new Error("ANALYSIS_CHAT_MESSAGE_NOT_CREATED");
    }
    await prisma.evaluationSelfAssessment.update({
      where: { id: analyzedRow.id },
      data: {
        analysisChatPostedAt: new Date(),
        analysisChatPostError: null,
      },
    });
    return message;
  } catch (error) {
    const postError =
      error instanceof Error ? error.message : "ANALYSIS_CHAT_POST_FAILED";
    await prisma.evaluationSelfAssessment.update({
      where: { id: analyzedRow.id },
      data: { analysisChatPostError: postError },
    });
    throw error;
  }
};