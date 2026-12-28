import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value) && !(value instanceof Date);

const isDateLike = (value) =>
  value instanceof Date ||
  (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value.trim()));

const normalizeEmpty = (value) => (value == null || value === "" ? null : value);

const isStrictNumericString = (value) =>
  typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value));

export const normalizeCompareScalar = (value) => {
  const empty = normalizeEmpty(value);
  if (empty == null) {
    return null;
  }
  if (empty instanceof Date) {
    return toDateOnly(empty);
  }
  if (typeof empty === "number" && Number.isFinite(empty)) {
    return empty;
  }
  if (typeof empty === "boolean") {
    return empty;
  }
  if (isDateLike(empty)) {
    return toDateOnly(empty);
  }
  return empty;
};

const sortObjectKeys = (obj) => Object.keys(obj).sort();

const valuesEqualDeep = (left, right, options) => {
  const l = normalizeEmpty(left);
  const r = normalizeEmpty(right);
  if (l === r) {
    return true;
  }
  if (l == null && r == null) {
    return true;
  }
  if (typeof l === "boolean" || typeof r === "boolean") {
    return l === r;
  }
  if (isDateLike(l) || isDateLike(r)) {
    if (l == null || r == null) {
      return false;
    }
    return toDateOnly(l) === toDateOnly(r);
  }
  const { numeric = false } = options;
  if (numeric) {
    const toNum = (value) => {
      if (typeof value === "number" && Number.isFinite(value)) {
        return value;
      }
      if (isStrictNumericString(value)) {
        return Number(value);
      }
      return NaN;
    };
    const ln = toNum(l);
    const rn = toNum(r);
    if (Number.isFinite(ln) && Number.isFinite(rn)) {
      return ln === rn;
    }
  }
  if (typeof l === "number" && typeof r === "number") {
    return l === r;
  }
  if (Array.isArray(l) && Array.isArray(r)) {
    if (l.length !== r.length) {
      return false;
    }
    for (let i = 0; i < l.length; i += 1) {
      if (!valuesEqualDeep(l[i], r[i], options)) {
        return false;
      }
    }
    return true;
  }
  if (isPlainObject(l) && isPlainObject(r)) {
    const lKeys = sortObjectKeys(l);
    const rKeys = sortObjectKeys(r);
    if (lKeys.length !== rKeys.length) {
      return false;
    }
    for (let i = 0; i < lKeys.length; i += 1) {
      if (lKeys[i] !== rKeys[i]) {
        return false;
      }
      const key = lKeys[i];
      if (!valuesEqualDeep(l[key], r[key], options)) {
        return false;
      }
    }
    return true;
  }
  if (typeof l === "string" && typeof r === "string") {
    return l === r;
  }
  if (isPlainObject(l) || isPlainObject(r) || Array.isArray(l) || Array.isArray(r)) {
    return false;
  }
  return false;
};

export const valuesEqual = (left, right, options = {}) => valuesEqualDeep(left, right, options);

/**
 * @param {Array<[string, string]>} fields — [fieldKey, fieldLabel]
 */
export const diffScalarFields = (
  leftRow,
  rightRow,
  fields,
  entityLabel,
  { numericFields = new Set() } = {},
) => {
  const changes = [];
  for (const [field, fieldLabel] of fields) {
    const before = leftRow?.[field] ?? null;
    const after = rightRow?.[field] ?? null;
    if (valuesEqual(before, after, { numeric: numericFields.has(field) })) {
      continue;
    }
    changes.push({
      field,
      fieldLabel,
      before: normalizeCompareScalar(before),
      after: normalizeCompareScalar(after),
      entityLabel,
    });
  }
  return changes;
};

/**
 * @returns {{ added, removed, changed, summary: { added, removed, changed } }}
 */
export const compareEntityCollections = (
  leftRows,
  rightRows,
  {
    idKey = "entityId",
    labelFn,
    scalarFields = [],
    numericFields = new Set(),
    extraDiff,
  },
) => {
  const left = new Map((leftRows ?? []).map((row) => [row[idKey], row]));
  const right = new Map((rightRows ?? []).map((row) => [row[idKey], row]));

  const added = [];
  const removed = [];
  const changed = [];

  for (const [id, row] of right) {
    if (!left.has(id)) {
      added.push({
        entityId: id,
        label: labelFn(row, "added"),
      });
    }
  }

  for (const [id, leftRow] of left) {
    const rightRow = right.get(id);
    if (!rightRow) {
      removed.push({
        entityId: id,
        label: labelFn(leftRow, "removed"),
      });
      continue;
    }

    const label = labelFn(rightRow, "changed");
    const fieldChanges = [
      ...diffScalarFields(leftRow, rightRow, scalarFields, label, { numericFields }),
      ...(extraDiff ? extraDiff(leftRow, rightRow, label) : []),
    ];

    if (fieldChanges.length > 0) {
      changed.push({
        entityId: id,
        label,
        fieldChanges,
      });
    }
  }

  return {
    added,
    removed,
    changed,
    summary: {
      added: added.length,
      removed: removed.length,
      changed: changed.length,
    },
  };
};

export const compareLinkCollections = (
  leftRows,
  rightRows,
  {
    linkKeyFn,
    labelFn,
    scalarFields = [],
    numericFields = new Set(),
  },
) => {
  const left = new Map((leftRows ?? []).map((row) => [linkKeyFn(row), row]));
  const right = new Map((rightRows ?? []).map((row) => [linkKeyFn(row), row]));

  const added = [];
  const removed = [];
  const changed = [];

  for (const [key, row] of right) {
    if (!left.has(key)) {
      added.push({ key, label: labelFn(row) });
    }
  }
  for (const [key, leftRow] of left) {
    if (!right.has(key)) {
      removed.push({ key, label: labelFn(leftRow) });
      continue;
    }
    const rightRow = right.get(key);
    const label = labelFn(rightRow);
    const fieldChanges = diffScalarFields(leftRow, rightRow, scalarFields, label, {
      numericFields,
    });
    if (fieldChanges.length > 0) {
      changed.push({ key, label, fieldChanges });
    }
  }

  return {
    added,
    removed,
    changed,
    summary: {
      added: added.length,
      removed: removed.length,
      changed: changed.length,
    },
  };
};

export const emptyEntityDiff = () => ({
  added: [],
  removed: [],
  changed: [],
  summary: { added: 0, removed: 0, changed: 0 },
});