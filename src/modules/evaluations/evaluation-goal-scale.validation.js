import { createError } from "../../errors/error.js";

const REQUIRED_LEVELS = 5;

export const normalizeRatingScale = (raw) => {
  const levels = Array.isArray(raw?.levels) ? raw.levels : null;
  if (!levels || levels.length !== REQUIRED_LEVELS) {
    throw createError(
      `مقیاس پنج‌سطحی باید دقیقاً ${REQUIRED_LEVELS} سطح داشته باشد`,
      422,
      "INVALID_RATING_SCALE",
    );
  }

  const normalized = levels.map((level, index) => {
    const score = Number(level?.score ?? index + 1);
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

  const scores = new Set(normalized.map((l) => l.score));
  if (scores.size !== REQUIRED_LEVELS) {
    throw createError(
      "امتیاز سطح‌ها باید یکتا و از ۱ تا ۵ باشد",
      422,
      "INVALID_RATING_SCALE",
    );
  }

  return { levels: normalized.sort((a, b) => a.score - b.score) };
};

export const goalContentSnapshot = ({ title, successCriteria, ratingScale }) => ({
  title: title.trim(),
  successCriteria: successCriteria.trim(),
  ratingScale,
});