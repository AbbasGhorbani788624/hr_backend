import { isEvaluationAssignmentAiProviderErrorContent } from "./evaluation-assignment-ai-provider-error-copy.js";

const senderNameFromRow = (human, participants) => {
  if (human.senderRole === "EVALUATEE") {
    return participants.evaluatee?.name ?? "ارزیابی‌شونده";
  }
  if (human.senderRole === "EVALUATOR") {
    return participants.evaluator?.name ?? "ارزیاب";
  }
  return null;
};

export const enrichAssignmentAiMessagesWithProviderErrorContext = async (
  prisma,
  apiMessages,
  participants,
) => {
  const humanIds = [
    ...new Set(
      apiMessages
        .filter(
          (message) =>
            message.senderRole === "AI" &&
            isEvaluationAssignmentAiProviderErrorContent(message.content) &&
            message.humanMessageId,
        )
        .map((message) => message.humanMessageId),
    ),
  ];
  if (!humanIds.length) {
    return apiMessages;
  }

  const humanRows = await prisma.evaluationAssignmentAiMessage.findMany({
    where: { id: { in: humanIds } },
    select: { id: true, senderRole: true },
  });
  const humanById = new Map(humanRows.map((row) => [row.id, row]));

  return apiMessages.map((message) => {
    if (
      message.senderRole !== "AI" ||
      !isEvaluationAssignmentAiProviderErrorContent(message.content) ||
      !message.humanMessageId
    ) {
      return message;
    }
    const human = humanById.get(message.humanMessageId);
    if (!human || (human.senderRole !== "EVALUATEE" && human.senderRole !== "EVALUATOR")) {
      return message;
    }
    return {
      ...message,
      providerErrorForRole: human.senderRole,
      providerErrorForSenderName: senderNameFromRow(human, participants),
    };
  });
};

export const enrichAssignmentAiMessageWithProviderErrorContext = async (
  prisma,
  apiMessage,
  participants,
) => {
  if (!apiMessage) return apiMessage;
  const [enriched] = await enrichAssignmentAiMessagesWithProviderErrorContext(
    prisma,
    [apiMessage],
    participants,
  );
  return enriched;
};