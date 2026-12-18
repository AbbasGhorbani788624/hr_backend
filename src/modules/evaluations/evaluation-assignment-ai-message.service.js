import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import {
  extractPlainTextFromLegacyBlocks,
  generateChatCompletion,
} from "../ai-core/index.js";
import {
  assertCanPostAssignmentAiMessage,
  getOrCreateSharedAssignmentAiConversation,
  loadAssignmentParticipantProfiles,
  resolveAssignmentParticipantContext,
  SELF_ASSESSMENT_FORM_REQUEST_PREFIX,
} from "./evaluation-assignment-ai-conversation.service.js";
import {
  buildAssignmentAiSystemPrompt,
  mapStoredMessagesToChatCompletion,
} from "./evaluation-assignment-ai-chat-prompt.service.js";
import {
  generationMetaFromStored,
  packGenerativeUiResponseBlocks,
  wireMessageFromStored,
} from "./evaluation-assignment-ai-response-storage.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";
import {
  generateSelfAssessmentForm,
  getSelfAssessmentForAssignment,
} from "./evaluation-self-assessment.service.js";
import { resolveSelfAssessmentDisplayStatus } from "./evaluation-self-assessment-display.js";
import {
  isEvaluationAssignmentAiDebugEnabled,
  logEvaluationAssignmentAi,
} from "./evaluation-assignment-ai-debug.js";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "./evaluation-assignment-ai-provider-error-copy.js";

const ROLE_LABELS = {
  EVALUATEE: "ارزیابی‌شونده",
  EVALUATOR: "ارزیاب",
  AI: "هوش مصنوعی",
};

const DEFAULT_MESSAGE_LIMIT = 50;
const MAX_MESSAGE_LIMIT = 100;

const senderNameForMessage = (message, participants) => {
  if (message.senderRole === "AI") return "هوش مصنوعی";
  if (message.senderRole === "EVALUATEE") {
    return participants.evaluatee?.name ?? ROLE_LABELS.EVALUATEE;
  }
  if (message.senderRole === "EVALUATOR") {
    return participants.evaluator?.name ?? ROLE_LABELS.EVALUATOR;
  }
  return null;
};

export const mapAssignmentAiMessageForApi = (message, participants) => {
  const responseBlocks = message.responseBlocks ?? undefined;
  const aiResponse = wireMessageFromStored(responseBlocks) ?? undefined;
  const aiGeneration = generationMetaFromStored(responseBlocks) ?? undefined;
  return {
    id: message.id,
    conversationId: message.conversationId,
    senderRole: message.senderRole,
    senderUserId: message.senderUserId,
    senderName: senderNameForMessage(message, participants),
    content: message.content,
    responseBlocks,
    aiResponse,
    aiGeneration,
    humanMessageId: message.humanMessageId,
    createdAt: message.createdAt,
  };
};

