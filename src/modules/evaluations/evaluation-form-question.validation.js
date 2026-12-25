import { createError } from "../../errors/error.js";
import { randomUUID } from "node:crypto";

export const ADMIN_FORM_RELATIONSHIPS = [
  "BOTTOM_UP",
  "PEER",
  "INTERNAL_CUSTOMER",
  "EXTERNAL_CUSTOMER",
];

export const assertAdminFormRelationship = (relationship) => {
  if (!ADMIN_FORM_RELATIONSHIPS.includes(relationship)) {
    throw createError(
      "قالب فرم Admin فقط برای روابط غیر TOP_DOWN تعریف می‌شود",
      422,
      "INVALID_FORM_RELATIONSHIP",
    );
  }
};

const normalizeOption = (option, index) => {
  if (typeof option === "string") {
    const label = option.trim();
    if (!label) {
      throw createError(
        `برچسب گزینه ${index + 1} خالی است`,
        422,
        "INVALID_QUESTION_CONFIG",
      );
    }
    return { id: randomUUID(), label };
  }

  const id =
    typeof option?.id === "string" && option.id.length > 0
      ? option.id
      : randomUUID();
  const label = typeof option?.label === "string" ? option.label.trim() : "";
  if (!label) {
    throw createError(
      `برچسب گزینه ${index + 1} خالی است`,
      422,
      "INVALID_QUESTION_CONFIG",
    );
  }
  return { id, label };
};

const normalizeRatingScaleLevel = (level, index) => {
  const rawValue = level?.value ?? level?.score;
  const value = Number(rawValue);
  if (!Number.isInteger(value)) {
    throw createError(
      `مقدار سطح ${index + 1} در مقیاس امتیاز باید عدد صحیح باشد`,
      422,
      "INVALID_QUESTION_CONFIG",
    );
  }
  const label =
    typeof level?.label === "string" ? level.label.trim() : "";
  return { value, label };
};

const ratingScaleFromLevels = (levels) => {
  const parsed = levels.map((level, index) =>
    normalizeRatingScaleLevel(level, index),
  );
  const values = parsed.map((item) => item.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min >= max) {
    throw createError(
      "مقیاس امتیاز باید min و max صحیح با max بزرگ‌تر از min باشد",
      422,
      "INVALID_QUESTION_CONFIG",
    );
  }
  if (max - min > 20) {
    throw createError(
      "بازه مقیاس امتیاز حداکثر ۲۰ واحد است",
      422,
      "INVALID_QUESTION_CONFIG",
    );
  }
  const sorted = [...parsed].sort((a, b) => a.value - b.value);
  const out = { min, max, levels: sorted };
  const minEntry = sorted.find((item) => item.value === min);
  const maxEntry = sorted.find((item) => item.value === max);
  if (minEntry?.label) {
    out.minLabel = minEntry.label;
  }
  if (maxEntry?.label) {
    out.maxLabel = maxEntry.label;
  }
  return out;
};

export const validateQuestionConfig = (questionType, config = {}) => {
  const safeConfig = config && typeof config === "object" ? config : {};

  switch (questionType) {
    case "TEXT":
    case "YES_NO":
      return {};
    case "SINGLE_CHOICE":
    case "MULTIPLE_CHOICE": {
      const options = Array.isArray(safeConfig.options) ? safeConfig.options : [];
      if (options.length < 2) {
        throw createError(
          "حداقل دو گزینه برای سؤال انتخابی لازم است",
          422,
          "INVALID_QUESTION_CONFIG",
        );
      }
      return { options: options.map(normalizeOption) };
    }
    case "RATING_SCALE": {
      const levels = Array.isArray(safeConfig.levels) ? safeConfig.levels : null;
      if (levels && levels.length >= 2) {
        return ratingScaleFromLevels(levels);
      }
      const min = Number(safeConfig.min ?? 1);
      const max = Number(safeConfig.max ?? 5);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max || min < 0) {
        throw createError(
          "مقیاس امتیاز باید min و max صحیح با max بزرگ‌تر از min باشد",
          422,
          "INVALID_QUESTION_CONFIG",
        );
      }
      if (max - min > 20) {
        throw createError(
          "بازه مقیاس امتیاز حداکثر ۲۰ واحد است",
          422,
          "INVALID_QUESTION_CONFIG",
        );
      }
      const out = { min, max };
      if (typeof safeConfig.minLabel === "string" && safeConfig.minLabel.trim()) {
        out.minLabel = safeConfig.minLabel.trim();
      }
      if (typeof safeConfig.maxLabel === "string" && safeConfig.maxLabel.trim()) {
        out.maxLabel = safeConfig.maxLabel.trim();
      }
      return out;
    }
    default:
      throw createError("نوع سؤال نامعتبر است", 422, "INVALID_QUESTION_TYPE");
  }
};

export const normalizeQuestionInput = (raw, index) => {
  const questionType = raw?.questionType;
  const prompt = typeof raw?.prompt === "string" ? raw.prompt.trim() : "";
  if (!prompt) {
    throw createError(
      `متن سؤال ${index + 1} الزامی است`,
      422,
      "INVALID_QUESTION",
    );
  }

  const config = validateQuestionConfig(questionType, raw?.config);
  return {
    sortOrder: index,
    questionType,
    prompt,
    required: raw?.required !== false,
    config,
  };
};

export const assertQuestionsReadyForPublish = (questions) => {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw createError(
      "برای انتشار قالب حداقل یک سؤال لازم است",
      422,
      "TEMPLATE_QUESTIONS_REQUIRED",
    );
  }
  for (let i = 0; i < questions.length; i += 1) {
    validateQuestionConfig(questions[i].questionType, questions[i].config);
    const prompt = typeof questions[i].prompt === "string" ? questions[i].prompt.trim() : "";
    if (!prompt) {
      throw createError(
        `متن سؤال ${i + 1} خالی است`,
        422,
        "INVALID_QUESTION",
      );
    }
  }
};