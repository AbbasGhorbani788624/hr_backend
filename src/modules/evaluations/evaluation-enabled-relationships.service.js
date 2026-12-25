import { createError } from "../../errors/error.js";

export const EVALUATION_RELATIONSHIP_VALUES = [
  "TOP_DOWN",
  "BOTTOM_UP",
  "PEER",
  "INTERNAL_CUSTOMER",
  "EXTERNAL_CUSTOMER",
];

/**
 * @param {unknown} raw
 * @returns {string[]}
 */
export const normalizeEnabledRelationships = (raw) => {
  if (raw == null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw createError(
      "لیست روش‌های ارزیابی نامعتبر است",
      422,
      "INVALID_ENABLED_RELATIONSHIPS",
    );
  }
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const value = String(item ?? "").trim().toUpperCase();
    if (!EVALUATION_RELATIONSHIP_VALUES.includes(value)) {
      throw createError(
        "روش ارزیابی در لیست انتخاب‌شده معتبر نیست",
        422,
        "INVALID_ENABLED_RELATIONSHIPS",
      );
    }
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    out.push(value);
  }
  return out;
};

/**
 * @param {unknown} stored
 * @param {string[] | null | undefined} assignmentRelationships
 */
export const resolveCycleEnabledRelationships = (
  stored,
  assignmentRelationships = [],
) => {
  const normalized = normalizeEnabledRelationships(stored);
  if (normalized.length > 0) {
    return normalized;
  }
  const fromAssignments = [
    ...new Set(
      (assignmentRelationships ?? [])
        .map((r) => String(r ?? "").trim().toUpperCase())
        .filter((r) => EVALUATION_RELATIONSHIP_VALUES.includes(r)),
    ),
  ];
  if (fromAssignments.length > 0) {
    return fromAssignments;
  }
  return ["TOP_DOWN"];
};

export const assertNonEmptyEnabledRelationships = (relationships) => {
  const list = normalizeEnabledRelationships(relationships);
  if (!list.length) {
    throw createError(
      "حداقل یک روش ارزیابی باید انتخاب شود",
      422,
      "ENABLED_RELATIONSHIPS_REQUIRED",
    );
  }
  return list;
};

export const assignmentPairKey = ({
  relationship,
  evaluateeEmployeeId,
  evaluatorEmployeeId,
  externalEmail = null,
}) => {
  const rel = String(relationship ?? "").toUpperCase();
  if (externalEmail) {
    return `${rel}:${evaluateeEmployeeId}:external:${externalEmail}`;
  }
  return `${rel}:${evaluateeEmployeeId}:${evaluatorEmployeeId ?? ""}`;
};