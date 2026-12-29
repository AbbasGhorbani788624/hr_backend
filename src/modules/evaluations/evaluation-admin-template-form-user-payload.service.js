import {
  isNormalizedRatingScaleAnswer,
  parseRatingScaleScore,
} from "./evaluation-rating-scale-response.js";

const trimString = (value) => {
  if (value == null) {
    return "";
  }
  return String(value).trim();
};

const sortQuestions = (questions) =>
  questions
    .slice()
    .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0));

const normalizeChoiceOptions = (question) => {
  const config = question?.config ?? {};
  const rawOptions = Array.isArray(config.options) ? config.options : [];
  return rawOptions
    .map((option) => {
      if (typeof option === "string") {
        const label = trimString(option);
        return label ? { id: label, label } : null;
      }
      const id = trimString(option?.id) || trimString(option?.label);
      const label = trimString(option?.label);
      if (!label) {
        return null;
      }
      return { id: id || label, label };
    })
    .filter(Boolean);
};

const answerForSingleChoice = (question, raw) => {
  if (raw == null || raw === "") {
    return null;
  }
  const options = normalizeChoiceOptions(question);
  const key = trimString(raw);
  const matched =
    options.find((option) => option.id === key) ??
    options.find((option) => option.label === key);
  if (matched) {
    return { value: matched.id, label: matched.label };
  }
  return { value: key, label: key };
};

const answerForMultipleChoice = (question, raw) => {
  if (raw == null || raw === "") {
    return [];
  }
  const values = Array.isArray(raw) ? raw : [raw];
  return values
    .map((entry) => answerForSingleChoice(question, entry))
    .filter(Boolean);
};

const answerForRatingScale = (question, raw) => {
  if (raw == null || raw === "") {
    return null;
  }
  if (isNormalizedRatingScaleAnswer(raw)) {
    return {
      score: raw.score,
      label: raw.label,
      description: raw.description ?? null,
    };
  }
  const score = parseRatingScaleScore(raw);
  if (score == null) {
    return null;
  }
  return { score, label: String(score), description: null };
};

const answerForQuestion = (question, raw) => {
  const type = String(question.questionType ?? "TEXT");
  if (type === "RATING_SCALE") {
    return answerForRatingScale(question, raw);
  }
  if (type === "SINGLE_CHOICE") {
    return answerForSingleChoice(question, raw);
  }
  if (type === "MULTIPLE_CHOICE") {
    return answerForMultipleChoice(question, raw);
  }
  if (type === "YES_NO") {
    if (raw === true || raw === false) {
      return raw;
    }
    if (raw == null || raw === "") {
      return null;
    }
    const text = trimString(raw).toLowerCase();
    if (text === "yes" || text === "true" || text === "بله") {
      return true;
    }
    if (text === "no" || text === "false" || text === "خیر") {
      return false;
    }
    return String(raw);
  }
  if (raw == null) {
    return null;
  }
  return String(raw);
};

/**
 * Admin-template final form: frozen snapshot questions + submitted answers
 * (not goal-aligned sections).
 *
 * @returns {{ questions: object[] }}
 */
export const buildAdminTemplateFormUserPayload = (schema, responsesInput) => {
  const snapshotQuestions = sortQuestions(
    Array.isArray(schema?.questions) ? schema.questions : [],
  );
  const responses =
    responsesInput && typeof responsesInput === "object" ? responsesInput : {};

  const questions = snapshotQuestions.map((question) => {
    const questionId = String(question.id ?? "");
    return {
      questionId,
      type: String(question.questionType ?? "TEXT"),
      text: trimString(question.prompt),
      required: Boolean(question.required),
      order: Number(question.sortOrder ?? 0),
      config: question.config ?? {},
      answer: answerForQuestion(question, responses[questionId]),
    };
  });

  return { questions };
};