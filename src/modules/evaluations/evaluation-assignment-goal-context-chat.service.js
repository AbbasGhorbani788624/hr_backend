import { createError } from "../../errors/error.js";
import { mapEvaluationGoal } from "./evaluation.serialization.js";
import { normalizeRatingScale } from "./evaluation-goal-scale.validation.js";
import { isAssignmentAiFormResponseContent } from "./evaluation-assignment-ai-form-ownership.service.js";
import {
  FINAL_FORM_REQUEST_PREFIX,
  SELF_ASSESSMENT_FORM_REQUEST_PREFIX,
} from "./evaluation-assignment-ai-conversation.service.js";

export const GOAL_CHAT_CRITERION_SUCCESS = "SUCCESS";
export const GOAL_CHAT_CRITERION_LEVEL = "LEVEL";

const isSelfAssessmentFormRequest = (content) =>
  String(content ?? "")
    .trimStart()
    .startsWith(SELF_ASSESSMENT_FORM_REQUEST_PREFIX);

const isFinalFormRequest = (content) =>
  String(content ?? "")
    .trimStart()
    .startsWith(FINAL_FORM_REQUEST_PREFIX);

export const isGoalAnchoredChatPhase = (assignment) => {
  if (assignment?.status !== "ACTIVE") {
    return false;
  }
  return assignment.currentPhase === "INITIAL" || assignment.currentPhase === "DURING";
};

export const isExemptFromGoalContextChat = ({
  content,
  replyToAiMessageId,
  retryHumanMessageId,
}) => {
  if (retryHumanMessageId) {
    return true;
  }
  const trimmed = String(content ?? "").trim();
  if (!trimmed) {
    return true;
  }
  if (isSelfAssessmentFormRequest(trimmed)) {
    return true;
  }
  if (isFinalFormRequest(trimmed)) {
    return true;
  }
  if (isAssignmentAiFormResponseContent(trimmed)) {
    return true;
  }
  if (replyToAiMessageId) {
    return true;
  }
  return false;
};

export const parseGoalChatContextInput = (raw) => {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const goalId = String(raw.goalId ?? "").trim();
  const kind = String(raw.criterionKind ?? "").trim();
  if (!goalId) {
    return null;
  }
  if (kind === GOAL_CHAT_CRITERION_SUCCESS) {
    return { goalId, criterionKind: GOAL_CHAT_CRITERION_SUCCESS, levelScore: null };
  }
  if (kind === GOAL_CHAT_CRITERION_LEVEL) {
    const levelScore = Number(raw.levelScore);
    if (!Number.isInteger(levelScore) || levelScore < 1 || levelScore > 5) {
      return null;
    }
    return { goalId, criterionKind: GOAL_CHAT_CRITERION_LEVEL, levelScore };
  }
  return null;
};

export const loadLockedGoalForChatContext = async (
  prisma,
  { companyId, assignmentId, goalId },
) => {
  const row = await prisma.evaluationGoal.findFirst({
    where: {
      companyId,
      assignmentId,
      id: goalId,
      status: "LOCKED",
    },
  });
  if (!row) {
    throw createError(
      "هدف عملکردی معتبر برای گفتگو یافت نشد",
      422,
      "GOAL_CHAT_GOAL_NOT_FOUND",
    );
  }
  return mapEvaluationGoal(row);
};

export const resolveGoalChatCriterionPresentation = (goal, context) => {
  if (context.criterionKind === GOAL_CHAT_CRITERION_SUCCESS) {
    const text = String(goal.successCriteria ?? "").trim();
    return {
      label: "معیار موفقیت",
      body: text || "—",
    };
  }
  const scale = normalizeRatingScale(goal.ratingScale);
  const level = scale.levels.find((l) => l.score === context.levelScore);
  if (!level) {
    throw createError("سطح معیار نامعتبر است", 422, "GOAL_CHAT_LEVEL_INVALID");
  }
  return {
    label: `سطح ${level.score}: ${level.label}`,
    body: level.description,
  };
};

export const formatGoalContextStoredHumanContent = ({
  goalTitle,
  criterionLabel,
  criterionBody,
  userMessage,
}) => {
  const title = String(goalTitle ?? "").trim() || "هدف عملکردی";
  const message = String(userMessage ?? "").trim();
  return [
    `🎯 هدف: ${title}`,
    `📏 معیار: ${criterionLabel}`,
    criterionBody ? `(${criterionBody})` : null,
    "",
    message,
  ]
    .filter((line) => line !== null)
    .join("\n");
};

export const assertGoalContextChatMessage = async (
  prisma,
  {
    assignment,
    companyId,
    assignmentId,
    content,
    goalChatContext,
    replyToAiMessageId,
    retryHumanMessageId,
  },
) => {
  if (!isGoalAnchoredChatPhase(assignment)) {
    return null;
  }
  if (
    isExemptFromGoalContextChat({
      content,
      replyToAiMessageId,
      retryHumanMessageId,
    })
  ) {
    return null;
  }

  const parsed = parseGoalChatContextInput(goalChatContext);
  if (!parsed) {
    throw createError(
      "برای گفتگو باید یک هدف عملکردی و معیار آن را انتخاب کنید",
      422,
      "GOAL_CHAT_CONTEXT_REQUIRED",
    );
  }

  const userMessage = String(content ?? "").trim();
  if (!userMessage || userMessage.length < 2) {
    throw createError(
      "پس از انتخاب معیار، توضیح خود را بنویسید",
      422,
      "GOAL_CHAT_MESSAGE_REQUIRED",
    );
  }

  const goal = await loadLockedGoalForChatContext(prisma, {
    companyId,
    assignmentId,
    goalId: parsed.goalId,
  });
  const criterion = resolveGoalChatCriterionPresentation(goal, parsed);

  return {
    goal,
    context: parsed,
    criterion,
    storedContent: formatGoalContextStoredHumanContent({
      goalTitle: goal.title,
      criterionLabel: criterion.label,
      criterionBody: criterion.body,
      userMessage,
    }),
    modelContextNote: [
      "Goal-anchored chat message:",
      `Goal: ${goal.title}`,
      `Success criteria: ${goal.successCriteria ?? ""}`,
      `Discussed criterion: ${criterion.label}`,
      `Criterion detail: ${criterion.body}`,
      `User message: ${userMessage}`,
    ].join("\n"),
  };
};

export const appendGoalContextToSystemPrompt = (basePrompt, goalContextMeta) => {
  if (!goalContextMeta?.modelContextNote) {
    return basePrompt;
  }
  return `${basePrompt}

Latest message context (stay on this goal and criterion):
${goalContextMeta.modelContextNote}`;
};