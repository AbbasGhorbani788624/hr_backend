import { ASSIGNMENT_AI_CHAT_HISTORY_LIMIT } from "./evaluation-assignment-ai-chat-prompt.service.js";

export const DEFAULT_FINAL_FORM_REQUEST_TAIL =
  "لطفاً بر اساس اهداف عملکردی و معیارهای کمی توافق‌شده، فرم ارزیابی نهایی ارزیابی‌شونده را بساز.";

export const isDefaultFinalFormRequestTail = (text) => {
  const trimmed = String(text ?? "").trim();
  return !trimmed || trimmed === DEFAULT_FINAL_FORM_REQUEST_TAIL;
};

/**
 * @param {{ explicitPrompt?: string; evaluatorChatTexts?: string[] }} input
 */
export const buildFinalFormEvaluatorNote = ({
  explicitPrompt,
  evaluatorChatTexts,
}) => {
  const chatLines = (evaluatorChatTexts ?? [])
    .map((line) => String(line ?? "").trim())
    .filter(Boolean);
  const explicit = String(explicitPrompt ?? "").trim();
  const hasExplicit =
    Boolean(explicit) && !isDefaultFinalFormRequestTail(explicit);

  if (chatLines.length === 0) {
    return hasExplicit ? explicit : DEFAULT_FINAL_FORM_REQUEST_TAIL;
  }

  const chatBlock = chatLines.join("\n\n");
  if (hasExplicit) {
    return `${explicit}\n\n---\nتوضیحات قبلی ارزیاب در گفتگو:\n${chatBlock}`;
  }

  return `بر اساس توضیحات ارزیاب در گفتگوی زیر، اهداف قفل‌شده و خودارزیابی ارسال‌شده، فرم ارزیابی نهایی را طراحی کن.\n\nگفتگو (ارزیاب):\n${chatBlock}`;
};

export const collectEvaluatorChatTextsForFinalForm = async (
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    isFinalFormRequest,
    isFormResponseContent,
    take = ASSIGNMENT_AI_CHAT_HISTORY_LIMIT,
  },
) => {
  const rows = await prisma.evaluationAssignmentAiMessage.findMany({
    where: { companyId, assignmentId, conversationId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take,
  });

  return rows
    .filter((row) => row.senderRole === "EVALUATOR")
    .filter((row) => !isFinalFormRequest(row.content))
    .filter((row) => !isFormResponseContent(row.content))
    .map((row) => String(row.content ?? "").trim())
    .filter(Boolean);
};