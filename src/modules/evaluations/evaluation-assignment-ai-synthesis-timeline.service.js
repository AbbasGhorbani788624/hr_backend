import { extractPlainTextFromLegacyBlocks } from "../ai-core/block-text.js";
import {
  FINAL_FORM_REQUEST_PREFIX,
  SELF_ASSESSMENT_FORM_REQUEST_PREFIX,
} from "./evaluation-assignment-ai-conversation.service.js";
import { isFinalFormRequestContent } from "./evaluation-final-form-chat.service.js";
import { legacyBlocksFromStored } from "./evaluation-assignment-ai-response-storage.js";

const isSelfAssessmentFormRequest = (content) =>
  String(content ?? "")
    .trimStart()
    .startsWith(SELF_ASSESSMENT_FORM_REQUEST_PREFIX);

const isHiddenSelfAssessmentFormTriggerMessage = (row) =>
  row.senderRole === "EVALUATEE" && isSelfAssessmentFormRequest(row.content);

const isHiddenFinalFormTriggerMessage = (row) =>
  row.senderRole === "EVALUATOR" &&
  (isFinalFormRequestContent(row.content) ||
    String(row.content ?? "")
      .trimStart()
      .startsWith(FINAL_FORM_REQUEST_PREFIX));

const SELF_ASSESSMENT_FORM_SILENT_AI = new Set([
  "فرم خودارزیابی بر اساس اهداف عملکردی قفل‌شده آماده است. برای هر هدف سطح عملکرد خود را انتخاب کنید و در صورت نیاز توضیح تکمیلی بنویسید.",
  "فرم خودارزیابی بر اساس اهداف این تخصیص تولید شد. ارزیابی‌شونده می‌تواند پاسخ‌ها را در بخش خودارزیابی تکمیل و ارسال کند.",
  "فرم خودارزیابی از قبل آماده است. می‌توانید پاسخ‌ها را تکمیل و ارسال کنید.",
  "فرم خودارزیابی قبلاً ارسال شده است. برای بازبینی، پاسخ‌های نهایی در بخش خودارزیابی نمایش داده می‌شوند.",
]);

const isHiddenSelfAssessmentFormAiMessage = (row) =>
  row.senderRole === "AI" &&
  Boolean(row.humanMessageId) &&
  SELF_ASSESSMENT_FORM_SILENT_AI.has(String(row.content ?? "").trim());

/** همان فیلتر timeline چت؛ برای synthesis نیز اعمال می‌شود. */
export const shouldIncludeAssignmentAiMessageInSynthesis = (row) =>
  !isHiddenSelfAssessmentFormTriggerMessage(row) &&
  !isHiddenFinalFormTriggerMessage(row) &&
  !isHiddenSelfAssessmentFormAiMessage(row);

export const extractAssignmentAiMessageText = (row) => {
  const plain = String(row.content ?? "").trim();
  if (row.senderRole === "AI" && row.responseBlocks) {
    const legacy = legacyBlocksFromStored(row.responseBlocks);
    const fromBlocks = extractPlainTextFromLegacyBlocks(legacy ?? []);
    if (String(fromBlocks ?? "").trim()) {
      return String(fromBlocks).trim();
    }
  }
  return plain;
};

const phaseWindowsFromAssignment = (phases) => {
  const windows = {};
  for (const row of Array.isArray(phases) ? phases : []) {
    windows[row.phase] = {
      opensAt: new Date(row.opensAt),
      closesAt: new Date(row.closesAt),
    };
  }
  return windows;
};

export const resolveAssignmentPhaseAt = (phases, createdAt) => {
  const windows = phaseWindowsFromAssignment(phases);
  const t = new Date(createdAt);
  const order = ["INITIAL", "DURING", "FINAL"];
  for (const name of order) {
    const window = windows[name];
    if (window && t >= window.opensAt && t < window.closesAt) {
      return name;
    }
  }
  let last = "INITIAL";
  for (const name of order) {
    const window = windows[name];
    if (window && t >= window.opensAt) {
      last = name;
    }
  }
  return last;
};

const mapRole = (senderRole) => {
  if (senderRole === "AI") {
    return "AI";
  }
  if (senderRole === "EVALUATOR") {
    return "EVALUATOR";
  }
  if (senderRole === "EVALUATEE") {
    return "EVALUATEE";
  }
  return String(senderRole ?? "UNKNOWN");
};

/**
 * @returns {{ initial: object[], during: object[], final: object[] }}
 */
export const buildTopDownSynthesisConversationPayload = ({
  assignmentPhases,
  aiMessages,
  duringInteractions,
}) => {
  const buckets = {
    initial: [],
    during: [],
    final: [],
  };

  for (const row of Array.isArray(aiMessages) ? aiMessages : []) {
    if (!shouldIncludeAssignmentAiMessageInSynthesis(row)) {
      continue;
    }
    const text = extractAssignmentAiMessageText(row);
    if (!text) {
      continue;
    }
    const phase = resolveAssignmentPhaseAt(assignmentPhases, row.createdAt);
    const entry = {
      role: mapRole(row.senderRole),
      at: row.createdAt?.toISOString?.() ?? null,
      text,
    };
    if (phase === "FINAL" && entry.role === "EVALUATEE") {
      continue;
    }
    if (phase === "INITIAL") {
      buckets.initial.push(entry);
    } else if (phase === "DURING") {
      buckets.during.push(entry);
    } else {
      buckets.final.push(entry);
    }
  }

  for (const row of Array.isArray(duringInteractions) ? duringInteractions : []) {
    const text = String(row.publishedContent ?? row.processedContent ?? "").trim();
    if (!text) {
      continue;
    }
    buckets.during.push({
      role: row.participantRole === "EVALUATOR" ? "EVALUATOR" : "EVALUATEE",
      at: row.createdAt?.toISOString?.() ?? null,
      text,
      source: "duringInteraction",
    });
  }

  const sortByAt = (left, right) =>
    String(left.at ?? "").localeCompare(String(right.at ?? ""));
  buckets.initial.sort(sortByAt);
  buckets.during.sort(sortByAt);
  buckets.final.sort(sortByAt);

  return buckets;
};