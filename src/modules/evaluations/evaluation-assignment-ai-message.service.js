import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import {
  assertAssignmentAiFormResponseAllowed,
  isAssignmentAiFormResponseContent,
  stampFormOwnerOnPackedBlocks,
} from "./evaluation-assignment-ai-form-ownership.service.js";
import {
  extractPlainTextFromLegacyBlocks,
  generateChatCompletion,
} from "../ai-core/index.js";
import {
  getOrCreateSharedAssignmentAiConversation,
  loadAssignmentParticipantProfiles,
  resolveAssignmentParticipantContext,
  SELF_ASSESSMENT_FORM_REQUEST_PREFIX,
  FINAL_FORM_REQUEST_PREFIX,
} from "./evaluation-assignment-ai-conversation.service.js";
import {
  ensureFinalFormChatAiMessage,
  isFinalFormRequestContent,
  runFinalFormFromChatMessage,
  trySubmitFinalFormFromChatReply,
} from "./evaluation-final-form-chat.service.js";
import {
  buildSelfAssessmentChatAiPayload,
  ensureSelfAssessmentChatAiMessage,
  trySubmitSelfAssessmentFromChatReply,
} from "./evaluation-self-assessment-chat.service.js";
import { mapSelfAssessmentForApi } from "./evaluation-self-assessment-display.js";
import {
  ASSIGNMENT_AI_CHAT_HISTORY_LIMIT,
  buildAssignmentAiSystemPrompt,
  mapStoredMessagesToChatCompletion,
  toChronologicalModelHistoryRows,
} from "./evaluation-assignment-ai-chat-prompt.service.js";
import {
  generationMetaFromStored,
  packGenerativeUiResponseBlocks,
  wireMessageFromStored,
} from "./evaluation-assignment-ai-response-storage.js";
import { loadAssignmentForParticipation } from "./evaluation-participation.authorization.js";
import {
  getFinalFormSubmitterRole,
  resolveFinalFormPolicy,
} from "./evaluation-final-form.rules.js";
import {
  generateSelfAssessmentForm,
  getSelfAssessmentForAssignment,
} from "./evaluation-self-assessment.service.js";
import { runSelfAssessmentAnalysis } from "./evaluation-self-assessment-analysis.service.js";
import { deliverSelfAssessmentAnalysisToChat } from "./evaluation-self-assessment-analysis-chat.service.js";
import { resolveSelfAssessmentDisplayStatus } from "./evaluation-self-assessment-display.js";
import {
  isEvaluationAssignmentAiDebugEnabled,
  logEvaluationAssignmentAi,
} from "./evaluation-assignment-ai-debug.js";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "./evaluation-assignment-ai-provider-error-copy.js";
import { logSelfAssessmentFormAiFailure } from "./evaluation-self-assessment-form-ai-log.js";
import {
  buildSelfAssessmentFormEvaluateeNote,
  collectEvaluateeChatTextsForSelfAssessmentForm,
} from "./evaluation-self-assessment-form-chat-note.service.js";
import {
  ASSIGNMENT_AI_ERROR_CATEGORIES,
  ASSIGNMENT_AI_OUTCOMES,
  buildAssignmentAiMessageApiResponse,
  classifyAssignmentAiErrorCategory,
} from "./evaluation-assignment-ai-outcome.service.js";
import { resolveSelfAssessmentFormFailureMeta } from "./evaluation-self-assessment-form-generation-status.service.js";
import {
  buildFinalFormEvaluatorNote,
  collectEvaluatorChatTextsForFinalForm,
} from "./evaluation-final-form-chat-note.service.js";
import { resolveFinalFormFailureMeta } from "./evaluation-final-form-generation-status.service.js";
import { getFinalFormForAssignment } from "./evaluation-final-form.service.js";
import { scheduleFinalEvaluationAnalysisAndPublish } from "./evaluation-analysis-orchestrator.service.js";
import { assertAssignmentAiMessagingForPhase } from "./evaluation-final-interaction-guard.service.js";
import { buildTopDownFinalAnalysisFailureChatPayload } from "./evaluation-top-down-final-result.service.js";
import {
  enrichAssignmentAiMessageWithProviderErrorContext,
  enrichAssignmentAiMessagesWithProviderErrorContext,
} from "./evaluation-assignment-ai-provider-error-context.service.js";
import {
  appendGoalContextToSystemPrompt,
  assertGoalContextChatMessage,
} from "./evaluation-assignment-goal-context-chat.service.js";

