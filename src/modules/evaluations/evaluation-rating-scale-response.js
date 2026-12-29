/**
 * Normalizes RATING_SCALE answers to the selected level card payload
 * (score + label + description) and optional goal context from question metadata.
 */

const trimOrNull = (value) => {
  if (value == null) {
    return null;
  }
  const text = String(value).trim();
  return text === "" ? null : text;
};

export const parseRatingScaleScore = (raw) => {
  if (raw == null || raw === "") {
    return null;
  }
  if (typeof raw === "object" && !Array.isArray(raw)) {
    const fromObject = Number(raw.score);
    if (Number.isInteger(fromObject)) {
      return fromObject;
    }
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "") {
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && parsed.score != null) {
        const nested = Number(parsed.score);
        if (Number.isInteger(nested)) {
          return nested;
        }
      }
    } catch {
      // fall through
    }
  }
  const direct = Number(raw);
  return Number.isInteger(direct) ? direct : null;
};

const findLevelInConfig = (config, score) => {
  const levels = Array.isArray(config?.levels) ? config.levels : [];
  for (const level of levels) {
    const levelScore = Number(level?.value ?? level?.score);
    if (levelScore === score) {
      return level;
    }
  }
  return null;
};

const fallbackLabelForScore = (config, score) => {
  const min = config?.min ?? 1;
  const max = config?.max ?? 5;
  if (score === min && trimOrNull(config?.minLabel)) {
    return config.minLabel.trim();
  }
  if (score === max && trimOrNull(config?.maxLabel)) {
    return config.maxLabel.trim();
  }
  return String(score);
};

/**
 * @returns {null | { score: number, label: string, description: string | null, goalTitle?: string, successCriteria?: string }}
 */
export const normalizeRatingScaleAnswer = (question, raw) => {
  const score = parseRatingScaleScore(raw);
  if (score == null) {
    return null;
  }

  const config = question?.config ?? {};
  const min = config.min ?? 1;
  const max = config.max ?? 5;
  if (score < min || score > max) {
    return null;
  }

  const level = findLevelInConfig(config, score);
  const label = trimOrNull(level?.label) ?? fallbackLabelForScore(config, score);
  const description = trimOrNull(level?.description);

  const meta = question?.metadata ?? {};
  const goalTitle = trimOrNull(meta.goalTitle);
  const successCriteria = trimOrNull(meta.successCriteria);

  const payload = {
    score,
    label,
    description,
  };
  if (goalTitle) {
    payload.goalTitle = goalTitle;
  }
  if (successCriteria) {
    payload.successCriteria = successCriteria;
  }
  return payload;
};

export const isNormalizedRatingScaleAnswer = (value) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Number.isInteger(Number(value.score)) &&
  typeof value.label === "string" &&
  value.label.trim() !== "";

/** Expands legacy integer answers using the form schema (for AI payloads / reads). */
export const expandFormSnapshotResponses = (schema, responsesInput) => {
  const questions = Array.isArray(schema?.questions) ? schema.questions : [];
  if (!questions.length) {
    return responsesInput && typeof responsesInput === "object" ? { ...responsesInput } : {};
  }
  const responses =
    responsesInput && typeof responsesInput === "object" ? { ...responsesInput } : {};

  for (const question of questions) {
    if (question.questionType !== "RATING_SCALE") {
      continue;
    }
    const current = responses[question.id];
    if (current === undefined) {
      continue;
    }
    if (isNormalizedRatingScaleAnswer(current)) {
      continue;
    }
    const normalized = normalizeRatingScaleAnswer(question, current);
    if (normalized) {
      responses[question.id] = normalized;
    }
  }
  return responses;
};