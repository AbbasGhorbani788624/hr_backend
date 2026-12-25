import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { buildGoalRatingQuestionConfig } from "./evaluation-goal-form-wire.service.js";

/** ثابت در schema؛ پاسخ در همان آبجکت responses ذخیره می‌شود. */
export const SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID =
  "self_assessment_supplementary_note";

const buildRatingScaleConfig = (ratingScale) =>
  buildGoalRatingQuestionConfig(ratingScale);

export const defaultGoalSelfAssessmentQuestionPrompt = (goal) => {
  const title = String(goal.title ?? "").trim();
  const criteria = String(goal.successCriteria ?? "").trim();
  const parts = [
    `هدف: ${title}`,
    criteria ? `معیار موفقیت: ${criteria}` : null,
    "بر اساس مقیاس توافق‌شده، عملکرد خود را در این هدف ارزیابی کنید.",
  ].filter(Boolean);
  return parts.join("\n");
};

/**
 * فرم خودارزیابی قطعی از اهداف قفل‌شده: یک سؤال RATING_SCALE per goal + textarea اختیاری.
 */
export const buildGoalAlignedSelfAssessmentSchema = (lockedGoals) => {
  const goals = Array.isArray(lockedGoals) ? lockedGoals : [];
  if (!goals.length) {
    throw new Error("GOALS_REQUIRED");
  }

  const goalQuestions = goals.map((goal, index) => {
    const goalTitle = String(goal.title ?? "").trim();
    const successCriteria = String(goal.successCriteria ?? "").trim();
    return {
      id: String(goal.id ?? randomUUID()),
      sortOrder: index,
      questionType: "RATING_SCALE",
      prompt: defaultGoalSelfAssessmentQuestionPrompt(goal),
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
    id: SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
    sortOrder: goalQuestions.length,
    questionType: "TEXT",
    prompt: "توضیحات تکمیلی (اختیاری)",
    required: false,
    config: {},
  };

  return {
    title: "خودارزیابی",
    questions: [...goalQuestions, supplementary],
  };
};

const DEFAULT_SUPPLEMENTARY_PROMPT = "توضیحات تکمیلی (اختیاری)";

/**
 * اسکیما از خروجی AI: متن سؤال هر هدف از مدل؛ مقیاس امتیاز و شناسه‌ها از اهداف قفل‌شده.
 */
export const buildGoalAlignedSelfAssessmentSchemaFromAiPrompts = (
  lockedGoals,
  { title, goalQuestionPrompts, supplementaryPrompt } = {},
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
      "SELF_ASSESSMENT_AI_GOAL_PROMPT_COUNT",
    );
  }

  const goalQuestions = goals.map((goal, index) => {
    const goalTitle = String(goal.title ?? "").trim();
    const aiPrompt = String(prompts[index] ?? "").trim();
    return {
      id: String(goal.id ?? randomUUID()),
      sortOrder: index,
      questionType: "RATING_SCALE",
      prompt: aiPrompt || defaultGoalSelfAssessmentQuestionPrompt(goal),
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
    id: SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
    sortOrder: goalQuestions.length,
    questionType: "TEXT",
    prompt:
      String(supplementaryPrompt ?? "").trim() || DEFAULT_SUPPLEMENTARY_PROMPT,
    required: false,
    config: {},
  };

  return {
    title: String(title ?? "خودارزیابی").trim() || "خودارزیابی",
    questions: [...goalQuestions, supplementary],
  };
};