const ROLE_LABELS = {
  EVALUATEE: "ارزیابی‌شونده",
  EVALUATOR: "ارزیاب",
  AI: "هوش مصنوعی",
};

const DEFAULT_MESSAGE_LIMIT = 50;
const MAX_MESSAGE_LIMIT = 100;

const isSelfAssessmentFormRequest = (content) =>
  String(content ?? "")
    .trimStart()
    .startsWith(SELF_ASSESSMENT_FORM_REQUEST_PREFIX);

const isFinalFormRequest = (content) => isFinalFormRequestContent(content);

/** Internal chat trigger — stored for processing but not shown in timeline API. */
const isHiddenSelfAssessmentFormTriggerMessage = (row) =>
  row.senderRole === "EVALUATEE" && isSelfAssessmentFormRequest(row.content);

const isHiddenFinalFormTriggerMessage = (row) =>
  row.senderRole === "EVALUATOR" && isFinalFormRequest(row.content);

const SELF_ASSESSMENT_FORM_READY_REPLY =
  "فرم خودارزیابی بر اساس اهداف عملکردی قفل‌شده آماده است. برای هر هدف سطح عملکرد خود را انتخاب کنید و در صورت نیاز توضیح تکمیلی بنویسید.";

const SELF_ASSESSMENT_FORM_READY_REPLY_EVALUATOR_VARIANT =
  "فرم خودارزیابی بر اساس اهداف این تخصیص تولید شد. ارزیابی‌شونده می‌تواند پاسخ‌ها را در بخش خودارزیابی تکمیل و ارسال کند.";

const SELF_ASSESSMENT_FORM_ALREADY_READY_REPLY =
  "فرم خودارزیابی از قبل آماده است. می‌توانید پاسخ‌ها را تکمیل و ارسال کنید.";

const SELF_ASSESSMENT_FORM_SUBMITTED_REPLY =
  "فرم خودارزیابی قبلاً ارسال شده است. برای بازبینی، پاسخ‌های نهایی در بخش خودارزیابی نمایش داده می‌شوند.";

/** Success copy for form generation is shown in the self-assessment panel, not chat. */
const SELF_ASSESSMENT_FORM_SILENT_AI_CONTENT = new Set([
  SELF_ASSESSMENT_FORM_READY_REPLY,
  SELF_ASSESSMENT_FORM_READY_REPLY_EVALUATOR_VARIANT,
  SELF_ASSESSMENT_FORM_ALREADY_READY_REPLY,
  SELF_ASSESSMENT_FORM_SUBMITTED_REPLY,
]);

const isHiddenSelfAssessmentFormAiMessage = (row) =>
  row.senderRole === "AI" &&
  Boolean(row.humanMessageId) &&
  SELF_ASSESSMENT_FORM_SILENT_AI_CONTENT.has(String(row.content ?? "").trim());

const filterAssignmentAiMessagesForTimeline = (rows) =>
  rows.filter(
    (row) =>
      !isHiddenSelfAssessmentFormTriggerMessage(row) &&
      !isHiddenFinalFormTriggerMessage(row) &&
      !isHiddenSelfAssessmentFormAiMessage(row),
  );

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

const mapTimelineItemsForApi = async (prisma, rows, participants) => {
  const mapped = filterAssignmentAiMessagesForTimeline(rows).map((row) =>
    mapAssignmentAiMessageForApi(row, participants),
  );
  return enrichAssignmentAiMessagesWithProviderErrorContext(
    prisma,
    mapped,
    participants,
  );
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
      items: await mapTimelineItemsForApi(prisma, slice, participants),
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

  if (!before && !cursor) {
    await backfillSelfAssessmentAiReplies(prisma, {
      companyId,
      assignmentId,
      conversationId: conversation.id,
    });
    await ensureSelfAssessmentChatAiMessage(prisma, {
      companyId,
      assignmentId,
      conversationId: conversation.id,
      assignment,
    });
    await ensureFinalFormChatAiMessage(prisma, {
      companyId,
      assignmentId,
      conversationId: conversation.id,
      assignment,
      participants,
      userId,
    });
    const refreshed = await prisma.evaluationAssignmentAiMessage.findMany({
      where: {
        ...baseWhere,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: boundedLimit + 1,
    });
    const hasOlderAfter = refreshed.length > boundedLimit;
    const pageAfter = hasOlderAfter
      ? refreshed.slice(0, boundedLimit)
      : refreshed;
    const chronologicalAfter = [...pageAfter].reverse();
    return {
      conversationId: conversation.id,
      items: await mapTimelineItemsForApi(
        prisma,
        chronologicalAfter,
        participants,
      ),
      nextCursor: null,
      olderCursor: hasOlderAfter
        ? chronologicalAfter[0]?.createdAt?.toISOString() ?? null
        : null,
    };
  }

  return {
    conversationId: conversation.id,
    items: await mapTimelineItemsForApi(prisma, chronological, participants),
    nextCursor: null,
    olderCursor: hasOlder
      ? chronological[0]?.createdAt?.toISOString() ?? null
      : null,
  };
};

async function createSelfAssessmentAiReplyRow(
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    humanMessageId,
    content,
  },
) {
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
}

