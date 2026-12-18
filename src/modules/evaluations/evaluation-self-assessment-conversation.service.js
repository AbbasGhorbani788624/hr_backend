import { ChatServiceError } from "../ai-core/generative-ui-engine.service.js";
import {
  SHARED_ASSIGNMENT_AI_PURPOSE,
  assertSharedAssignmentAiConversationAccess,
  getOrCreateSharedAssignmentAiConversation,
} from "./evaluation-assignment-ai-conversation.service.js";
import { isAssignmentAiConversation } from "./evaluation-assignment-ai-chat-prompt.service.js";

const LEGACY_EVALUATEE_PURPOSE = "EVALUATION_SELF_ASSESSMENT_EVALUATEE";

export const assertEvaluationConversationAccess = async (
  prisma,
  { userId, conversationId },
) => {
  const conversation = await prisma.aiStudioConversation.findFirst({
    where: { id: conversationId },
  });
  if (!conversation) {
    throw new ChatServiceError("Conversation was not found.", 404, {
      code: "CONVERSATION_NOT_FOUND",
      retryable: false,
    });
  }

  if (
    conversation.evaluationAssignmentId &&
    conversation.companyId &&
    isAssignmentAiConversation(conversation)
  ) {
    await assertSharedAssignmentAiConversationAccess(prisma, {
      userId,
      companyId: conversation.companyId,
      assignmentId: conversation.evaluationAssignmentId,
      conversationId,
    });
    return conversation;
  }

  if (conversation.userId !== userId) {
    throw new ChatServiceError("Conversation was not found.", 404, {
      code: "CONVERSATION_NOT_FOUND",
      retryable: false,
    });
  }
  return conversation;
};

/** @deprecated Prefer getOrCreateSharedAssignmentAiConversation */
export const getOrCreateEvaluateeSelfAssessmentConversation = async (
  prisma,
  { userId, companyId, assignmentId },
) =>
  getOrCreateSharedAssignmentAiConversation(prisma, {
    companyId,
    assignmentId,
    createdByUserId: userId,
  });

export { SHARED_ASSIGNMENT_AI_PURPOSE, LEGACY_EVALUATEE_PURPOSE };