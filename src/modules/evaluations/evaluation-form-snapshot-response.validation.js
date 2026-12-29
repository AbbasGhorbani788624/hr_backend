import { createError } from "../../errors/error.js";
import { validateQuestionConfig } from "./evaluation-form-question.validation.js";
import {
  isNormalizedRatingScaleAnswer,
  normalizeRatingScaleAnswer,
} from "./evaluation-rating-scale-response.js";

export const getQuestionsFromFormSchema = (schema, emptyCode = "FORM_SCHEMA_INVALID") => {
  const questions = schema?.questions;
  if (!Array.isArray(questions) || questions.length === 0) {
    throw createError("فرم سؤال ندارد", 422, emptyCode);
  }
  return questions;
};

const normalizeAnswer = (question, questionType, raw) => {
  switch (questionType) {
    case "TEXT":
      return typeof raw === "string" ? raw.trim() : "";
    case "YES_NO":
      if (raw === true || raw === false) return raw;
      if (raw === "true") return true;
      if (raw === "false") return false;
      return null;
    case "SINGLE_CHOICE":
      return typeof raw === "string" ? raw : null;
    case "MULTIPLE_CHOICE":
      return Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : [];
    case "RATING_SCALE":
      return normalizeRatingScaleAnswer(question, raw);
    default:
      return raw;
  }
};

const isAnswerEmpty = (questionType, value) => {
  if (value === null || value === undefined) return true;
  if (questionType === "TEXT") return value === "";
  if (questionType === "MULTIPLE_CHOICE") return value.length === 0;
  if (questionType === "YES_NO") return value === null;
  if (questionType === "SINGLE_CHOICE") return !value;
  if (questionType === "RATING_SCALE") {
    return !isNormalizedRatingScaleAnswer(value);
  }
  return false;
};

export const validateFormSnapshotResponses = (
  schema,
  responsesInput,
  { requiredErrorCode = "FORM_ANSWER_REQUIRED" } = {},
) => {
  const questions = getQuestionsFromFormSchema(schema);
  const responses =
    responsesInput && typeof responsesInput === "object" ? responsesInput : {};
  const normalized = {};

  for (const question of questions) {
    validateQuestionConfig(question.questionType, question.config ?? {});
    const answer = normalizeAnswer(
      question,
      question.questionType,
      responses[question.id],
    );
    if (question.required && isAnswerEmpty(question.questionType, answer)) {
      throw createError(
        `پاسخ سؤال «${question.prompt.slice(0, 40)}» الزامی است`,
        422,
        requiredErrorCode,
      );
    }
    if (!isAnswerEmpty(question.questionType, answer)) {
      if (question.questionType === "SINGLE_CHOICE") {
        const optionIds = new Set((question.config?.options ?? []).map((o) => o.id));
        if (!optionIds.has(answer)) {
          throw createError("گزینه انتخاب‌شده معتبر نیست", 422, "INVALID_ANSWER");
        }
      }
      if (question.questionType === "MULTIPLE_CHOICE") {
        const optionIds = new Set((question.config?.options ?? []).map((o) => o.id));
        for (const id of answer) {
          if (!optionIds.has(id)) {
            throw createError("گزینه انتخاب‌شده معتبر نیست", 422, "INVALID_ANSWER");
          }
        }
      }
      if (question.questionType === "RATING_SCALE") {
        if (!isNormalizedRatingScaleAnswer(answer)) {
          throw createError("امتیاز خارج از بازه مجاز است", 422, "INVALID_ANSWER");
        }
      }
      normalized[question.id] = answer;
    }
  }

  return normalized;
};

export const assertSnapshotIsFinalEvaluation = (snapshot) => {
  if (!snapshot || snapshot.kind !== "FINAL_EVALUATION") {
    throw createError(
      "snapshot باید از نوع ارزیابی نهایی باشد",
      422,
      "INVALID_SNAPSHOT_KIND",
    );
  }
};