/** Form-generation success is silent in chat; no success backfill. */
export async function backfillSelfAssessmentAiReplies() {}

async function runSelfAssessmentFormFromMessage(
  prisma,
  {
    companyId,
    assignmentId,
    assignment,
    conversationId,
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
    existing?.formSnapshot?.schema &&
    (existing.status === "SUBMITTED" ||
      existing.status === "ANALYZED" ||
      existing.status === "DRAFT")
  ) {
    return buildSelfAssessmentChatAiPayload({
      formRow: mapSelfAssessmentForApi(existing, { role: "evaluatee" }),
      assignmentId,
    });
  }

  const evaluateeChatTexts = conversationId
    ? await collectEvaluateeChatTextsForSelfAssessmentForm(prisma, {
        companyId,
        assignmentId,
        conversationId,
        isSelfAssessmentFormRequest,
        isFormResponseContent: isAssignmentAiFormResponseContent,
      })
    : [];

  const prompt = buildSelfAssessmentFormEvaluateeNote({
    explicitPrompt: userPrompt,
    evaluateeChatTexts,
  });

  await generateSelfAssessmentForm(prisma, {
    companyId,
    assignmentId,
    userId,
    userPrompt: prompt,
    messageSenderRole,
    env,
    fetchImpl,
  });

  const row = await getSelfAssessmentForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (!row?.formSnapshot?.schema) {
    throw createError(
      "فرم خودارزیابی پس از تولید یافت نشد",
      500,
      "SELF_ASSESSMENT_FORM_MISSING",
    );
  }

  return buildSelfAssessmentChatAiPayload({
    formRow: mapSelfAssessmentForApi(row, { role: "evaluatee" }),
    assignmentId,
  });
}

