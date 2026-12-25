import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { buildGoalRatingQuestionConfig } from "./evaluation-goal-form-wire.service.js";

export const FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID =
  "final_evaluation_supplementary_note";

const buildRatingScaleConfig = (ratingScale) =>
  buildGoalRatingQuestionConfig(ratingScale);

const goalQuestionPrompt = (goal, audience) => {
  const title = String(goal.title ?? "").trim();
  const criteria = String(goal.successCriteria ?? "").trim();
  const instruction =
    audience === "EVALUATEE"
      ? "بر اساس مقیاس توافق‌شده، عملکرد خود را در این هدف ارزیابی کنید."
      : "بر اساس مقیاس توافق‌شده، عملکرد ارزیابی‌شونده را در این هدف ارزیابی کنید.";
  const parts = [
    `هدف: ${title}`,
    criteria ? `توضیحات / معیار موفقیت: ${criteria}` : null,
    instruction,
  ].filter(Boolean);
  return parts.join("\n");
};

/**
 * فرم نهایی قطعی از اهداف قفل‌شده: یک سؤال RATING_SCALE per goal + textarea اختیاری.
 * @param {"EVALUATOR" | "EVALUATEE"} audience
 */
export const buildGoalAlignedFinalEvaluationSchema = (
  lockedGoals,
  { audience = "EVALUATOR" } = {},
) => {
  const goals = Array.isArray(lockedGoals) ? lockedGoals : [];
  if (!goals.length) {
    throw new Error("GOALS_REQUIRED");
  }

  const title =
    audience === "EVALUATEE"
      ? "خودارزیابی نهایی بر اساس اهداف عملکردی"
      : "ارزیابی نهایی بر اساس اهداف عملکردی";

  const goalQuestions = goals.map((goal, index) => {
    const goalTitle = String(goal.title ?? "").trim();
    const successCriteria = String(goal.successCriteria ?? "").trim();
    return {
      id: String(goal.id ?? randomUUID()),
      sortOrder: index,
      questionType: "RATING_SCALE",
      prompt: goalQuestionPrompt(goal, audience),
      required: true,
      config: buildRatingScaleConfig(goal.ratingScale),
      metadata: {
        goalId: goal.id,
        goalSortOrder: goal.sortOrder ?? index,
        goalTitle,
        successCriteria,
      },
    };
  });

  const supplementary = {
    id: FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID,
    sortOrder: goalQuestions.length,
    questionType: "TEXT",
    prompt:
      "اگر توضیح تکمیلی دارید، اینجا بنویسید (اختیاری). این فیلد بخشی از همان فرم ارزیابی نهایی است.",
    required: false,
    config: {},
  };

  return {
    title,
    questions: [...goalQuestions, supplementary],
  };
};

const DEFAULT_FINAL_SUPPLEMENTARY_PROMPT =
  "اگر توضیح تکمیلی دارید، اینجا بنویسید (اختیاری). این فیلد بخشی از همان فرم ارزیابی نهایی است.";

/**
 * اسکیما از خروجی AI: متن سؤال هر هدف؛ مقیاس از اهداف قفل‌شده.
 * @param {"EVALUATOR" | "EVALUATEE"} audience
 */
export const buildGoalAlignedFinalEvaluationSchemaFromAiPrompts = (
  lockedGoals,
  { title, goalQuestionPrompts, supplementaryPrompt, audience = "EVALUATOR" } = {},
) => {
  const goals = Array.isArray(lockedGoals) ? lockedGoals : [];
  if (!goals.length) {
    throw createError("هدف قفل‌شده وجود ندارد", 422, "GOALS_REQUIRED");
  }

  const prompts = Array.isArray(goalQuestionPrompts) ? goalQuestionPrompts : [];
  if (prompts.length !== goals.length) {
    throw createError(
      "تعداد سؤال‌های AI با اهداف قفل‌شده برابر نیست",
      422,
      "FINAL_FORM_AI_GOAL_PROMPT_COUNT",
    );
  }

  const defaultTitle =
    audience === "EVALUATEE"
      ? "خودارزیابی نهایی بر اساس اهداف عملکردی"
      : "ارزیابی نهایی بر اساس اهداف عملکردی";

  const goalQuestions = goals.map((goal, index) => {
    const goalTitle = String(goal.title ?? "").trim();
    const aiPrompt = String(prompts[index] ?? "").trim();
    return {
      id: String(goal.id ?? randomUUID()),
      sortOrder: index,
      questionType: "RATING_SCALE",
      prompt: aiPrompt || goalQuestionPrompt(goal, audience),
      required: true,
      config: buildRatingScaleConfig(goal.ratingScale),
      metadata: {
        goalId: goal.id,
        goalSortOrder: goal.sortOrder ?? index,
        goalTitle,
      },
    };
  });

  const supplementary = {
    id: FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID,
    sortOrder: goalQuestions.length,
    questionType: "TEXT",
    prompt:
      String(supplementaryPrompt ?? "").trim() || DEFAULT_FINAL_SUPPLEMENTARY_PROMPT,
    required: false,
    config: {},
  };

  return {
    title: String(title ?? defaultTitle).trim() || defaultTitle,
    questions: [...goalQuestions, supplementary],
  };
};