import { normalizeRatingScale } from "./evaluation-goal-scale.validation.js";
import {
  extractGoalTitleFromPrompt,
  shortWireFieldLabel,
  truncateForGenerativeUiString,
} from "./evaluation-final-form-chat.service.js";

const WIRE_LEVEL_LABEL_MAX = 200;
const WIRE_LEVEL_DESCRIPTION_MAX = 2000;
const WIRE_SUCCESS_CRITERIA_MAX = 2000;

export const buildGoalRatingQuestionConfig = (ratingScale) => {
  const normalized = normalizeRatingScale(ratingScale);
  return {
    min: 1,
    max: 5,
    levels: normalized.levels.map((level) => ({
      value: level.score,
      score: level.score,
      label: level.label,
      description: level.description,
    })),
  };
};

export const extractSuccessCriteriaFromGoalPrompt = (prompt) => {
  const trimmed = String(prompt ?? "").trim();
  const match =
    /(?:معیار موفقیت|توضیحات\s*\/\s*معیار موفقیت):\s*(.+)$/m.exec(trimmed);
  return match?.[1]?.trim() ?? "";
};

export const buildGoalRatingWireField = (question, questionIndex = 0) => {
  const name = String(question.id ?? "").trim();
  const prompt = String(question.prompt ?? "").trim();
  const label = shortWireFieldLabel(prompt, questionIndex, question);
  if (!name || !label) {
    return null;
  }

  const meta = question.metadata ?? {};
  const successCriteria = truncateForGenerativeUiString(
    String(meta.successCriteria ?? "").trim() ||
      extractSuccessCriteriaFromGoalPrompt(prompt),
    WIRE_SUCCESS_CRITERIA_MAX,
  );

  const config = question.config ?? {};
  let levels = [];
  if (Array.isArray(config.levels) && config.levels.length >= 2) {
    levels = config.levels
      .map((level) => {
        const rawValue = level?.value ?? level?.score;
        const numericValue = Number(rawValue);
        if (!Number.isInteger(numericValue)) {
          return null;
        }
        const textLabel = String(level?.label ?? "").trim();
        const description = String(level?.description ?? "").trim();
        if (!textLabel) {
          return null;
        }
        return {
          value: String(numericValue),
          label: truncateForGenerativeUiString(textLabel, WIRE_LEVEL_LABEL_MAX),
          description: description
            ? truncateForGenerativeUiString(description, WIRE_LEVEL_DESCRIPTION_MAX)
            : undefined,
        };
      })
      .filter(Boolean);
  }

  if (!levels.length && config.min !== undefined && config.max !== undefined) {
    try {
      const normalized = normalizeRatingScale({
        levels: Array.from(
          { length: Number(config.max) - Number(config.min) + 1 },
          (_, i) => ({
            score: Number(config.min) + i,
            label: String(i + 1),
            description: String(i + 1),
          }),
        ),
      });
      levels = normalized.levels.map((level) => ({
        value: String(level.score),
        label: truncateForGenerativeUiString(level.label, WIRE_LEVEL_LABEL_MAX),
        description: truncateForGenerativeUiString(
          level.description,
          WIRE_LEVEL_DESCRIPTION_MAX,
        ),
      }));
    } catch {
      levels = [];
    }
  }

  if (!levels.length) {
    return null;
  }

  return {
    fieldType: "goal_rating",
    name,
    label,
    successCriteria: successCriteria || undefined,
    required: question.required !== false,
    levels,
    goalTitle:
      String(meta.goalTitle ?? "").trim() ||
      extractGoalTitleFromPrompt(prompt) ||
      undefined,
  };
};