async function invokeAssignmentAiReply(
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    humanMessage,
    participants,
    goalContextMeta,
    env,
    fetchImpl,
  },
) {
  const historyRowsNewestFirst =
    await prisma.evaluationAssignmentAiMessage.findMany({
      where: {
        companyId,
        assignmentId,
        conversationId,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: ASSIGNMENT_AI_CHAT_HISTORY_LIMIT,
    });
  const historyRows = toChronologicalModelHistoryRows(historyRowsNewestFirst);

  const history = mapStoredMessagesToChatCompletion(historyRows, participants);
  const systemPromptAppend = appendGoalContextToSystemPrompt(
    buildAssignmentAiSystemPrompt({
      assignmentId,
      evaluateeName: participants.evaluatee?.name,
      evaluatorName: participants.evaluator?.name,
    }),
    goalContextMeta,
  );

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
    goalChatContext,
    retryHumanMessageId,
    replyToAiMessageId,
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

  await assertAssignmentAiMessagingForPhase(prisma, {
    companyId,
    assignmentId,
    assignment,
    participant,
  });

  const goalContextMeta = await assertGoalContextChatMessage(prisma, {
    assignment,
    companyId,
    assignmentId,
    content: trimmed,
    goalChatContext,
    replyToAiMessageId,
    retryHumanMessageId: retryId,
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

  if (!retryId && isAssignmentAiFormResponseContent(trimmed)) {
    await assertAssignmentAiFormResponseAllowed(prisma, {
      companyId,
      assignmentId,
      conversationId: conversation.id,
      posterRole: participant.role,
      replyToAiMessageId,
    });
  }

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
    const retryingFormRequest =
      isSelfAssessmentFormRequest(humanMessage.content) ||
      isFinalFormRequest(humanMessage.content);
    await prisma.evaluationAssignmentAiMessage.deleteMany({
      where: {
        companyId,
        assignmentId,
        conversationId: conversation.id,
        humanMessageId: humanMessage.id,
        senderRole: "AI",
        ...(retryingFormRequest
          ? {}
          : {
              content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
            }),
      },
    });
  } else {
    const storedContent = goalContextMeta?.storedContent ?? trimmed;
    humanMessage = await prisma.evaluationAssignmentAiMessage.create({
      data: {
        id: randomUUID(),
        companyId,
        assignmentId,
        conversationId: conversation.id,
        senderUserId: userId,
        senderRole: participant.role,
        content: storedContent,
      },
    });
  }

  const humanContent = humanMessage.content;

  let aiPayload;
  let handlerError = null;
  let finalFormSubmittedViaChat = false;
  let selfAssessmentSubmittedViaChat = false;
  try {
    if (
      participant.role === "EVALUATEE" &&
      isSelfAssessmentFormRequest(humanContent)
    ) {
      const userPrompt = humanContent
        .replace(SELF_ASSESSMENT_FORM_REQUEST_PREFIX, "")
        .trim();
      aiPayload = await runSelfAssessmentFormFromMessage(prisma, {
        companyId,
        assignmentId,
        assignment,
        conversationId: conversation.id,
        userId,
        userPrompt,
        messageSenderRole: participant.role,
        env,
        fetchImpl,
      });

      const row = await prisma.evaluationSelfAssessment.findFirst({
        where: { companyId, assignmentId },
      });
      if (row && row.conversationId !== conversation.id) {
        await prisma.evaluationSelfAssessment.update({
          where: { id: row.id },
          data: { conversationId: conversation.id },
        });
      }
    } else if (isFinalFormRequest(humanContent)) {
      const finalPolicy = resolveFinalFormPolicy(assignment);
      const expectedSubmitter = getFinalFormSubmitterRole(assignment);
      if (!finalPolicy.usesChatFinalForm) {
        throw createError(
          "فرم نهایی این تخصیص از گفتگو پشتیبانی نمی‌کند",
          422,
          "FINAL_FORM_CHAT_NOT_APPLICABLE",
        );
      }
      if (participant.role !== expectedSubmitter) {
        throw createError(
          expectedSubmitter === "EVALUATEE"
            ? "درخواست فرم نهایی فقط برای ارزیابی‌شونده مجاز است"
            : "درخواست فرم نهایی فقط برای ارزیاب مجاز است",
          403,
          expectedSubmitter === "EVALUATEE"
            ? "EVALUATEE_REQUIRED"
            : "EVALUATOR_REQUIRED",
        );
      }
      const rawPrompt = humanContent
        .replace(FINAL_FORM_REQUEST_PREFIX, "")
        .trim();
      let userPrompt = rawPrompt;
      if (expectedSubmitter === "EVALUATOR") {
        const evaluatorChatTexts = await collectEvaluatorChatTextsForFinalForm(
          prisma,
          {
            companyId,
            assignmentId,
            conversationId: conversation.id,
            isFinalFormRequest,
            isFormResponseContent: isAssignmentAiFormResponseContent,
          },
        );
        userPrompt = buildFinalFormEvaluatorNote({
          explicitPrompt: rawPrompt,
          evaluatorChatTexts,
        });
      }
      aiPayload = await runFinalFormFromChatMessage(prisma, {
        companyId,
        assignmentId,
        assignment,
        userId,
        userPrompt,
        evaluateeName: participants.evaluatee?.name ?? null,
        env,
        fetchImpl,
      });
    } else {
      if (isAssignmentAiFormResponseContent(humanContent) && replyToAiMessageId) {
        selfAssessmentSubmittedViaChat =
          await trySubmitSelfAssessmentFromChatReply(prisma, {
            companyId,
            assignmentId,
            assignment,
            userId,
            conversationId: conversation.id,
            content: humanContent,
            replyToAiMessageId,
            posterRole: participant.role,
            humanMessageId: humanMessage.id,
            env,
            fetchImpl,
          });
        if (!selfAssessmentSubmittedViaChat) {
          finalFormSubmittedViaChat =
            await trySubmitFinalFormFromChatReply(prisma, {
              companyId,
              assignmentId,
              assignment,
              userId,
              conversationId: conversation.id,
              content: humanContent,
              replyToAiMessageId,
              posterRole: participant.role,
            });
        }
      }
      if (selfAssessmentSubmittedViaChat) {
        const submittedRow = await getSelfAssessmentForAssignment(prisma, {
          companyId,
          assignmentId,
        });
        try {
          const analyzed = await runSelfAssessmentAnalysis(prisma, {
            companyId,
            assignmentId,
            selfAssessmentId: submittedRow.id,
            userId,
            env,
            fetchImpl,
          });
          const analysisChatRow = await deliverSelfAssessmentAnalysisToChat(
            prisma,
            {
              companyId,
              assignmentId,
              userId,
              analyzedRow: analyzed,
              analysisChatContext: {
                conversationId: conversation.id,
                humanMessageId: humanMessage.id,
              },
            },
          );
          return buildAssignmentAiMessageApiResponse({
            humanMessage: mapAssignmentAiMessageForApi(
              humanMessage,
              participants,
            ),
            aiMessage: analysisChatRow
              ? mapAssignmentAiMessageForApi(analysisChatRow, participants)
              : null,
            providerError: false,
            outcome: ASSIGNMENT_AI_OUTCOMES.MESSAGE_ONLY,
            errorCategory: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
          });
        } catch (analysisError) {
          logEvaluationAssignmentAi(
            "self_assessment_analysis_sync_failed",
            {
              companyId,
              assignmentId,
              message:
                analysisError instanceof Error
                  ? analysisError.message
                  : String(analysisError),
            },
            env,
          );
          aiPayload = {
            content:
              "پاسخ‌های خودارزیابی ثبت شد، اما تحلیل هوش مصنوعی در این لحظه انجام نشد. بعداً از همین گفتگو دوباره تلاش کنید یا با پشتیبانی تماس بگیرید.",
            responseBlocks: null,
          };
        }
      } else if (finalFormSubmittedViaChat) {
        scheduleFinalEvaluationAnalysisAndPublish(prisma, {
          companyId,
          assignmentId,
          userId,
          conversationId: conversation.id,
          humanMessageId: humanMessage.id,
        });
        aiPayload = {
          content:
            "ارزیابی نهایی ثبت شد؛ دستیار در حال تهیه تحلیل نهایی است. نتیجه به‌محض آماده شدن در همین گفتگو نمایش داده می‌شود.",
          responseBlocks: null,
        };
      } else {
        aiPayload = await invokeAssignmentAiReply(prisma, {
          companyId,
          assignmentId,
          conversationId: conversation.id,
          humanMessage,
          participants,
          goalContextMeta,
          env,
          fetchImpl,
        });
      }
    }
  } catch (error) {
    handlerError = error;
    const errorPayload = {
      companyId,
      assignmentId,
      conversationId: conversation.id,
      humanMessageId: humanMessage.id,
      message: error instanceof Error ? error.message : String(error),
      name: error instanceof Error ? error.name : undefined,
      code: error?.code,
      status: error?.statusCode ?? error?.status,
      stack: error instanceof Error ? error.stack : undefined,
    };
    logEvaluationAssignmentAi("message_handler_error", errorPayload, env);
    if (
      participant.role === "EVALUATEE" &&
      isSelfAssessmentFormRequest(humanContent)
    ) {
      logSelfAssessmentFormAiFailure("chat_form_request_failed", {
        ...errorPayload,
        selfAssessmentFormTrigger: true,
      });
    }
    if (
      participant.role === "EVALUATOR" &&
      isFinalFormRequest(humanContent)
    ) {
      logEvaluationAssignmentAi(
        "final_form_chat_request_failed",
        { ...errorPayload, finalFormTrigger: true },
        env,
      );
      if (
        classifyAssignmentAiErrorCategory(error) ===
        ASSIGNMENT_AI_ERROR_CATEGORIES.USER
      ) {
        throw error;
      }
    }
    if (finalFormSubmittedViaChat) {
      logEvaluationAssignmentAi(
        "final_result_publish_failed",
        { ...errorPayload, finalFormSubmitted: true },
        env,
      );
      aiPayload = buildTopDownFinalAnalysisFailureChatPayload();
      handlerError = null;
    }
  }

  const formRequestFailed =
    participant.role === "EVALUATEE" &&
    isSelfAssessmentFormRequest(humanContent);
  const finalFormRequestFailed =
    participant.role === "EVALUATOR" && isFinalFormRequest(humanContent);
  if (aiPayload === undefined) {
    if (formRequestFailed) {
      const row = await getSelfAssessmentForAssignment(prisma, {
        companyId,
        assignmentId,
      });
      if (row?.formSnapshot) {
        return buildAssignmentAiMessageApiResponse({
          humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
          aiMessage: null,
          providerError: false,
          outcome: ASSIGNMENT_AI_OUTCOMES.FORM_CREATED,
          errorCategory: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
        });
      }
      const failureMeta = await resolveSelfAssessmentFormFailureMeta(prisma, {
        companyId,
        assignmentId,
        handlerError,
      });
      const aiMessage = await createSelfAssessmentAiReplyRow(prisma, {
        companyId,
        assignmentId,
        conversationId: conversation.id,
        humanMessageId: humanMessage.id,
        content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
      });
      return buildAssignmentAiMessageApiResponse({
        humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
        aiMessage: await enrichAssignmentAiMessageWithProviderErrorContext(
          prisma,
          mapAssignmentAiMessageForApi(aiMessage, participants),
          participants,
        ),
        providerError: true,
        outcome: ASSIGNMENT_AI_OUTCOMES.AI_FAILED,
        errorCategory: failureMeta.errorCategory,
        errorCode: failureMeta.errorCode,
        aiRunId: failureMeta.aiRunId,
      });
    }
    if (finalFormRequestFailed) {
      const finalRow = await getFinalFormForAssignment(prisma, {
        companyId,
        assignmentId,
      });
      const hasFinalQuestions =
        (finalRow?.formSchema?.questions?.length ?? 0) > 0;
      if (hasFinalQuestions) {
        return buildAssignmentAiMessageApiResponse({
          humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
          aiMessage: null,
          providerError: false,
          outcome: ASSIGNMENT_AI_OUTCOMES.FORM_CREATED,
          errorCategory: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
        });
      }
      const failureMeta = await resolveFinalFormFailureMeta(prisma, {
        companyId,
        assignmentId,
        handlerError,
      });
      const aiMessage = await createSelfAssessmentAiReplyRow(prisma, {
        companyId,
        assignmentId,
        conversationId: conversation.id,
        humanMessageId: humanMessage.id,
        content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
      });
      return buildAssignmentAiMessageApiResponse({
        humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
        aiMessage: await enrichAssignmentAiMessageWithProviderErrorContext(
          prisma,
          mapAssignmentAiMessageForApi(aiMessage, participants),
          participants,
        ),
        providerError: true,
        outcome: ASSIGNMENT_AI_OUTCOMES.AI_FAILED,
        errorCategory: failureMeta.errorCategory,
        errorCode: failureMeta.errorCode,
        aiRunId: failureMeta.aiRunId,
      });
    }
    return buildAssignmentAiMessageApiResponse({
      humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
      aiMessage: null,
      providerError: true,
      outcome: ASSIGNMENT_AI_OUTCOMES.AI_FAILED,
      errorCategory: classifyAssignmentAiErrorCategory(handlerError),
      errorCode: handlerError?.code ?? null,
      aiRunId: handlerError?.details?.aiRunId ?? null,
    });
  }

  if (aiPayload.silent) {
    const formCreated =
      participant.role === "EVALUATEE" &&
      isSelfAssessmentFormRequest(humanContent);
    return buildAssignmentAiMessageApiResponse({
      humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
      aiMessage: null,
      providerError: false,
      outcome: formCreated
        ? ASSIGNMENT_AI_OUTCOMES.FORM_CREATED
        : ASSIGNMENT_AI_OUTCOMES.MESSAGE_ONLY,
      errorCategory: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
    });
  }

  const ownerRole =
    humanMessage.senderRole === "EVALUATEE" ||
    humanMessage.senderRole === "EVALUATOR"
      ? humanMessage.senderRole
      : null;
  const responseBlocks = stampFormOwnerOnPackedBlocks(
    aiPayload.responseBlocks,
    ownerRole,
  );

  const aiMessage = await prisma.evaluationAssignmentAiMessage.create({
    data: {
      id: randomUUID(),
      companyId,
      assignmentId,
      conversationId: conversation.id,
      senderRole: "AI",
      content: aiPayload.content,
      responseBlocks,
      humanMessageId: humanMessage.id,
    },
  });

  const finalFormCreated =
    participant.role === "EVALUATOR" && isFinalFormRequest(humanContent);
  const selfAssessmentFormCreated =
    participant.role === "EVALUATEE" &&
    isSelfAssessmentFormRequest(humanContent);

  return buildAssignmentAiMessageApiResponse({
    humanMessage: mapAssignmentAiMessageForApi(humanMessage, participants),
    aiMessage: mapAssignmentAiMessageForApi(aiMessage, participants),
    providerError: false,
    outcome:
      finalFormCreated || selfAssessmentFormCreated
        ? ASSIGNMENT_AI_OUTCOMES.FORM_CREATED
        : ASSIGNMENT_AI_OUTCOMES.MESSAGE_ONLY,
    errorCategory: ASSIGNMENT_AI_ERROR_CATEGORIES.NONE,
  });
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