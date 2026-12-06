import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";

const measurementTypes = new Set(["NUMERIC", "PERCENTAGE", "SCORE", "QUALITATIVE"]);
const directions = new Set(["INCREASE", "DECREASE", "MAINTAIN"]);
const dataSources = new Set(["INTERNAL", "MANAGEMENT", "SURVEY", "MANUAL", "OTHER"]);
const frequencies = new Set([
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
  "END_OF_PERIOD",
]);
const achievementLevels = new Set([
  "NOT_ACHIEVED",
  "PARTIALLY_ACHIEVED",
  "ACHIEVED",
  "EXCEEDED",
]);
const initialStatuses = new Set(["DRAFT", "ACTIVE"]);

const parseIsoDate = (value, fieldLabel) => {
  if (value == null || value === "") {
    return null;
  }
  const text = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw createError(`${fieldLabel} معتبر نیست`, 400, "GOAL_INVALID_DATE");
  }
  return text;
};

const parseDecimal = (value, fieldLabel, { required = false } = {}) => {
  if (value == null || value === "") {
    if (required) {
      throw createError(`${fieldLabel} الزامی است`, 400, "GOAL_INVALID_NUMBER");
    }
    return null;
  }
  const num = Number(value);
  if (!Number.isFinite(num)) {
    throw createError(`${fieldLabel} معتبر نیست`, 400, "GOAL_INVALID_NUMBER");
  }
  return num;
};

const normalizeCriteria = (criteria, { required = false }) => {
  if (criteria == null) {
    if (required) {
      throw createError(
        "حداقل یک معیار تحقق کیفی لازم است",
        400,
        "GOAL_QUALITATIVE_CRITERIA_REQUIRED",
      );
    }
    return null;
  }

  if (!Array.isArray(criteria) || criteria.length === 0) {
    throw createError(
      "حداقل یک معیار تحقق کیفی لازم است",
      400,
      "GOAL_QUALITATIVE_CRITERIA_REQUIRED",
    );
  }

  return criteria.map((row, index) => {
    const title = normalizeText(row?.title);
    if (!title) {
      throw createError(
        `عنوان معیار کیفی ردیف ${index + 1} الزامی است`,
        400,
        "GOAL_QUALITATIVE_CRITERIA_INVALID",
      );
    }
    const achievementLevel = row?.achievementLevel;
    if (!achievementLevels.has(achievementLevel)) {
      throw createError(
        `سطح تحقق معیار کیفی ردیف ${index + 1} معتبر نیست`,
        400,
        "GOAL_QUALITATIVE_CRITERIA_INVALID",
      );
    }
    return {
      title,
      description: normalizeNullableText(row?.description),
      achievementLevel,
      sortOrder: Number.isInteger(row?.sortOrder) ? row.sortOrder : index,
    };
  });
};

