import { ASSIGNMENT_AI_CHAT_HISTORY_LIMIT } from "./evaluation-assignment-ai-chat-prompt.service.js";

export const DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL =
  "لطفاً بر اساس اهداف قفل‌شده، فرم خودارزیابی اولیه را تولید کن.";

export const isDefaultSelfAssessmentFormRequestTail = (text) => {
  const trimmed = String(text ?? "").trim();
  return !trimmed || trimmed === DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL;
};

/**
 * @param {{ explicitPrompt?: string; evaluateeChatTexts?: string[] }} input
 */
export const buildSelfAssessmentFormEvaluateeNote = ({
  explicitPrompt,
  evaluateeChatTexts,
}) => {
  const chatLines = (evaluateeChatTexts ?? [])
    .map((line) => String(line ?? "").trim())
    .filter(Boolean);
  const explicit = String(explicitPrompt ?? "").trim();
  const hasExplicit =
    Boolean(explicit) && !isDefaultSelfAssessmentFormRequestTail(explicit);

  if (chatLines.length === 0) {
    return hasExplicit ? explicit : DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL;
  }

  const chatBlock = chatLines.join("\n\n");
  if (hasExplicit) {
    return `${explicit}\n\n---\nتوضیحات قبلی ارزیابی‌شونده در گفتگو:\n${chatBlock}`;
  }

  return `بر اساس توضیحات ارزیابی‌شونده در گفتگوی زیر و اهداف قفل‌شده، فرم خودارزیابی اولیه را طراحی کن.\n\nگفتگو (ارزیابی‌شونده):\n${chatBlock}`;
};

export const collectEvaluateeChatTextsForSelfAssessmentForm = async (
  prisma,
  {
    companyId,
    assignmentId,
    conversationId,
    isSelfAssessmentFormRequest,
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
    .filter((row) => row.senderRole === "EVALUATEE")
    .filter((row) => !isSelfAssessmentFormRequest(row.content))
    .filter((row) => !isFormResponseContent(row.content))
    .map((row) => String(row.content ?? "").trim())
    .filter(Boolean);
};