export const listAssignmentAiMessages = async (
  prisma,
  { companyId, assignmentId, userId, limit, cursor, before },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await resolveAssignmentParticipantContext(prisma, {
    companyId,
    assignment,
    userId,
  });

  const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: userId,
  });

  const boundedLimit = Math.min(
    Math.max(Number(limit) || DEFAULT_MESSAGE_LIMIT, 1),
    MAX_MESSAGE_LIMIT,
  );

  const participants = await loadAssignmentParticipantProfiles(prisma, {
    companyId,
    assignment,
  });

  const baseWhere = {
    companyId,
    assignmentId,
    conversationId: conversation.id,
  };

  if (cursor && !before) {
    const rows = await prisma.evaluationAssignmentAiMessage.findMany({
      where: {
        ...baseWhere,
        createdAt: { gt: new Date(cursor) },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: boundedLimit + 1,
    });
    const hasMore = rows.length > boundedLimit;
    const slice = hasMore ? rows.slice(0, boundedLimit) : rows;
    return {
      conversationId: conversation.id,
      items: slice.map((row) => mapAssignmentAiMessageForApi(row, participants)),
      nextCursor: hasMore
        ? slice[slice.length - 1].createdAt.toISOString()
        : null,
      olderCursor: null,
    };
  }

  const beforeDate = before ? new Date(before) : null;
  const rows = await prisma.evaluationAssignmentAiMessage.findMany({
    where: {
      ...baseWhere,
      ...(beforeDate ? { createdAt: { lt: beforeDate } } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: boundedLimit + 1,
  });

  const hasOlder = rows.length > boundedLimit;
  const pageNewestFirst = hasOlder ? rows.slice(0, boundedLimit) : rows;
  const chronological = [...pageNewestFirst].reverse();

  return {
    conversationId: conversation.id,
    items: chronological.map((row) =>
      mapAssignmentAiMessageForApi(row, participants),
    ),
    nextCursor: null,
    olderCursor: hasOlder
      ? chronological[0]?.createdAt?.toISOString() ?? null
      : null,
  };
};

const isSelfAssessmentFormRequest = (content) =>
  content.trimStart().startsWith(SELF_ASSESSMENT_FORM_REQUEST_PREFIX);

async function runSelfAssessmentFormFromMessage(
  prisma,
  {
    companyId,
    assignmentId,
    assignment,
    userId,
    userPrompt,
    messageSenderRole = "EVALUATEE",
    env,
    fetchImpl,
  },
) {
  const existing = await getSelfAssessmentForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (
    existing &&
    (existing.status === "SUBMITTED" || existing.status === "ANALYZED")
  ) {
    return "فرم خودارزیابی قبلاً ارسال شده است. برای بازبینی، پاسخ‌های نهایی در بخش خودارزیابی نمایش داده می‌شوند.";
  }
  if (existing?.status === "DRAFT" && existing.formSnapshot) {
    return "فرم خودارزیابی از قبل آماده است. می‌توانید پاسخ‌ها را تکمیل و ارسال کنید.";
  }

  const prompt =
    userPrompt ||
    "لطفاً بر اساس اهداف قفل‌شده، فرم خودارزیابی اولیه را تولید کن.";
  await generateSelfAssessmentForm(prisma, {
    companyId,
    assignmentId,
    userId,
    userPrompt: prompt,
    messageSenderRole,
    env,
    fetchImpl,
  });
  return "فرم خودارزیابی بر اساس اهداف این تخصیص تولید شد. ارزیابی‌شونده می‌تواند پاسخ‌ها را در بخش خودارزیابی تکمیل و ارسال کند.";
}

async function invokeAssignmentAiReply(
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    humanMessage,
    participants,
    env,
    fetchImpl,
  },
) {
  const historyRows = await prisma.evaluationAssignmentAiMessage.findMany({
    where: {
      companyId,
      assignmentId,
      conversationId,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: 40,
  });

  const history = mapStoredMessagesToChatCompletion(historyRows, participants);
  const systemPromptAppend = buildAssignmentAiSystemPrompt({
    assignmentId,
    evaluateeName: participants.evaluatee?.name,
    evaluatorName: participants.evaluator?.name,
  });

  logEvaluationAssignmentAi(
    "chat_input",
    {
      companyId,
      assignmentId,
      conversationId,
      humanMessageId: humanMessage.id,
      historyMessageCount: history.length,
      history,
      systemPromptAppend,
    },
    env,
  );

  const debugLogger = isEvaluationAssignmentAiDebugEnabled(env)
    ? (phase, payload) =>
        logEvaluationAssignmentAi(phase, { assignmentId, conversationId, ...payload }, env)
    : undefined;

  const completion = await generateChatCompletion(history, {
    env,
    fetchImpl,
    messageId: randomUUID(),
    requestId: randomUUID(),
    systemPromptAppend,
    debugLogger,
  });

  logEvaluationAssignmentAi(
    "chat_output",
    {
      assignmentId,
      conversationId,
      model: completion.model ?? null,
      usage: completion.usage ?? null,
      blockCount: completion.blocks?.length ?? 0,
      blocks: completion.blocks ?? [],
      wireMessage: completion.response ?? null,
    },
    env,
  );

  const blocks = completion.blocks ?? [];
  const text =
    extractPlainTextFromLegacyBlocks(blocks) || "پاسخی از دستیار دریافت نشد.";

  return {
    content: text,
    responseBlocks: packGenerativeUiResponseBlocks({
      wireMessage: completion.response,
      legacyBlocks: blocks,
      model: completion.model ?? null,
      usage: completion.usage ?? null,
    }),
  };
}

export const postAssignmentAiMessage = async (
  prisma,
  {
    companyId,
    assignmentId,
    userId,
    content,
    retryHumanMessageId,
    env = process.env,
    fetchImpl = globalThis.fetch,
  },
) => {
  const trimmed = String(content ?? "").trim();
  if (!trimmed || trimmed.length > 8000) {
    throw createError("متن پیام نامعتبر است", 422, "INVALID_MESSAGE_CONTENT");
  }
  const retryId = retryHumanMessageId
    ? String(retryHumanMessageId).trim()
    : "";

  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  const participant = await resolveAssignmentParticipantContext(prisma, {
    companyId,
    assignment,
    userId,
  });

  if (participant.role === "ADMIN") {
    throw createError(
      "مدیر شرکت نمی‌تواند در این مکالمه پیام ارسال کند",
      403,
      "FORBIDDEN",
    );
  }

  assertCanPostAssignmentAiMessage(assignment);

  const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: userId,
  });

  const participants = await loadAssignmentParticipantProfiles(prisma, {
    companyId,
    assignment,
  });

  let humanMessage;
  if (retryId) {
    humanMessage = await prisma.evaluationAssignmentAiMessage.findFirst({
      where: {
        id: retryId,
        companyId,
        assignmentId,
        conversationId: conversation.id,
        senderRole: { not: "AI" },
      },
    });
    if (!humanMessage) {
      throw createError("پیام برای تلاش دوباره یافت نشد", 404, "MESSAGE_NOT_FOUND");
    }
    await prisma.evaluationAssignmentAiMessage.deleteMany({
      where: {
        companyId,
        assignmentId,
        conversationId: conversation.id,
        humanMessageId: humanMessage.id,
        senderRole: "AI",
        content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
      },
    });
  } else {
    humanMessage = await prisma.evaluationAssignmentAiMessage.create({
      data: {
        id: randomUUID(),
        companyId,
        assignmentId,
        conversationId: conversation.id,
        senderUserId: userId,
        senderRole: participant.role,
        content: trimmed,
      },
    });
  }

  const humanContent = humanMessage.content;

  let aiPayload;
  try {
    if (
      participant.role === "EVALUATEE" &&
      isSelfAssessmentFormRequest(humanContent)
    ) {
      const userPrompt = humanContent
        .replace(SELF_ASSESSMENT_FORM_REQUEST_PREFIX, "")
        .trim();
      const text = await runSelfAssessmentFormFromMessage(prisma, {
        companyId,
        assignmentId,
        assignment,
        userId,
        userPrompt,
        messageSenderRole: participant.role,
        env,
        fetchImpl,
      });
      aiPayload = { content: text, responseBlocks: null };

      const row = await prisma.evaluationSelfAssessment.findFirst({
        where: { companyId, assignmentId },
      });
      if (row && row.conversationId !== conversation.id) {
        await prisma.evaluationSelfAssessment.update({
          where: { id: row.id },
          data: { conversationId: conversation.id },
        });
      }
    } else {
      aiPayload = await invokeAssignmentAiReply(prisma, {
        companyId,
        assignmentId,
        conversationId: conversation.id,
        humanMessage,
        participants,
        env,
        fetchImpl,
      });
    }
  } catch (error) {
    logEvaluationAssignmentAi(
      "message_handler_error",
      {
        companyId,
        assignmentId,
        conversationId: conversation.id,
        humanMessageId: humanMessage.id,
        message: error instanceof Error ? error.message : String(error),
        name: error instanceof Error ? error.name : undefined,
        code: error?.code,
        status: error?.statusCode ?? error?.status,
        stack: error instanceof Error ? error.stack : undefined,
      },
      env,
    );
    return {
      humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
      aiMessage: null,
      providerError: true,
    };
  }

  const aiMessage = await prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId: conversation.id,
      senderRole: "AI",
      content: aiPayload.content,
      responseBlocks: aiPayload.responseBlocks,
      humanMessageId: humanMessage.id,
    },
  });

  return {
    humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
    aiMessage: mapAssignmentAiMessageForApi(aiMessage, participants),
    providerError: false,
  };
};

export const getAssignmentAiConversationBundle = async (
  prisma,
  { companyId, assignmentId, userId },
) => {
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  await resolveAssignmentParticipantContext(prisma, {
    companyId,
    assignment,
    userId,
  });

  const conversation = await getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: userId,
  });

  const participants = await loadAssignmentParticipantProfiles(prisma, {
    companyId,
    assignment,
  });

  const selfAssessment = await getSelfAssessmentForAssignment(prisma, {
    companyId,
    assignmentId,
  });

  return {
    conversationId: conversation.id,
    createdAt: conversation.createdAt,
    participants,
    selfAssessmentDisplayStatus: resolveSelfAssessmentDisplayStatus(
      selfAssessment,
    ),
  };
};