export const validateGoalDefinitionPayload = (
  payload,
  { partial = false, patchKeys = null } = {},
) => {
  const result = {};
  if (hasOwn(payload, "source") && payload.source !== "MANAGER") {
    throw createError(
      "منبع هدف عملکرد باید مدیر شرکت باشد",
      400,
      "GOAL_SOURCE_INVALID",
    );
  }
  const inPatch = (key) =>
    patchKeys == null || patchKeys.length === 0 || patchKeys.includes(key);

  const requireField = (key) => {
    if (patchKeys != null && patchKeys.length > 0 && !patchKeys.includes(key)) {
      return false;
    }
    if (partial && !hasOwn(payload, key)) {
      return false;
    }
    return true;
  };

  if (requireField("title")) {
    const title = normalizeText(payload.title);
    if (!title) {
      throw createError("عنوان هدف الزامی است", 400, "GOAL_TITLE_REQUIRED");
    }
    result.title = title;
  }

  if (requireField("description")) {
    const description = normalizeNullableText(payload.description);
    if (!description) {
      throw createError("شرح هدف الزامی است", 400, "GOAL_DESCRIPTION_REQUIRED");
    }
    result.description = description;
  }

  if (requireField("kpi")) {
    const kpi = normalizeText(payload.kpi);
    if (!kpi) {
      throw createError("شاخص عملکرد (KPI) الزامی است", 400, "GOAL_KPI_REQUIRED");
    }
    result.kpi = kpi;
  }

  if (hasOwn(payload, "measurementType") || (!partial && requireField("measurementType"))) {
    const measurementType = payload.measurementType;
    if (!measurementTypes.has(measurementType)) {
      throw createError("روش اندازه‌گیری معتبر نیست", 400, "GOAL_MEASUREMENT_TYPE_INVALID");
    }
    result.measurementType = measurementType;
  }

  const measurementType =
    result.measurementType ?? (partial ? payload.measurementType : null);

  if (hasOwn(payload, "unit") || (!partial && measurementType !== "QUALITATIVE")) {
    const unit = normalizeNullableText(payload.unit);
    if (!partial && measurementType && measurementType !== "QUALITATIVE" && !unit) {
      throw createError("واحد اندازه‌گیری الزامی است", 400, "GOAL_UNIT_REQUIRED");
    }
    result.unit = unit;
  }

  if (hasOwn(payload, "measurementDirection") || (!partial && measurementType !== "QUALITATIVE")) {
    const measurementDirection = payload.measurementDirection;
    if (!partial && measurementType !== "QUALITATIVE") {
      if (!directions.has(measurementDirection)) {
        throw createError("جهت مطلوب تغییر الزامی است", 400, "GOAL_DIRECTION_REQUIRED");
      }
      result.measurementDirection = measurementDirection;
    } else if (directions.has(measurementDirection)) {
      result.measurementDirection = measurementDirection;
    } else {
      result.measurementDirection = null;
    }
  }

  if (hasOwn(payload, "baselineValue") || (!partial && measurementType !== "QUALITATIVE")) {
    result.baselineValue = parseDecimal(payload.baselineValue, "مقدار مبنا", {
      required: false,
    });
  }

  if (hasOwn(payload, "targetValue") || (!partial && measurementType !== "QUALITATIVE")) {
    result.targetValue = parseDecimal(payload.targetValue, "مقدار هدف", {
      required: !partial && measurementType !== "QUALITATIVE",
    });
  }

  const measurementTypeForRules =
    result.measurementType ?? payload.measurementType ?? null;

  const mustValidateQualitativeCriteria =
    patchKeys != null && patchKeys.length > 0
      ? inPatch("qualitativeCriteria") ||
        (inPatch("measurementType") && measurementTypeForRules === "QUALITATIVE")
      : !partial && measurementTypeForRules === "QUALITATIVE";

  if (
    mustValidateQualitativeCriteria ||
    (hasOwn(payload, "qualitativeCriteria") && inPatch("qualitativeCriteria"))
  ) {
    result.qualitativeCriteria = normalizeCriteria(payload.qualitativeCriteria, {
      required: mustValidateQualitativeCriteria,
    });
    if (measurementTypeForRules === "QUALITATIVE") {
      result.baselineValue = null;
      result.targetValue = null;
      result.unit = null;
      result.measurementDirection = null;
    }
  }

  if (hasOwn(payload, "dataSource")) {
    const dataSource = payload.dataSource;
    if (dataSource != null && !dataSources.has(dataSource)) {
      throw createError("منبع داده معتبر نیست", 400, "GOAL_DATA_SOURCE_INVALID");
    }
    result.dataSource = dataSource;
    if (dataSource === "OTHER") {
      const other = normalizeNullableText(payload.dataSourceOther);
      if (!other) {
        throw createError(
          "توضیح منبع داده برای گزینه «سایر» الزامی است",
          400,
          "GOAL_DATA_SOURCE_OTHER_REQUIRED",
        );
      }
      result.dataSourceOther = other;
    } else {
      result.dataSourceOther = null;
    }
  }

  if (requireField("validFrom")) {
    result.validFrom = parseIsoDate(payload.validFrom, "تاریخ شروع");
    if (!result.validFrom) {
      throw createError("تاریخ شروع الزامی است", 400, "GOAL_VALID_FROM_REQUIRED");
    }
  }

  if (requireField("validTo")) {
    result.validTo = parseIsoDate(payload.validTo, "تاریخ پایان");
    if (!result.validTo) {
      throw createError("تاریخ پایان الزامی است", 400, "GOAL_VALID_TO_REQUIRED");
    }
  }

  if (result.validFrom && result.validTo && result.validTo < result.validFrom) {
    throw createError(
      "تاریخ پایان نباید قبل از تاریخ شروع باشد",
      400,
      "GOAL_DATE_RANGE_INVALID",
    );
  }

  if (hasOwn(payload, "measurementFrequency") || !partial) {
    const measurementFrequency = payload.measurementFrequency;
    if (!frequencies.has(measurementFrequency)) {
      throw createError("تناوب اندازه‌گیری معتبر نیست", 400, "GOAL_FREQUENCY_INVALID");
    }
    result.measurementFrequency = measurementFrequency;
  }

  if (requireField("weight")) {
    const weight = parseDecimal(payload.weight, "وزن هدف", { required: true });
    if (weight < 1 || weight > 100) {
      throw createError("وزن هدف باید بین ۱ تا ۱۰۰ باشد", 400, "GOAL_WEIGHT_OUT_OF_RANGE");
    }
    result.weight = weight;
  }

  if (hasOwn(payload, "initialStatus") || hasOwn(payload, "status")) {
    const status = payload.initialStatus ?? payload.status ?? "DRAFT";
    if (!initialStatuses.has(status)) {
      throw createError("وضعیت اولیه معتبر نیست", 400, "GOAL_STATUS_INVALID");
    }
    result.initialStatus = status;
  }

  if (hasOwn(payload, "measurementMethod")) {
    result.measurementMethod = normalizeNullableText(payload.measurementMethod);
  }

  if (hasOwn(payload, "priority")) {
    result.priority = payload.priority ?? null;
  }

  if (hasOwn(payload, "sortOrder")) {
    result.sortOrder = payload.sortOrder;
  }

  if (hasOwn(payload, "source")) {
    result.source = payload.source;
  }

  return result;
};

export const validateLegacyGoalDefinitionPayload = (payload) => {
  if (hasOwn(payload, "source") && payload.source !== "MANAGER") {
    throw createError(
      "منبع هدف عملکرد باید مدیر شرکت باشد",
      400,
      "GOAL_SOURCE_INVALID",
    );
  }
  const title = normalizeText(payload.title);
  if (!title) {
    throw createError("عنوان هدف الزامی است", 400, "GOAL_TITLE_REQUIRED");
  }
  return {
    title,
    description: normalizeNullableText(payload.description),
    measurementMethod: normalizeNullableText(payload.measurementMethod),
    targetValue:
      payload.targetValue == null || payload.targetValue === ""
        ? null
        : Number(payload.targetValue),
    unit: normalizeNullableText(payload.unit),
    weight:
      payload.weight == null || payload.weight === ""
        ? null
        : Number(payload.weight),
    priority: payload.priority ?? null,
    sortOrder: payload.sortOrder ?? 0,
    source: payload.source ?? "MANAGER",
    initialStatus: payload.initialStatus ?? payload.status ?? "DRAFT",
  };
};

export const mergeForValidation = (existing, patch) => ({
  ...existing,
  ...patch,
  measurementType: patch.measurementType ?? existing.measurementType,
  qualitativeCriteria:
    patch.qualitativeCriteria ?? existing.qualitativeCriteria,
});