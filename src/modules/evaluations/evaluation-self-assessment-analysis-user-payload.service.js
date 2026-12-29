import { createError } from "../../errors/error.js";
import { SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID } from "./evaluation-self-assessment-goal-form.service.js";
import { parseRatingScaleScore } from "./evaluation-rating-scale-response.js";

const trimString = (value) => {
  if (value == null) {
    return "";
  }
  return String(value).trim();
};

const isGoalRatingQuestion = (question, supplementaryNoteQuestionId) => {
  if (question?.questionType !== "RATING_SCALE") {
    return false;
  }
  if (String(question.id ?? "") === supplementaryNoteQuestionId) {
    return false;
  }
  const meta = question.metadata ?? {};
  if (String(meta.goalId ?? "").trim()) {
    return true;
  }
  return String(question.id ?? "").trim() !== "";
};

const sortQuestions = (questions) =>
  questions
    .slice()
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0));

/**
 * @returns {{ score: number, title: string, description: string }[]}
 */
export const buildRatingScaleOptionsFromQuestion = (question) => {
  const config = question?.config ?? {};
  const levels = Array.isArray(config.levels) ? config.levels : [];
  const options = [];

  for (const level of levels) {
    const score = Number(level?.value ?? level?.score);
    if (!Number.isInteger(score)) {
      continue;
    }
    const title = trimString(level?.label);
    if (!title) {
      continue;
    }
    options.push({
      score,
      title,
      description: trimString(level?.description),
    });
  }

  return options;
};

/**
 * Selection is always the option row matching the stored score (single source of truth).
 * @returns {{ score: number, title: string, description: string }}
 */
export const buildRatingScaleSelectionFromQuestion = (question, rawAnswer) => {
  const score = parseRatingScaleScore(rawAnswer);
  if (score == null) {
    throw createError(
      "پاسخ امتیازی هدف برای تحلیل AI یافت نشد",
      422,
      "SELF_ASSESSMENT_ANALYSIS_PAYLOAD_INCOMPLETE",
    );
  }

  const options = buildRatingScaleOptionsFromQuestion(question);
  const matched = options.find((option) => option.score === score);
  if (!matched) {
    throw createError(
      "امتیاز ثبت‌شده با مقیاس فرم هم‌خوان نیست",
      422,
      "SELF_ASSESSMENT_ANALYSIS_PAYLOAD_INVALID_SCORE",
    );
  }

  return {
    score: matched.score,
    title: matched.title,
    description: matched.description,
  };
};

/**
 * @param {object} schema — formSnapshot.schema
 * @param {Record<string, unknown>} responses — submitted / expanded responses
 */
export const buildGoalAlignedFormUserPayload = (
  schema,
  responsesInput,
  {
    supplementaryNoteQuestionId = SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
    defaultFormTitle = "خودارزیابی",
  } = {},
) => {
  const questions = Array.isArray(schema?.questions) ? schema.questions : [];
  const responses =
    responsesInput && typeof responsesInput === "object" ? responsesInput : {};

  const goalQuestions = sortQuestions(questions).filter((question) =>
    isGoalRatingQuestion(question, supplementaryNoteQuestionId),
  );

  const sections = goalQuestions.map((question) => {
    const meta = question.metadata ?? {};
    const goalId = trimString(meta.goalId) || trimString(question.id);
    const title = trimString(meta.goalTitle);
    const description = trimString(meta.successCriteria);

    if (!goalId || !title) {
      throw createError(
        "اطلاعات هدف در snapshot فرم ناقص است",
        422,
        "SELF_ASSESSMENT_ANALYSIS_PAYLOAD_INVALID_SCHEMA",
      );
    }

    const options = buildRatingScaleOptionsFromQuestion(question);
    if (options.length < 2) {
      throw createError(
        "مقیاس ارزیابی هدف در snapshot فرم ناقص است",
        422,
        "SELF_ASSESSMENT_ANALYSIS_PAYLOAD_INVALID_SCHEMA",
      );
    }

    const answerKey = String(question.id ?? "");
    const selection = buildRatingScaleSelectionFromQuestion(
      question,
      responses[answerKey],
    );

    return {
      goalId,
      title,
      description,
      options,
      selection,
    };
  });

  const noteRaw = responses[supplementaryNoteQuestionId];
  const supplementaryNote =
    typeof noteRaw === "string" ? noteRaw.trim() : "";

  return {
    formTitle: trimString(schema?.title) || defaultFormTitle,
    sections,
    supplementaryNote,
  };
};

export const buildSelfAssessmentAnalysisUserPayload = (schema, responsesInput) =>
  buildGoalAlignedFormUserPayload(schema, responsesInput, {
    supplementaryNoteQuestionId: SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
    defaultFormTitle: "خودارزیابی",
  });