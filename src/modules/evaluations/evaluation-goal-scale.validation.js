import { createError } from "../../errors/error.js";

const REQUIRED_LEVELS = 5;

/** برچسب‌های ثابت مقیاس عملکرد (سطح ۱ تا ۵). */
export const STANDARD_EVALUATION_RATING_LABELS = Object.freeze({
  1: "بسیار کمتر از حد انتظار",
  2: "کمتر از حد انتظار",
  3: "در حد انتظار",
  4: "فراتر از حد انتظار",
  5: "بسیار فراتر از حد انتظار",
});

export const normalizeRatingScale = (raw, options = {}) => {
  const { applyStandardLabels = false } = options;
  const levels = Array.isArray(raw?.levels) ? raw.levels : null;
  if (!levels || levels.length !== REQUIRED_LEVELS) {
    throw createError(
      `مقیاس پنج‌سطحی باید دقیقاً ${REQUIRED_LEVELS} سطح داشته باشد`,
      422,
      "INVALID_RATING_SCALE",
    );
  }

  const normalized = levels.map((level) => {
    const score = Number(level?.score);
    if (!Number.isInteger(score) || score < 1 || score > REQUIRED_LEVELS) {
      throw createError(
        "امتیاز هر سطح باید عدد صحیح ۱ تا ۵ باشد",
        422,
        "INVALID_RATING_SCALE",
      );
    }
    const label = typeof level?.label === "string" ? level.label.trim() : "";
    const description =
      typeof level?.description === "string" ? level.description.trim() : "";
    if (!label) {
      throw createError(
        `برچسب سطح ${score} الزامی است`,
        422,
        "INVALID_RATING_SCALE",
      );
    }
    if (!description) {
      throw createError(
        `شرح سطح ${score} الزامی است`,
        422,
        "INVALID_RATING_SCALE",
      );
    }
    return { score, label, description };
  });

  const sorted = normalized.sort((a, b) => a.score - b.score);
  for (let expected = 1; expected <= REQUIRED_LEVELS; expected += 1) {
    if (sorted[expected - 1]?.score !== expected) {
      throw createError(
        "امتیاز سطح‌ها باید دقیقاً شامل ۱، ۲، ۳، ۴ و ۵ بدون تکرار باشد",
        422,
        "INVALID_RATING_SCALE",
      );
    }
  }

  if (!applyStandardLabels) {
    return { levels: sorted };
  }

  return {
    levels: sorted.map((level) => ({
      score: level.score,
      label: STANDARD_EVALUATION_RATING_LABELS[level.score],
      description: level.description,
    })),
  };
};

export const normalizeAiSuggestedRatingScale = (raw) =>
  normalizeRatingScale(raw, { applyStandardLabels: true });

export const goalContentSnapshot = ({ title, successCriteria, ratingScale }) => ({
  title: title.trim(),
  successCriteria: successCriteria.trim(),
  ratingScale,
});