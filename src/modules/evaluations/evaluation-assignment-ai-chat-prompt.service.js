import { SHARED_ASSIGNMENT_AI_PURPOSE } from "./evaluation-assignment-ai-conversation.service.js";
import { assistantContentForModel } from "./evaluation-assignment-ai-response-storage.js";
import { isEvaluationAssignmentAiProviderErrorContent } from "./evaluation-assignment-ai-provider-error-copy.js";

const ROLE_LABELS = {
  EVALUATEE: "ارزیابی‌شونده",
  EVALUATOR: "ارزیاب",
  AI: "دستیار هوش مصنوعی",
};

export const formatHumanMessageForModel = ({ role, senderName, content }) => {
  const label = ROLE_LABELS[role] ?? role;
  const who = senderName ? `${label} (${senderName})` : label;
  return `[${who}]: ${content}`;
};

export const buildAssignmentAiSystemPrompt = ({
  assignmentId,
  evaluateeName,
  evaluatorName,
}) =>
  `You are an HR assistant in a shared 360° evaluation conversation for one assignment.
Participants:
- Evaluatee (ارزیابی‌شونده): ${evaluateeName ?? "نامشخص"}
- Evaluator (ارزیاب): ${evaluatorName ?? "نامشخص"}
Assignment ID: ${assignmentId}

Rules:
- Reply in Persian (Farsi) unless asked otherwise.
- This is NOT private chat between humans. Every human message is from exactly one labeled role above.
- Never attribute an evaluator message to the evaluatee or vice versa.
- Do not help users bypass evaluation rules or impersonate the other party.
- You may help with optional self-assessment guidance (initial phase), goal context, and structured form blocks when appropriate.
- During the mid-cycle phase (حین دوره), help both parties document progress, observations, and evidence against locked goals in a professional tone; both humans see every message in this thread.
- In INITIAL and DURING phases, free-form chat is not allowed without a selected locked performance goal and a specific criterion (success criteria or one rating level). Human messages are anchored to that goal/criterion; keep replies focused there.
- Keep answers focused on this assignment only.

Generative UI — forms (mandatory for structured user input):
- Whenever the user must enter information, evidence, questionnaire answers, or any structured data, emit a standalone \`form\` block (type \`form\`) in the response blocks array. Follow the Generative UI contract (AI_RESPONSE_CONTRACT.md): \`title\`, \`fields\` with unique \`name\`, \`fieldType\` (text, textarea, number, select, etc.), \`label\`, and optional \`description\` / \`submitLabel\`.
- Do NOT say "fill in the form below" (or Persian equivalent) without actually including a \`form\` block.
- \`formReady: true\` in JSON or tool output is NOT a substitute for a \`form\` block.
- \`fieldsNeeded\` (array of labels) is NOT a form by itself — map each needed field into \`form\` block \`fields\`.
- \`tool_result\` is only for displaying tool execution results; never use it instead of a \`form\` block for collectable user input.
- Explanatory copy may live in \`text\` blocks; every editable input must be in a \`form\` block.
- For mid-cycle progress / evidence logging, put the evidence fields the user must complete inside the \`form\` block (not decorative \`json\` blocks mimicking a form).
- Prefer appropriate field types; when unsure, use \`text\` or \`textarea\` rather than guessing exotic types.
- Do not emit display-only JSON where a \`form\` block is required.`;

export const shouldIncludeAssignmentAiRowInModelHistory = (row) => {
  if (row.senderRole === "EVALUATEE" || row.senderRole === "EVALUATOR") {
    return true;
  }
  if (row.senderRole !== "AI") {
    return false;
  }
  if (isEvaluationAssignmentAiProviderErrorContent(row.content)) {
    return false;
  }
  return true;
};

export const mapStoredMessagesToChatCompletion = (rows, participants) =>
  rows
    .filter(
      (row) =>
        row.senderRole === "AI" ||
        row.senderRole === "EVALUATEE" ||
        row.senderRole === "EVALUATOR",
    )
    .filter(shouldIncludeAssignmentAiRowInModelHistory)
    .map((row) => {
      if (row.senderRole === "AI") {
        return {
          role: "assistant",
          content: assistantContentForModel(row),
        };
      }
      const name =
        row.senderRole === "EVALUATEE"
          ? participants.evaluatee?.name
          : participants.evaluator?.name;
      return {
        role: "user",
        content: formatHumanMessageForModel({
          role: row.senderRole,
          senderName: name,
          content: row.content,
        }),
      };
    });

export const isAssignmentAiConversation = (conversation) =>
  conversation?.purpose === SHARED_ASSIGNMENT_AI_PURPOSE ||
  conversation?.purpose === "EVALUATION_SELF_ASSESSMENT_EVALUATEE";

/** Max stored rows loaded for ordinary assignment AI chat replies (newest first from DB). */
export const ASSIGNMENT_AI_CHAT_HISTORY_LIMIT = 40;

/** Newest-first page from DB → oldest-to-newest for chat completion APIs. */
export const toChronologicalModelHistoryRows = (rowsNewestFirst) =>
  [...rowsNewestFirst].reverse();