import { isIP } from "node:net";
import { randomUUID } from "node:crypto";

export const AI_RESPONSE_SCHEMA_VERSION = "1.1";
export const SUPPORTED_AI_RESPONSE_SCHEMA_VERSIONS = new Set(["1.0", "1.1"]);

const MAX_BLOCKS = 100;
const MAX_COMPOSITION_DEPTH = 4;
const MAX_COMPOSITION_NODES = 100;
const MAX_CONTAINER_CHILDREN = 12;
const MAX_TEXT = 50_000;
const MAX_ROWS = 500;
const MAX_COLUMNS = 50;
const MAX_CHART_POINTS = 500;
const MAX_JSON_DEPTH = 20;
const MAX_ARRAY_ITEMS = 500;
const MAX_RAW_CHARS = 8_000;
const MAX_PRESERVED_FIELD_CHARS = 8_000;
const COMPOSABLE_TYPES = new Set(["card", "grid", "layout"]);
const MESSAGE_FIELDS = new Set([
  "schemaVersion",
  "messageId",
  "requestId",
  "status",
  "blocks",
  "metadata",
  "error",
]);
const BLOCK_FIELDS = new Set([
  "id",
  "type",
  "status",
  "content",
  "metadata",
  "error",
]);
const ERROR_FIELDS = new Set(["code", "message", "retryable", "details"]);
const BLOCK_TYPES = new Set([
  "text",
  "table",
  "chart",
  "image",
  "video",
  "code",
  "math",
  "json",
  "form",
  "action_button",
  "pdf",
  "map",
  "tool_result",
  "custom",
  "layout",
  "grid",
  "card",
]);
const CONTENT_FIELDS = {
  table: new Set(["title", "columns", "rows"]),
  chart: new Set([
    "chartType", "title", "description", "data", "xKey", "yKey",
    "nameKey", "valueKey", "series",
  ]),
  image: new Set(["url", "alt", "caption"]),
  video: new Set(["url", "title", "poster"]),
  code: new Set(["code", "language", "filename"]),
  math: new Set(["expression", "displayMode"]),
  json: new Set(["data", "title"]),
  form: new Set(["title", "description", "fields", "submitLabel", "action"]),
  action_button: new Set(["action", "label", "input"]),
  pdf: new Set(["url", "title"]),
  map: new Set(["center", "markers", "zoom"]),
  tool_result: new Set(["toolName", "status", "summary", "data"]),
  custom: new Set(["component", "props"]),
  layout: new Set(["direction", "align", "gap", "title", "children"]),
  grid: new Set(["columns", "gap", "title", "children"]),
  card: new Set(["title", "description", "variant", "children"]),
};
const FORM_FIELD_FIELDS = {
  text: new Set([
    "fieldType", "name", "label", "required", "placeholder", "description",
    "minLength", "maxLength", "defaultValue", "visibleWhen",
  ]),
  email: new Set([
    "fieldType", "name", "label", "required", "placeholder", "description",
    "defaultValue", "visibleWhen",
  ]),
  number: new Set([
    "fieldType", "name", "label", "required", "description", "min", "max", "step",
    "defaultValue", "visibleWhen",
  ]),
  textarea: new Set([
    "fieldType", "name", "label", "required", "placeholder", "description", "rows",
    "defaultValue", "visibleWhen",
  ]),
  select: new Set([
    "fieldType", "name", "label", "required", "description", "options",
    "defaultValue", "visibleWhen",
  ]),
  checkbox: new Set([
    "fieldType", "name", "label", "required", "description", "defaultValue",
    "visibleWhen",
  ]),
  goal_rating: new Set([
    "fieldType", "name", "label", "required", "description", "successCriteria",
    "goalTitle", "levels", "defaultValue", "visibleWhen",
  ]),
};
const CUSTOM_COMPONENT_FIELDS = {
  StatCard: new Set(["label", "value", "hint", "trend"]),
  ProgressCard: new Set(["title", "value", "max", "description"]),
  InfoCard: new Set(["title", "body", "variant"]),
};
const SECRET_KEY = /(?:api[_-]?key|access[_-]?token|authorization|client[_-]?secret|password|private[_-]?key|prompt|system[_-]?instruction)/i;
const SECRET_VALUE_PATTERNS = [
  /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi,
  /\bsk-[A-Za-z0-9_-]{16,}\b/g,
  /\bAIza[A-Za-z0-9_-]{30,}\b/g,
  /\bAKIA[A-Z0-9]{16}\b/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export class ResponseNormalizationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ResponseNormalizationError";
    this.code = code;
  }
}

function isRecord(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function redactString(value) {
  return SECRET_VALUE_PATTERNS.reduce(
    (result, pattern) => result.replace(pattern, "[redacted]"),
    value,
  );
}

function escapeHtmlTags(value) {
  return value.replace(/<\/?[A-Za-z][^>]*>/g, (tag) =>
    tag.replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  );
}

function sanitizeJson(value, depth = 0) {
  if (depth > MAX_JSON_DEPTH) return "[maximum depth]";
  if (typeof value === "string") return redactString(value.slice(0, 10_000));
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) =>
      sanitizeJson(item, depth + 1),
    );
  }
  if (!isRecord(value)) return null;

  const output = {};
  for (const [key, item] of Object.entries(value).slice(0, MAX_ARRAY_ITEMS)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    output[key.slice(0, 200)] = SECRET_KEY.test(key)
      ? "[redacted]"
      : sanitizeJson(item, depth + 1);
  }
  return output;
}

function sanitizeBoundedJson(
  value,
  state = { nodes: 0, remaining: MAX_RAW_CHARS - 1_500 },
  depth = 0,
) {
  state.nodes += 1;
  if (
    state.nodes > 500 ||
    depth > MAX_JSON_DEPTH ||
    state.remaining <= 0
  ) {
    return "[truncated]";
  }
  if (typeof value === "string") {
    const redacted = redactString(value);
    const result = redacted.slice(
      0,
      Math.min(10_000, state.remaining),
    );
    state.remaining -= result.length;
    return redacted.length > result.length
      ? { truncated: true, preview: result }
      : result;
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    state.remaining -= 16;
    return value;
  }
  if (Array.isArray(value)) {
    const output = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      if (state.nodes >= 500 || state.remaining <= 0) {
        output.push("[truncated]");
        break;
      }
      output.push(sanitizeBoundedJson(item, state, depth + 1));
    }
    return output;
  }
  if (!isRecord(value)) return null;

  const output = {};
  for (const [key, item] of Object.entries(value).slice(0, MAX_ARRAY_ITEMS)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") {
      continue;
    }
    const safeKey = key.slice(0, 200);
    if (state.nodes >= 500 || state.remaining <= safeKey.length) {
      output["[truncated]"] = true;
      break;
    }
    state.remaining -= safeKey.length;
    output[safeKey] = SECRET_KEY.test(key)
      ? "[redacted]"
      : sanitizeBoundedJson(item, state, depth + 1);
  }
  return output;
}

function preserveRawContent(value) {
  const sanitized = sanitizeBoundedJson(value);
  let serialized;
  try {
    serialized = JSON.stringify(sanitized);
  } catch {
    return { truncated: true, preview: "[unavailable]" };
  }
  if (serialized.length <= MAX_RAW_CHARS) return sanitized;
  return {
    truncated: true,
    preview: serialized.slice(0, MAX_RAW_CHARS),
  };
}

function isPrivateIPv4(hostname) {
  const parts = hostname.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  const [first, second] = parts;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    first >= 224
  );
}

function isPrivateMappedIPv4(hostname) {
  const dotted = hostname.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i);
  if (dotted) return isPrivateIPv4(dotted[1]);

  const hexadecimal = hostname.match(/^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/i);
  if (!hexadecimal) return false;

  const high = Number.parseInt(hexadecimal[1], 16);
  const low = Number.parseInt(hexadecimal[2], 16);
  return isPrivateIPv4(
    `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`,
  );
}

function isSafeHttpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password
    ) {
      return false;
    }
    const hostname = url.hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "");
    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local")
    ) {
      return false;
    }
    const ipVersion = isIP(hostname);
    if (ipVersion === 4 && isPrivateIPv4(hostname)) return false;
    if (
      ipVersion === 6 &&
      (hostname === "::" ||
        hostname === "::1" ||
        /^f[cd][\da-f]{2}:/i.test(hostname) ||
        /^fe[89ab][\da-f]:/i.test(hostname) ||
        isPrivateMappedIPv4(hostname))
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function validateJsonValue(value, path, issues, depth = 0) {
  if (depth > MAX_JSON_DEPTH) {
    issues.push({ path, code: "JSON_DEPTH_EXCEEDED" });
    return;
  }
  if (typeof value === "string") {
    if (value.length > 10_000) issues.push({ path, code: "STRING_TOO_LONG" });
    return;
  }
  if (
    value === null ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  ) {
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > MAX_ARRAY_ITEMS) {
      issues.push({ path, code: "ARRAY_TOO_LARGE" });
    }
    value.slice(0, MAX_ARRAY_ITEMS).forEach((item, index) =>
      validateJsonValue(item, [...path, index], issues, depth + 1),
    );
    return;
  }
  if (!isRecord(value)) {
    issues.push({ path, code: "NOT_JSON_VALUE" });
    return;
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_ARRAY_ITEMS) {
    issues.push({ path, code: "OBJECT_TOO_LARGE" });
  }
  for (const [key, item] of entries.slice(0, MAX_ARRAY_ITEMS)) {
    if (
      key.length > 200 ||
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype"
    ) {
      issues.push({ path: [...path, key.slice(0, 40)], code: "INVALID_OBJECT_KEY" });
      continue;
    }
    validateJsonValue(item, [...path, key], issues, depth + 1);
  }
}

function addStringIssue(object, key, path, issues, { min = 0, max }) {
  const value = object[key];
  if (typeof value !== "string") {
    issues.push({ path: [...path, key], code: "REQUIRED_STRING" });
  } else if (value.length < min || value.length > max) {
    issues.push({ path: [...path, key], code: "STRING_LENGTH_OUT_OF_RANGE" });
  }
}

function optionalStringIssue(object, key, path, issues, max) {
  if (object[key] !== undefined && typeof object[key] !== "string") {
    issues.push({ path: [...path, key], code: "EXPECTED_STRING" });
  } else if (typeof object[key] === "string" && object[key].length > max) {
    issues.push({ path: [...path, key], code: "STRING_TOO_LONG" });
  }
}

function validateAllowedFields(object, allowedFields, path, issues) {
  for (const key of Object.keys(object)) {
    if (!allowedFields.has(key)) {
      issues.push({ path: [...path, key], code: "UNKNOWN_FIELD" });
    }
  }
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function validateFormField(field, path, issues) {
  if (!isRecord(field)) {
    issues.push({ path, code: "EXPECTED_OBJECT" });
    return;
  }
  const supported = new Set([
    "text",
    "email",
    "number",
    "textarea",
    "select",
    "checkbox",
    "goal_rating",
  ]);
  if (!supported.has(field.fieldType)) {
    issues.push({ path: [...path, "fieldType"], code: "UNSUPPORTED_FORM_FIELD" });
    return;
  }
  const fieldFields = {
    text: new Set([
      "fieldType", "name", "label", "required", "placeholder", "description",
      "minLength", "maxLength", "defaultValue", "visibleWhen",
    ]),
    email: new Set([
      "fieldType", "name", "label", "required", "placeholder", "description",
      "defaultValue", "visibleWhen",
    ]),
    number: new Set([
      "fieldType", "name", "label", "required", "description", "min", "max", "step",
      "defaultValue", "visibleWhen",
    ]),
    textarea: new Set([
      "fieldType", "name", "label", "required", "placeholder", "description", "rows",
      "defaultValue", "visibleWhen",
    ]),
    select: new Set([
      "fieldType", "name", "label", "required", "description", "options",
      "defaultValue", "visibleWhen",
    ]),
    checkbox: new Set([
      "fieldType", "name", "label", "required", "description", "defaultValue",
      "visibleWhen",
    ]),
    goal_rating: new Set([
      "fieldType", "name", "label", "required", "description", "successCriteria",
      "goalTitle", "levels", "defaultValue", "visibleWhen",
    ]),
  };
  validateAllowedFields(field, fieldFields[field.fieldType], path, issues);
  addStringIssue(field, "name", path, issues, { min: 1, max: 100 });
  addStringIssue(field, "label", path, issues, { min: 1, max: 200 });
  optionalStringIssue(field, "description", path, issues, 2000);
  if (field.required !== undefined && typeof field.required !== "boolean") {
    issues.push({ path: [...path, "required"], code: "EXPECTED_BOOLEAN" });
  }

  if (field.fieldType === "text" || field.fieldType === "textarea") {
    optionalStringIssue(field, "placeholder", path, issues, 500);
  }
  if (field.fieldType === "email") {
    optionalStringIssue(field, "placeholder", path, issues, 500);
  }
  if (field.fieldType === "text") {
    for (const key of ["minLength", "maxLength"]) {
      if (
        field[key] !== undefined &&
        (!Number.isInteger(field[key]) || field[key] < 0 || field[key] > 5000)
      ) {
        issues.push({ path: [...path, key], code: "INVALID_LENGTH_LIMIT" });
      }
    }
    if (
      field.minLength !== undefined &&
      field.maxLength !== undefined &&
      field.minLength > field.maxLength
    ) {
      issues.push({ path, code: "INCONSISTENT_LENGTH_LIMITS" });
    }
  }
  if (field.fieldType === "textarea" && field.rows !== undefined) {
    if (!Number.isInteger(field.rows) || field.rows < 2 || field.rows > 20) {
      issues.push({ path: [...path, "rows"], code: "INVALID_ROW_COUNT" });
    }
  }
  if (field.fieldType === "number") {
    for (const key of ["min", "max", "step"]) {
      if (field[key] !== undefined && !isFiniteNumber(field[key])) {
        issues.push({ path: [...path, key], code: "EXPECTED_FINITE_NUMBER" });
      }
    }
    if (
      isFiniteNumber(field.min) &&
      isFiniteNumber(field.max) &&
      field.min > field.max
    ) {
      issues.push({ path, code: "INCONSISTENT_NUMBER_RANGE" });
    }
    if (field.step !== undefined && (!isFiniteNumber(field.step) || field.step <= 0)) {
      issues.push({ path: [...path, "step"], code: "INVALID_NUMBER_STEP" });
    }
  }
  if (field.fieldType === "goal_rating") {
    optionalStringIssue(field, "successCriteria", path, issues, 2000);
    optionalStringIssue(field, "goalTitle", path, issues, 200);
    if (!Array.isArray(field.levels) || field.levels.length < 2 || field.levels.length > 10) {
      issues.push({ path: [...path, "levels"], code: "INVALID_GOAL_RATING_LEVELS" });
    } else {
      field.levels.forEach((level, index) => {
        if (!isRecord(level)) {
          issues.push({ path: [...path, "levels", index], code: "EXPECTED_OBJECT" });
          return;
        }
        validateAllowedFields(
          level,
          new Set(["value", "label", "description"]),
          [...path, "levels", index],
          issues,
        );
        addStringIssue(level, "value", [...path, "levels", index], issues, {
          min: 1,
          max: 20,
        });
        addStringIssue(level, "label", [...path, "levels", index], issues, {
          min: 1,
          max: 200,
        });
        optionalStringIssue(
          level,
          "description",
          [...path, "levels", index],
          issues,
          2000,
        );
      });
    }
  }
  if (field.fieldType === "select") {
    if (!Array.isArray(field.options) || field.options.length < 1 || field.options.length > 50) {
      issues.push({ path: [...path, "options"], code: "INVALID_OPTIONS" });
    } else {
      const optionValues = new Set();
      field.options.forEach((option, index) => {
        if (!isRecord(option)) {
          issues.push({ path: [...path, "options", index], code: "EXPECTED_OBJECT" });
          return;
        }
        validateAllowedFields(
          option,
          new Set(["value", "label"]),
          [...path, "options", index],
          issues,
        );
        addStringIssue(option, "value", [...path, "options", index], issues, {
          min: 1,
          max: 200,
        });
        addStringIssue(option, "label", [...path, "options", index], issues, {
          min: 1,
          max: 200,
        });
        if (optionValues.has(option.value)) {
          issues.push({
            path: [...path, "options", index, "value"],
            code: "DUPLICATE_OPTION_VALUE",
          });
        }
        optionValues.add(option.value);
      });
    }
  }

  if (field.defaultValue !== undefined) {
    if (field.fieldType === "text") {
      if (typeof field.defaultValue !== "string" || field.defaultValue.length > 5000) {
        issues.push({ path: [...path, "defaultValue"], code: "INVALID_DEFAULT_VALUE" });
      } else if (
        (field.minLength !== undefined && field.defaultValue.length < field.minLength) ||
        (field.maxLength !== undefined && field.defaultValue.length > field.maxLength) ||
        (field.required && field.defaultValue.length === 0)
      ) {
        issues.push({ path: [...path, "defaultValue"], code: "DEFAULT_OUT_OF_RANGE" });
      }
    } else if (field.fieldType === "email") {
      if (
        typeof field.defaultValue !== "string" ||
        field.defaultValue.length > 320 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field.defaultValue)
      ) {
        issues.push({ path: [...path, "defaultValue"], code: "INVALID_DEFAULT_EMAIL" });
      }
    } else if (field.fieldType === "number") {
      if (!isFiniteNumber(field.defaultValue)) {
        issues.push({ path: [...path, "defaultValue"], code: "INVALID_DEFAULT_VALUE" });
      } else if (
        (field.min !== undefined && field.defaultValue < field.min) ||
        (field.max !== undefined && field.defaultValue > field.max) ||
        (field.step !== undefined &&
          Math.abs(
            (field.defaultValue - (field.min ?? 0)) / field.step -
              Math.round((field.defaultValue - (field.min ?? 0)) / field.step),
          ) > 1e-8)
      ) {
        issues.push({ path: [...path, "defaultValue"], code: "DEFAULT_OUT_OF_RANGE" });
      }
    } else if (field.fieldType === "textarea") {
      if (typeof field.defaultValue !== "string" || field.defaultValue.length > 10_000) {
        issues.push({ path: [...path, "defaultValue"], code: "INVALID_DEFAULT_VALUE" });
      } else if (field.required && field.defaultValue.length === 0) {
        issues.push({ path: [...path, "defaultValue"], code: "DEFAULT_REQUIRED" });
      }
    } else if (field.fieldType === "select") {
      if (
        typeof field.defaultValue !== "string" ||
        !Array.isArray(field.options) ||
        !field.options.some((option) => option?.value === field.defaultValue)
      ) {
        issues.push({ path: [...path, "defaultValue"], code: "INVALID_DEFAULT_OPTION" });
      }
    } else if (
      typeof field.defaultValue !== "boolean" ||
      (field.required && field.defaultValue !== true)
    ) {
      issues.push({ path: [...path, "defaultValue"], code: "INVALID_DEFAULT_BOOLEAN" });
    }
  }

  if (field.visibleWhen !== undefined) {
    const condition = field.visibleWhen;
    if (
      !isRecord(condition) ||
      Object.keys(condition).some((key) => !["field", "equals"].includes(key)) ||
      typeof condition.field !== "string" ||
      condition.field.length < 1 ||
      condition.field.length > 100 ||
      !(
        typeof condition.equals === "string" ||
        typeof condition.equals === "boolean" ||
        isFiniteNumber(condition.equals)
      )
    ) {
      issues.push({ path: [...path, "visibleWhen"], code: "INVALID_FIELD_CONDITION" });
    }
  }
}

function validateTable(content, issues) {
  optionalStringIssue(content, "title", [], issues, 500);
  if (!Array.isArray(content.columns) || content.columns.length < 1 || content.columns.length > MAX_COLUMNS) {
    issues.push({ path: ["columns"], code: "INVALID_COLUMNS" });
  } else {
    const keys = new Set();
    content.columns.forEach((column, index) => {
      if (!isRecord(column)) {
        issues.push({ path: ["columns", index], code: "EXPECTED_OBJECT" });
        return;
      }
      validateAllowedFields(
        column,
        new Set(["key", "label", "align"]),
        ["columns", index],
        issues,
      );
      addStringIssue(column, "key", ["columns", index], issues, { min: 1, max: 100 });
      addStringIssue(column, "label", ["columns", index], issues, { min: 1, max: 200 });
      if (
        column.align !== undefined &&
        !["left", "center", "right"].includes(column.align)
      ) {
        issues.push({ path: ["columns", index, "align"], code: "INVALID_ALIGNMENT" });
      }
      if (keys.has(column.key)) {
        issues.push({ path: ["columns", index, "key"], code: "DUPLICATE_COLUMN_KEY" });
      }
      keys.add(column.key);
    });
  }
  if (!Array.isArray(content.rows) || content.rows.length > MAX_ROWS) {
    issues.push({ path: ["rows"], code: "INVALID_ROWS" });
  } else {
    content.rows.forEach((row, index) => {
      if (!isRecord(row)) {
        issues.push({ path: ["rows", index], code: "EXPECTED_OBJECT" });
        return;
      }
      validateJsonValue(row, ["rows", index], issues);
    });
  }
}

function validateChart(content, issues) {
  if (!["bar", "line", "area", "pie"].includes(content.chartType)) {
    issues.push({ path: ["chartType"], code: "INVALID_CHART_TYPE" });
  }
  optionalStringIssue(content, "title", [], issues, 500);
  optionalStringIssue(content, "description", [], issues, 2000);
  if (!Array.isArray(content.data) || content.data.length > MAX_CHART_POINTS) {
    issues.push({ path: ["data"], code: "INVALID_CHART_DATA" });
  } else {
    content.data.forEach((row, index) => {
      if (!isRecord(row)) {
        issues.push({ path: ["data", index], code: "EXPECTED_OBJECT" });
        return;
      }
      validateJsonValue(row, ["data", index], issues);
    });
    const numericKeys = content.data.length && isRecord(content.data[0])
      ? Object.keys(content.data[0]).filter((key) =>
          content.data.every((row) => isRecord(row) && isFiniteNumber(row[key])),
        )
      : [];
    const values =
      content.chartType === "pie"
        ? [content.valueKey ?? numericKeys[0]].filter(Boolean)
        : content.series?.length
          ? content.series.map((series) => series.key)
          : [content.yKey ?? numericKeys[0]].filter(Boolean);
    if (content.data.length && values.length === 0) {
      issues.push({ path: ["data"], code: "MISSING_NUMERIC_SERIES" });
    }
    for (const key of values) {
      if (!numericKeys.includes(key)) {
        issues.push({ path: ["data"], code: "INVALID_NUMERIC_SERIES" });
      }
    }
    if (
      content.chartType === "pie" &&
      content.nameKey &&
      content.data.some(
        (row) => !isRecord(row) || typeof row[content.nameKey] !== "string",
      )
    ) {
      issues.push({ path: ["nameKey"], code: "INVALID_PIE_NAME_KEY" });
    }
  }
  for (const key of ["xKey", "yKey", "nameKey", "valueKey"]) {
    optionalStringIssue(content, key, [], issues, 100);
  }
  if (content.series !== undefined) {
    if (!Array.isArray(content.series) || content.series.length > 20) {
      issues.push({ path: ["series"], code: "INVALID_SERIES" });
    } else {
      const keys = new Set();
      content.series.forEach((series, index) => {
        if (!isRecord(series)) {
          issues.push({ path: ["series", index], code: "EXPECTED_OBJECT" });
          return;
        }
        validateAllowedFields(
          series,
          new Set(["key", "name", "color"]),
          ["series", index],
          issues,
        );
        addStringIssue(series, "key", ["series", index], issues, { min: 1, max: 100 });
        optionalStringIssue(series, "name", ["series", index], issues, 200);
        optionalStringIssue(series, "color", ["series", index], issues, 50);
        if (
          series.color !== undefined &&
          !/^(#[\da-f]{3,8}|[a-z]{1,20}|var\(--gui-chart-[1-6]\)|rgba?\([\d.,%/\s]+\)|hsla?\([\d.,%/\s]+\))$/i.test(series.color)
        ) {
          issues.push({ path: ["series", index, "color"], code: "INVALID_CHART_COLOR" });
        }
        if (keys.has(series.key)) {
          issues.push({ path: ["series", index, "key"], code: "DUPLICATE_SERIES_KEY" });
        }
        keys.add(series.key);
      });
    }
  }
}

function validateMap(content, issues) {
  if (!isRecord(content.center)) {
    issues.push({ path: ["center"], code: "EXPECTED_OBJECT" });
  } else {
    validateAllowedFields(content.center, new Set(["lat", "lng"]), ["center"], issues);
    if (!isFiniteNumber(content.center.lat) || content.center.lat < -90 || content.center.lat > 90) {
      issues.push({ path: ["center", "lat"], code: "INVALID_LATITUDE" });
    }
    if (!isFiniteNumber(content.center.lng) || content.center.lng < -180 || content.center.lng > 180) {
      issues.push({ path: ["center", "lng"], code: "INVALID_LONGITUDE" });
    }
  }
  if (!Array.isArray(content.markers) || content.markers.length > 50) {
    issues.push({ path: ["markers"], code: "INVALID_MARKERS" });
  } else {
    content.markers.forEach((marker, index) => {
      if (!isRecord(marker)) {
        issues.push({ path: ["markers", index], code: "EXPECTED_OBJECT" });
        return;
      }
      validateAllowedFields(
        marker,
        new Set(["lat", "lng", "label", "description"]),
        ["markers", index],
        issues,
      );
      if (!isFiniteNumber(marker.lat) || marker.lat < -90 || marker.lat > 90) {
        issues.push({ path: ["markers", index, "lat"], code: "INVALID_LATITUDE" });
      }
      if (!isFiniteNumber(marker.lng) || marker.lng < -180 || marker.lng > 180) {
        issues.push({ path: ["markers", index, "lng"], code: "INVALID_LONGITUDE" });
      }
      addStringIssue(marker, "label", ["markers", index], issues, { min: 1, max: 200 });
      optionalStringIssue(marker, "description", ["markers", index], issues, 1000);
    });
  }
  if (
    content.zoom !== undefined &&
    (!Number.isInteger(content.zoom) || content.zoom < 1 || content.zoom > 18)
  ) {
    issues.push({ path: ["zoom"], code: "INVALID_ZOOM" });
  }
}

function validateBlockContent(type, content) {
  const issues = [];
  if (type !== "text" && !isRecord(content)) {
    return [{ path: [], code: "CONTENT_MUST_BE_OBJECT" }];
  }
  const value = isRecord(content) ? content : {};
  const allowedFields = CONTENT_FIELDS[type];
  if (allowedFields && isRecord(content)) {
    for (const key of Object.keys(content)) {
      if (!allowedFields.has(key)) {
        issues.push({ path: [key], code: "UNKNOWN_FIELD" });
      }
    }
  }

  switch (type) {
    case "text":
      if (typeof content !== "string") {
        issues.push({ path: [], code: "CONTENT_MUST_BE_STRING" });
      } else if (content.length > MAX_TEXT) {
        issues.push({ path: [], code: "TEXT_TOO_LONG" });
      }
      break;
    case "table":
      validateTable(value, issues);
      break;
    case "chart":
      validateChart(value, issues);
      break;
    case "image":
      if (!isSafeHttpUrl(value.url)) issues.push({ path: ["url"], code: "UNSAFE_URL" });
      addStringIssue(value, "alt", [], issues, { min: 1, max: 500 });
      optionalStringIssue(value, "caption", [], issues, 1000);
      break;
    case "video":
    case "pdf":
      if (!isSafeHttpUrl(value.url)) issues.push({ path: ["url"], code: "UNSAFE_URL" });
      optionalStringIssue(value, "title", [], issues, 500);
      if (type === "video" && value.poster !== undefined && !isSafeHttpUrl(value.poster)) {
        issues.push({ path: ["poster"], code: "UNSAFE_URL" });
      }
      break;
    case "code":
      addStringIssue(value, "code", [], issues, { max: MAX_TEXT });
      addStringIssue(value, "language", [], issues, { min: 1, max: 50 });
      optionalStringIssue(value, "filename", [], issues, 255);
      break;
    case "math":
      addStringIssue(value, "expression", [], issues, { min: 1, max: 5000 });
      if (value.displayMode !== undefined && typeof value.displayMode !== "boolean") {
        issues.push({ path: ["displayMode"], code: "EXPECTED_BOOLEAN" });
      }
      break;
    case "json":
      validateJsonValue(value.data, ["data"], issues);
      optionalStringIssue(value, "title", [], issues, 500);
      break;
    case "form": {
      addStringIssue(value, "title", [], issues, { min: 1, max: 500 });
      optionalStringIssue(value, "description", [], issues, 2000);
      optionalStringIssue(value, "submitLabel", [], issues, 100);
      if (!Array.isArray(value.fields) || value.fields.length < 1 || value.fields.length > 30) {
        issues.push({ path: ["fields"], code: "INVALID_FORM_FIELDS" });
      } else {
        const names = new Set();
        value.fields.forEach((field, index) => {
          validateFormField(field, ["fields", index], issues);
          if (isRecord(field) && names.has(field.name)) {
            issues.push({ path: ["fields", index, "name"], code: "DUPLICATE_FIELD_NAME" });
          }
          if (isRecord(field)) names.add(field.name);
        });
        const fieldsByName = new Map(
          value.fields
            .filter((field) => isRecord(field) && typeof field.name === "string")
            .map((field) => [field.name, field]),
        );
        value.fields.forEach((field, index) => {
          if (!isRecord(field) || !isRecord(field.visibleWhen)) return;
          const source = fieldsByName.get(field.visibleWhen.field);
          const conditionPath = ["fields", index, "visibleWhen"];
          if (!source) {
            issues.push({
              path: [...conditionPath, "field"],
              code: "UNKNOWN_CONDITION_FIELD",
            });
            return;
          }
          if (source.name === field.name || source.visibleWhen !== undefined) {
            issues.push({
              path: [...conditionPath, "field"],
              code: "CONDITION_SOURCE_MUST_ALWAYS_BE_VISIBLE",
            });
            return;
          }
          const expectedType =
            source.fieldType === "number"
              ? "number"
              : source.fieldType === "checkbox"
                ? "boolean"
                : "string";
          if (typeof field.visibleWhen.equals !== expectedType) {
            issues.push({
              path: [...conditionPath, "equals"],
              code: "CONDITION_VALUE_TYPE_MISMATCH",
            });
            return;
          }
          if (
            source.fieldType === "select" &&
            Array.isArray(source.options) &&
            !source.options.some((option) => option?.value === field.visibleWhen.equals)
          ) {
            issues.push({
              path: [...conditionPath, "equals"],
              code: "UNKNOWN_CONDITION_OPTION",
            });
          }
        });
      }
      break;
    }
    case "action_button":
      addStringIssue(value, "action", [], issues, { min: 1, max: 100 });
      addStringIssue(value, "label", [], issues, { min: 1, max: 200 });
      if (value.input !== undefined) validateJsonValue(value.input, ["input"], issues);
      break;
    case "map":
      validateMap(value, issues);
      break;
    case "tool_result":
      addStringIssue(value, "toolName", [], issues, { min: 1, max: 200 });
      if (!["success", "error", "pending"].includes(value.status)) {
        issues.push({ path: ["status"], code: "INVALID_TOOL_RESULT_STATUS" });
      }
      optionalStringIssue(value, "summary", [], issues, 2000);
      if (value.data !== undefined) validateJsonValue(value.data, ["data"], issues);
      break;
    case "custom":
      if (
        !["StatCard", "ProgressCard", "InfoCard"].includes(value.component)
      ) {
        issues.push({ path: ["component"], code: "CUSTOM_COMPONENT_NOT_REGISTERED" });
      }
      if (!isRecord(value.props)) {
        issues.push({ path: ["props"], code: "PROPS_MUST_BE_OBJECT" });
      } else {
        validateJsonValue(value.props, ["props"], issues);
        const props = value.props;
        if (value.component === "StatCard") {
          const propKeys = new Set(["label", "value", "hint", "trend"]);
          if (
            typeof props.label !== "string" ||
            props.label.length > 500 ||
            !["string", "number"].includes(typeof props.value) ||
            (typeof props.value === "number" && !Number.isFinite(props.value)) ||
            (props.hint !== undefined && typeof props.hint !== "string") ||
            (props.trend !== undefined && typeof props.trend !== "string") ||
            Object.keys(props).some((key) => !propKeys.has(key))
          ) {
            issues.push({ path: ["props"], code: "INVALID_CUSTOM_PROPS" });
          }
        } else if (value.component === "ProgressCard") {
          const propKeys = new Set(["title", "value", "max", "description"]);
          if (
            typeof props.title !== "string" ||
            !isFiniteNumber(props.value) ||
            (props.max !== undefined && !isFiniteNumber(props.max)) ||
            (props.description !== undefined && typeof props.description !== "string") ||
            Object.keys(props).some((key) => !propKeys.has(key))
          ) {
            issues.push({ path: ["props"], code: "INVALID_CUSTOM_PROPS" });
          }
        } else if (value.component === "InfoCard") {
          const propKeys = new Set(["title", "body", "variant"]);
          if (
            typeof props.title !== "string" ||
            typeof props.body !== "string" ||
            (props.variant !== undefined && !["default", "warning"].includes(props.variant)) ||
            Object.keys(props).some((key) => !propKeys.has(key))
          ) {
            issues.push({ path: ["props"], code: "INVALID_CUSTOM_PROPS" });
          }
        }
      }
      break;
    case "card":
      optionalStringIssue(value, "title", [], issues, 200);
      optionalStringIssue(value, "description", [], issues, 1000);
      if (
        value.variant !== undefined &&
        !["default", "muted", "outline"].includes(value.variant)
      ) {
        issues.push({ path: ["variant"], code: "INVALID_CARD_VARIANT" });
      }
      if (!Array.isArray(value.children) || value.children.length > MAX_CONTAINER_CHILDREN) {
        issues.push({ path: ["children"], code: "INVALID_CHILDREN" });
      }
      break;
    case "layout":
      if (!["row", "column"].includes(value.direction)) {
        issues.push({ path: ["direction"], code: "INVALID_LAYOUT_DIRECTION" });
      }
      if (
        value.align !== undefined &&
        !["start", "center", "stretch"].includes(value.align)
      ) {
        issues.push({ path: ["align"], code: "INVALID_ALIGNMENT" });
      }
      if (value.gap !== undefined && !["sm", "md", "lg"].includes(value.gap)) {
        issues.push({ path: ["gap"], code: "INVALID_GAP" });
      }
      optionalStringIssue(value, "title", [], issues, 200);
      if (!Array.isArray(value.children) || value.children.length > MAX_CONTAINER_CHILDREN) {
        issues.push({ path: ["children"], code: "INVALID_CHILDREN" });
      }
      break;
    case "grid":
      if (![1, 2, 3, 4].includes(value.columns)) {
        issues.push({ path: ["columns"], code: "INVALID_GRID_COLUMNS" });
      }
      if (value.gap !== undefined && !["sm", "md", "lg"].includes(value.gap)) {
        issues.push({ path: ["gap"], code: "INVALID_GAP" });
      }
      optionalStringIssue(value, "title", [], issues, 200);
      if (!Array.isArray(value.children) || value.children.length > MAX_CONTAINER_CHILDREN) {
        issues.push({ path: ["children"], code: "INVALID_CHILDREN" });
      }
      break;
    default:
      validateJsonValue(content, [], issues);
  }
  return issues;
}

function validateResponseError(error, path, issues) {
  if (!isRecord(error)) {
    issues.push({ path, code: "INVALID_ERROR" });
    return;
  }
  validateAllowedFields(error, ERROR_FIELDS, path, issues);
  addStringIssue(error, "code", path, issues, { min: 1, max: 100 });
  addStringIssue(error, "message", path, issues, { min: 1, max: 500 });
  if (typeof error.retryable !== "boolean") {
    issues.push({ path: [...path, "retryable"], code: "EXPECTED_BOOLEAN" });
  }
  if (error.details !== undefined) {
    if (!isRecord(error.details)) {
      issues.push({ path: [...path, "details"], code: "EXPECTED_OBJECT" });
    } else {
      validateJsonValue(error.details, [...path, "details"], issues);
    }
  }
}

export function validateAIResponseError(response) {
  const issues = [];
  if (!isRecord(response)) {
    return [{ path: [], code: "ERROR_ENVELOPE_MUST_BE_OBJECT" }];
  }
  validateAllowedFields(
    response,
    new Set(["schemaVersion", "requestId", "status", "error"]),
    [],
    issues,
  );
  if (!SUPPORTED_AI_RESPONSE_SCHEMA_VERSIONS.has(response.schemaVersion)) {
    issues.push({ path: ["schemaVersion"], code: "UNSUPPORTED_SCHEMA_VERSION" });
  }
  if (
    typeof response.requestId !== "string" ||
    response.requestId.length < 1 ||
    response.requestId.length > 128
  ) {
    issues.push({ path: ["requestId"], code: "INVALID_IDENTIFIER" });
  }
  if (response.status !== "error") {
    issues.push({ path: ["status"], code: "INVALID_MESSAGE_STATUS" });
  }
  validateResponseError(response.error, ["error"], issues);
  return issues;
}

export function validateAIResponse(response) {
  const issues = [];
  if (!isRecord(response)) return [{ path: [], code: "MESSAGE_MUST_BE_OBJECT" }];
  validateAllowedFields(response, MESSAGE_FIELDS, [], issues);
  if (!SUPPORTED_AI_RESPONSE_SCHEMA_VERSIONS.has(response.schemaVersion)) {
    issues.push({ path: ["schemaVersion"], code: "UNSUPPORTED_SCHEMA_VERSION" });
  }
  for (const key of ["messageId", "requestId"]) {
    if (typeof response[key] !== "string" || response[key].length < 1 || response[key].length > 128) {
      issues.push({ path: [key], code: "INVALID_IDENTIFIER" });
    }
  }
  if (!["pending", "streaming", "complete", "error", "cancelled"].includes(response.status)) {
    issues.push({ path: ["status"], code: "INVALID_MESSAGE_STATUS" });
  }
  if (
    !isRecord(response.metadata) ||
    typeof response.metadata.createdAt !== "string" ||
    response.metadata.createdAt.length === 0
  ) {
    issues.push({ path: ["metadata"], code: "INVALID_MESSAGE_METADATA" });
  } else {
    validateJsonValue(response.metadata, ["metadata"], issues);
  }
  if (!Array.isArray(response.blocks) || response.blocks.length > MAX_BLOCKS) {
    issues.push({ path: ["blocks"], code: "INVALID_BLOCK_LIST" });
  } else {
    const ids = new Set();
    let nodeCount = 0;
    function validateBlock(block, path, depth) {
      nodeCount += 1;
      if (nodeCount > MAX_COMPOSITION_NODES) {
        issues.push({ path, code: "COMPOSITION_NODE_LIMIT" });
        return;
      }
      if (!isRecord(block)) {
        issues.push({ path, code: "INVALID_BLOCK_ENVELOPE" });
        return;
      }
      validateAllowedFields(block, BLOCK_FIELDS, path, issues);
      if (
        typeof block.id !== "string" ||
        block.id.length < 1 ||
        block.id.length > 128
      ) {
        issues.push({ path: [...path, "id"], code: "INVALID_BLOCK_ID" });
      } else if (ids.has(block.id)) {
        issues.push({ path: [...path, "id"], code: "DUPLICATE_BLOCK_ID" });
      } else {
        ids.add(block.id);
      }
      if (typeof block.type !== "string" || block.type.length < 1 || block.type.length > 64) {
        issues.push({ path: [...path, "type"], code: "INVALID_BLOCK_TYPE" });
      }
      if (!["pending", "streaming", "complete", "error", "cancelled"].includes(block.status)) {
        issues.push({ path: [...path, "status"], code: "INVALID_BLOCK_STATUS" });
      }
      if (!Object.hasOwn(block, "content")) {
        issues.push({ path: [...path, "content"], code: "MISSING_CONTENT" });
      } else if (block.status === "error") {
        validateJsonValue(block.content, [...path, "content"], issues);
      } else if (BLOCK_TYPES.has(block.type)) {
        const blockIssues = validateBlockContent(block.type, block.content);
        for (const issue of blockIssues) {
          issues.push({ path: [...path, "content", ...issue.path], code: issue.code });
        }
      } else {
        validateJsonValue(block.content, [...path, "content"], issues);
      }
      if (!isRecord(block.metadata)) {
        issues.push({ path: [...path, "metadata"], code: "INVALID_BLOCK_METADATA" });
      } else {
        validateJsonValue(block.metadata, [...path, "metadata"], issues);
      }
      if (block.status === "error" && !isRecord(block.error)) {
        issues.push({ path: [...path, "error"], code: "MISSING_BLOCK_ERROR" });
      }
      if (Object.hasOwn(block, "error")) {
        validateResponseError(block.error, [...path, "error"], issues);
      }
      if (
        block.status === "complete" &&
        COMPOSABLE_TYPES.has(block.type) &&
        isRecord(block.content)
      ) {
        if (depth >= MAX_COMPOSITION_DEPTH) {
          if (Array.isArray(block.content.children) && block.content.children.length) {
            issues.push({ path: [...path, "content", "children"], code: "COMPOSITION_DEPTH_LIMIT" });
          }
        } else if (Array.isArray(block.content.children)) {
          block.content.children.forEach((child, index) =>
            validateBlock(child, [...path, "content", "children", index], depth + 1),
          );
        }
      }
    }
    response.blocks.forEach((block, index) => validateBlock(block, ["blocks", index], 1));
  }
  if (response.status === "error" && !Object.hasOwn(response, "error")) {
    issues.push({ path: ["error"], code: "MISSING_MESSAGE_ERROR" });
  }
  if (Object.hasOwn(response, "error")) {
    validateResponseError(response.error, ["error"], issues);
  }
  return issues;
}

function normalizeTable(content) {
  const normalized = { ...content };
  const rows = Array.isArray(normalized.rows)
    ? normalized.rows
    : Array.isArray(normalized.data)
      ? normalized.data
      : [];
  let columns = Array.isArray(normalized.columns) ? normalized.columns : [];
  if (!columns.length && rows.length && isRecord(rows[0])) {
    columns = Object.keys(rows[0]).map((key) => ({ key, label: key }));
  } else {
    columns = columns.map((column, index) =>
      typeof column === "string"
        ? { key: `column_${index + 1}`, label: column }
        : {
            ...column,
            key: column?.key ?? column?.field ?? `column_${index + 1}`,
            label: column?.label ?? column?.header ?? column?.key ?? `Column ${index + 1}`,
          },
    );
  }
  const keys = columns.map((column) => column.key);
  const normalizedRows = rows.map((row) => {
    if (!Array.isArray(row)) return row;
    return Object.fromEntries(keys.map((key, index) => [key, row[index] ?? null]));
  });
  delete normalized.data;
  return { ...normalized, columns, rows: normalizedRows };
}

function normalizeChart(content) {
  const normalized = { ...content };
  const aliases = { column: "bar", donut: "pie", doughnut: "pie" };
  if (aliases[normalized.chartType]) normalized.chartType = aliases[normalized.chartType];
  if (
    !Array.isArray(normalized.data) &&
    Array.isArray(normalized.labels) &&
    Array.isArray(normalized.datasets)
  ) {
    const series = normalized.datasets.map((dataset, index) => ({
      key: isRecord(dataset) ? dataset.key ?? `series_${index + 1}` : `series_${index + 1}`,
      name: isRecord(dataset)
        ? dataset.name ?? dataset.label ?? `Series ${index + 1}`
        : `Series ${index + 1}`,
      ...(isRecord(dataset) && dataset.color ? { color: dataset.color } : {}),
    }));
    normalized.data = normalized.labels.map((label, index) => ({
      label,
      ...Object.fromEntries(
        normalized.datasets.map((dataset, datasetIndex) => [
          series[datasetIndex].key,
          isRecord(dataset) && Array.isArray(dataset.data)
            ? dataset.data[index]
            : null,
        ]),
      ),
    }));
    normalized.xKey = normalized.xKey ?? "label";
    normalized.series = normalized.series ?? series;
  }
  delete normalized.labels;
  delete normalized.datasets;
  return normalized;
}

const CARD_FLAT_KPI_KEYS = new Set([
  "title",
  "description",
  "variant",
  "value",
  "label",
  "metric",
  "trend",
  "hint",
  "children",
]);

function scalarKpiValue(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return undefined;
}

function coerceFlatCardKpiOnCard(content, changes) {
  if (!isRecord(content)) return content;
  if (Array.isArray(content.children) && content.children.length > 0) {
    return content;
  }
  const title =
    typeof content.title === "string" && content.title.trim().length > 0
      ? content.title.trim()
      : null;
  if (!title) return content;

  const value = scalarKpiValue(content.value);
  const label = scalarKpiValue(content.label);
  const metric = scalarKpiValue(content.metric);
  if (value === undefined && label === undefined && metric === undefined) {
    return content;
  }

  const statLabel =
    typeof label === "string"
      ? String(label).slice(0, 500)
      : title.slice(0, 500);
  const statValue = value ?? metric ?? label ?? title;
  const props = {
    label: statLabel,
    value: statValue,
  };
  if (typeof content.hint === "string" && content.hint.trim()) {
    props.hint = content.hint.trim().slice(0, 500);
  } else if (typeof content.description === "string" && content.description.trim()) {
    props.hint = content.description.trim().slice(0, 500);
  }
  if (typeof content.trend === "string" && content.trend.trim()) {
    props.trend = content.trend.trim().slice(0, 200);
  }

  recordNormalizationChange(changes, ["children"], "CARD_FLAT_KPI_COERCED", {
    title,
    value: content.value,
    label: content.label,
    metric: content.metric,
    trend: content.trend,
    hint: content.hint,
  });

  for (const key of Object.keys(content)) {
    if (!CARD_FLAT_KPI_KEYS.has(key)) {
      recordNormalizationChange(changes, [key], "UNKNOWN_FIELD_IGNORED", content[key]);
    }
  }

  return {
    ...(typeof content.title === "string" ? { title: content.title } : {}),
    ...(typeof content.description === "string"
      ? { description: content.description }
      : {}),
    ...(content.variant !== undefined ? { variant: content.variant } : {}),
    children: [{ type: "custom", component: "StatCard", props }],
  };
}

function coerceFlatCustomProps(content, changes) {
  if (!isRecord(content) || isRecord(content.props)) return content;

  const componentFields = Object.hasOwn(CUSTOM_COMPONENT_FIELDS, content.component)
    ? CUSTOM_COMPONENT_FIELDS[content.component]
    : undefined;
  if (!componentFields) return content;

  const props = {};
  const remaining = { ...content };
  for (const [key, value] of Object.entries(content)) {
    if (componentFields.has(key)) {
      props[key] = value;
      delete remaining[key];
    }
  }
  if (!Object.keys(props).length) return content;

  const change = recordNormalizationChange(changes, ["props"], "CUSTOM_FLAT_PROPS");
  if (change) {
    change.component = content.component;
    change.message = "Flat custom component fields were moved into props.";
  }
  return { ...remaining, props };
}

function coerceStringChildrenOnContainer(content, changes) {
  if (!isRecord(content) || !Array.isArray(content.children)) return content;
  let changed = false;
  const children = content.children.map((child, index) => {
    if (typeof child !== "string") return child;
    changed = true;
    recordNormalizationChange(
      changes,
      ["children", index],
      "STRING_CHILD_COERCED",
      child,
    );
    return { type: "text", content: child.slice(0, MAX_TEXT) };
  });
  return changed ? { ...content, children } : content;
}

function normalizeAliases(type, content) {
  if (!isRecord(content)) return content;
  if (type === "table") return normalizeTable(content);
  if (type === "chart") return normalizeChart(content);
  if (type === "image") {
    const { src, altText, ...rest } = content;
    return {
      ...rest,
      url: content.url ?? src,
      alt: content.alt ?? altText,
    };
  }
  return content;
}

function recordNormalizationChange(changes, path, code, preservedValue) {
  if (changes.length >= 50) return undefined;
  const change = { path: path.slice(0, 8), code };
  if (arguments.length >= 4) {
    const safeValue = preserveRawContent(preservedValue);
    const serialized = JSON.stringify(safeValue);
    const preservedChars = changes.preservedChars ?? 0;
    if (preservedChars + serialized.length <= MAX_PRESERVED_FIELD_CHARS) {
      change.preservedValue = safeValue;
      changes.preservedChars = preservedChars + serialized.length;
    } else {
      change.preservedValueTruncated = true;
    }
  }
  changes.push(change);
  return change;
}

function keepAllowedFields(value, allowedFields, path, changes) {
  if (!isRecord(value)) return value;
  const output = {};
  for (const [key, item] of Object.entries(value)) {
    if (allowedFields.has(key)) {
      output[key] = item;
    } else {
      recordNormalizationChange(
        changes,
        [...path, key.slice(0, 100)],
        "UNKNOWN_FIELD_IGNORED",
        item,
      );
    }
  }
  return output;
}

function normalizeFormField(field, index, changes) {
  if (!isRecord(field)) return field;

  let fieldType = field.fieldType ?? field.type;
  if (fieldType === "radio" || fieldType === "dropdown" || fieldType === "choice") {
    fieldType = "select";
    recordNormalizationChange(changes, ["fields", index, "fieldType"], "FIELD_TYPE_ALIAS");
  }
  const name =
    typeof field.name === "string" && field.name.length
      ? field.name.slice(0, 100)
      : typeof field.id === "string" && field.id.length
        ? field.id.slice(0, 100)
        : `question_${index + 1}`;
  const label =
    typeof field.label === "string" && field.label.length
      ? field.label.slice(0, 200)
      : typeof field.question === "string" && field.question.length
        ? field.question.slice(0, 200)
        : name;
  const description =
    typeof field.description === "string" && field.description.trim().length
      ? field.description.trim().slice(0, 2000)
      : undefined;
  const input = {
    ...field,
    fieldType,
    name,
    label,
    ...(description ? { description } : {}),
  };
  delete input.type;
  delete input.id;
  delete input.question;

  if (field.fieldType === undefined && field.type !== undefined) {
    recordNormalizationChange(changes, ["fields", index, "type"], "FIELD_TYPE_ALIAS");
  }
  if (field.name === undefined && field.id !== undefined) {
    recordNormalizationChange(changes, ["fields", index, "id"], "FIELD_NAME_ALIAS");
  }
  if (field.label === undefined && field.question !== undefined) {
    recordNormalizationChange(changes, ["fields", index, "question"], "FIELD_LABEL_ALIAS");
  }

  if (fieldType === "select" && Array.isArray(field.options)) {
    input.options = field.options.slice(0, 50).map((option, optionIndex) => {
      if (typeof option === "string" || typeof option === "number") {
        const value = String(option).slice(0, 200);
        recordNormalizationChange(
          changes,
          ["fields", index, "options", optionIndex],
          "OPTION_VALUE_NORMALIZED",
        );
        return { value, label: value };
      }
      if (!isRecord(option)) return option;
      const optionValue = option.value ?? option.id ?? option.key ?? option.label;
      const optionLabel = option.label ?? option.name ?? option.value ?? option.key;
      const normalizedOption = keepAllowedFields(
        { ...option, value: optionValue, label: optionLabel },
        new Set(["value", "label"]),
        ["fields", index, "options", optionIndex],
        changes,
      );
      if (normalizedOption.value !== option.value) {
        recordNormalizationChange(
          changes,
          ["fields", index, "options", optionIndex],
          "OPTION_SHAPE_NORMALIZED",
        );
      }
      return normalizedOption;
    });
    if (field.options.length > 50) {
      recordNormalizationChange(changes, ["fields", index, "options"], "OPTION_LIMIT_APPLIED");
    }
  }
  if (isRecord(input.visibleWhen)) {
    input.visibleWhen = keepAllowedFields(
      input.visibleWhen,
      new Set(["field", "equals"]),
      ["fields", index, "visibleWhen"],
      changes,
    );
  }

  const allowedFields = Object.hasOwn(FORM_FIELD_FIELDS, fieldType)
    ? FORM_FIELD_FIELDS[fieldType]
    : new Set(["fieldType", "name", "label", "required"]);
  return keepAllowedFields(input, allowedFields, ["fields", index], changes);
}

function normalizeBlockContent(type, content, changes) {
  if (!isRecord(content)) return content;
  const allowedFields = CONTENT_FIELDS[type];
  if (!allowedFields) return content;
  const normalized = keepAllowedFields(content, allowedFields, [], changes);

  if (type === "table" && Array.isArray(normalized.columns)) {
    normalized.columns = normalized.columns.map((column, index) => {
      if (!isRecord(column)) return column;
      const result = keepAllowedFields(
        column,
        new Set(["key", "label", "align"]),
        ["columns", index],
        changes,
      );
      if (result.align === "start") {
        result.align = "left";
        recordNormalizationChange(changes, ["columns", index, "align"], "ALIGNMENT_ALIAS");
      } else if (result.align === "end") {
        result.align = "right";
        recordNormalizationChange(changes, ["columns", index, "align"], "ALIGNMENT_ALIAS");
      }
      else if (
        result.align !== undefined &&
        !["left", "center", "right"].includes(result.align)
      ) {
        result.align = "left";
        recordNormalizationChange(changes, ["columns", index, "align"], "INVALID_ALIGNMENT_IGNORED");
      }
      return result;
    });
  }

  if (type === "chart" && Array.isArray(normalized.series)) {
    normalized.series = normalized.series.map((series, index) =>
      keepAllowedFields(
        series,
        new Set(["key", "name", "color"]),
        ["series", index],
        changes,
      ),
    );
  }

  if (type === "form" && Array.isArray(normalized.fields)) {
    normalized.fields = normalized.fields
      .slice(0, 30)
      .map((field, index) => normalizeFormField(field, index, changes));
    if (content.fields.length > 30) {
      recordNormalizationChange(changes, ["fields"], "FIELD_LIMIT_APPLIED");
    }
  }

  if (type === "custom" && isRecord(normalized.props)) {
    const componentFields = Object.hasOwn(
      CUSTOM_COMPONENT_FIELDS,
      normalized.component,
    )
      ? CUSTOM_COMPONENT_FIELDS[normalized.component]
      : undefined;
    if (componentFields) {
      normalized.props = keepAllowedFields(
        normalized.props,
        componentFields,
        ["props"],
        changes,
      );
      if (
        normalized.component === "InfoCard" &&
        normalized.props.variant !== undefined &&
        !["default", "warning"].includes(normalized.props.variant)
      ) {
        delete normalized.props.variant;
        recordNormalizationChange(changes, ["props", "variant"], "INVALID_OPTIONAL_VALUE_IGNORED");
      }
      if (
        normalized.component === "ProgressCard" &&
        normalized.props.max !== undefined &&
        !isFiniteNumber(normalized.props.max)
      ) {
        delete normalized.props.max;
        recordNormalizationChange(changes, ["props", "max"], "INVALID_OPTIONAL_VALUE_IGNORED");
      }
      for (const key of ["hint", "trend", "description"]) {
        if (
          normalized.props[key] !== undefined &&
          typeof normalized.props[key] !== "string"
        ) {
          delete normalized.props[key];
          recordNormalizationChange(changes, ["props", key], "INVALID_OPTIONAL_VALUE_IGNORED");
        }
      }
    }
  }

  if (type === "map") {
    if (isRecord(normalized.center)) {
      normalized.center = keepAllowedFields(
        normalized.center,
        new Set(["lat", "lng"]),
        ["center"],
        changes,
      );
    }
    if (Array.isArray(normalized.markers)) {
      normalized.markers = normalized.markers.map((marker, index) =>
        keepAllowedFields(
          marker,
          new Set(["lat", "lng", "label", "description"]),
          ["markers", index],
          changes,
        ),
      );
    }
  }

  return normalized;
}

function removeInvalidFormFields(content, changes) {
  if (!Array.isArray(content.fields)) return content;

  let fields = content.fields;
  for (let attempt = 0; attempt < content.fields.length; attempt += 1) {
    const issues = validateBlockContent("form", { ...content, fields });
    const invalidIndexes = new Set(
      issues
        .filter(
          (issue) =>
            issue.path[0] === "fields" &&
            Number.isInteger(issue.path[1]),
        )
        .map((issue) => issue.path[1]),
    );
    if (!invalidIndexes.size || fields.length <= invalidIndexes.size) break;

    for (const issue of issues) {
      if (issue.path[0] === "fields" && invalidIndexes.has(issue.path[1])) {
        recordNormalizationChange(
          changes,
          issue.path,
          issue.code,
          fields[issue.path[1]],
        );
      }
    }
    fields = fields.filter((_, index) => !invalidIndexes.has(index));
  }

  if (fields.length === content.fields.length) return content;
  const description =
    typeof content.description === "string" ? content.description : "";
  const omissionNote = "برخی فیلدهای ناسازگار فرم نمایش داده نشدند.";
  return {
    ...content,
    fields,
    description: [description, omissionNote]
      .filter(Boolean)
      .join(" ")
      .slice(0, 2000),
  };
}

function assignBlockId(candidate, context) {
  const id =
    typeof candidate === "string" &&
    candidate.length > 0 &&
    candidate.length <= 128 &&
    !context.ids.has(candidate)
      ? candidate
      : `block-${context.nextId++}`;
  context.ids.add(id);
  return id;
}

function hasNodeCapacity(context, reservedNodes = 0) {
  if (context.nodeCount < MAX_COMPOSITION_NODES - reservedNodes) return true;
  if (!context.warnings.includes("COMPOSITION_NODE_LIMIT")) {
    context.warnings.push("COMPOSITION_NODE_LIMIT");
  }
  return false;
}

function createErrorBlock(
  type,
  content,
  issue,
  context,
  code = "INVALID_BLOCK_CONTENT",
  countNode = true,
  normalizationChanges = [],
) {
  if (countNode) context.nodeCount += 1;
  const preserved = preserveRawContent(content);
  return {
    id: assignBlockId(null, context),
    type,
    status: "error",
    content: preserved,
    metadata: {
      diagnostics: {
        code,
        validationCode: issue.code,
        path: issue.path,
        rawTruncated: isRecord(preserved) && preserved.truncated === true,
        ...(normalizationChanges.length ? { changes: normalizationChanges } : {}),
      },
    },
    error: {
      code,
      message: "محتوای این بلوک معتبر یا مجاز نیست.",
      retryable: false,
      details: {
        path: issue.path.map(String),
        validationCode: issue.code,
      },
    },
  };
}

function createTextBlocks(text, context, reservedNodes = 0) {
  if (!hasNodeCapacity(context, reservedNodes)) return [];
  if (text.length > MAX_TEXT) {
    return [
      createErrorBlock(
        "text",
        text,
        { path: [], code: "TEXT_TOO_LONG" },
        context,
      ),
    ];
  }
  const safeText = redactString(text).slice(0, MAX_TEXT);
  const codeFence = /```([A-Za-z0-9_+#.-]{0,50})[^\S\r\n]*\r?\n([\s\S]*?)```/g;
  const blocks = [];
  function makeTextBlock(content) {
    context.nodeCount += 1;
    return {
      id: assignBlockId(null, context),
      type: "text",
      status: "complete",
      content,
      metadata: {},
    };
  }
  let lastIndex = 0;
  let match;
  while ((match = codeFence.exec(safeText)) !== null) {
    if (!hasNodeCapacity(context, reservedNodes)) break;
    const prose = safeText.slice(lastIndex, match.index);
    if (prose.trim()) {
      blocks.push(makeTextBlock(escapeHtmlTags(prose)));
    }
    const codeBlock = createNormalizedBlock({
      type: "code",
      code: match[2].slice(0, MAX_TEXT),
      language: match[1] || "text",
    }, context, 1, reservedNodes);
    blocks.push(...(Array.isArray(codeBlock) ? codeBlock : [codeBlock]));
    lastIndex = codeFence.lastIndex;
    if (context.nodeCount >= MAX_COMPOSITION_NODES) break;
  }
  const remainder = safeText.slice(lastIndex);
  if (
    (remainder.trim() || blocks.length === 0) &&
    hasNodeCapacity(context, reservedNodes)
  ) {
    blocks.push(makeTextBlock(escapeHtmlTags(remainder)));
  }
  return blocks;
}

function addPayloadItems(items, context, reservedNodes = 0) {
  const isOverLimit = items.length > MAX_BLOCKS;
  if (isOverLimit && !context.warnings.includes("BLOCK_LIMIT_EXCEEDED")) {
    context.warnings.push("BLOCK_LIMIT_EXCEEDED");
  }
  const visibleItems = items.slice(0, isOverLimit ? MAX_BLOCKS - 1 : MAX_BLOCKS);
  const blocks = visibleItems.flatMap((item, index) =>
    addPayload(
      item,
      context,
      reservedNodes +
        visibleItems.length -
        index -
        1 +
        (isOverLimit ? 1 : 0),
    ),
  );
  if (isOverLimit && hasNodeCapacity(context, reservedNodes)) {
    blocks.push(
      createErrorBlock(
        "unknown",
        {
          omittedBlockCount: items.length - visibleItems.length,
          omittedBlocks: items.slice(visibleItems.length, visibleItems.length + 10),
        },
        { path: [], code: "BLOCK_LIMIT_EXCEEDED" },
        context,
        "BLOCK_LIMIT_EXCEEDED",
      ),
    );
  }
  return blocks;
}

function addPayload(payload, context, reservedNodes = 0) {
  if (!hasNodeCapacity(context, reservedNodes)) return [];
  if (typeof payload === "string") {
    let parsed;
    try {
      parsed = JSON.parse(payload);
    } catch {
      return createTextBlocks(payload, context, reservedNodes);
    }
    if (
      isRecord(parsed) &&
      (Array.isArray(parsed.blocks) || typeof parsed.type === "string")
    ) {
      return addPayload(parsed, context, reservedNodes);
    }
    return [
      createErrorBlock(
        "unknown",
        payload,
        { path: [], code: "JSON_NOT_A_BLOCK" },
        context,
        "JSON_NOT_A_BLOCK",
      ),
    ];
  }
  if (Array.isArray(payload)) {
    return addPayloadItems(payload, context, reservedNodes);
  }
  if (!isRecord(payload)) {
    return [
      createErrorBlock(
        "unknown",
        payload,
        { path: [], code: "INVALID_BLOCK_ENVELOPE" },
        context,
        "INVALID_BLOCK_ENVELOPE",
      ),
    ];
  }
  if (Array.isArray(payload.blocks)) {
    return addPayloadItems(payload.blocks, context, reservedNodes);
  }
  return createNormalizedBlock(payload, context, 1, reservedNodes);
}

function normalizeStructuredOutput(part, context, reservedNodes = 0) {
  if (!hasNodeCapacity(context, reservedNodes)) return [];
  if (part.name === "submit_content_blocks") {
    if (typeof part.arguments === "string") {
      try {
        return addPayload(JSON.parse(part.arguments), context, reservedNodes);
      } catch {
        return [
          createErrorBlock(
            "unknown",
            part.arguments,
            { path: ["arguments"], code: "MALFORMED_STRUCTURED_OUTPUT" },
            context,
            "MALFORMED_STRUCTURED_OUTPUT",
          ),
        ];
      }
    }
    return addPayload(part.arguments, context, reservedNodes);
  }
  return [];
}

function normalizeProviderParts(result, context) {
  if (!Array.isArray(result.parts) || result.parts.length === 0) return null;
  const isOverLimit = result.parts.length > MAX_BLOCKS;
  if (isOverLimit && !context.warnings.includes("BLOCK_LIMIT_EXCEEDED")) {
    context.warnings.push("BLOCK_LIMIT_EXCEEDED");
  }
  const parts = result.parts.slice(
    0,
    isOverLimit ? MAX_BLOCKS - 1 : MAX_BLOCKS,
  );
  const futureOutputParts = new Array(parts.length + 1).fill(0);
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index];
    const hasOutput =
      (part?.kind === "text" && typeof part.text === "string") ||
      (part?.kind === "structured_output" &&
        part.name === "submit_content_blocks");
    futureOutputParts[index] =
      futureOutputParts[index + 1] + (hasOutput ? 1 : 0);
  }
  const blocks = [];
  for (const [index, part] of parts.entries()) {
    const reservedNodes =
      futureOutputParts[index + 1] + (isOverLimit ? 1 : 0);
    if (part?.kind === "text" && typeof part.text === "string") {
      blocks.push(...createTextBlocks(part.text, context, reservedNodes));
    } else if (part?.kind === "structured_output") {
      blocks.push(...normalizeStructuredOutput(part, context, reservedNodes));
    }
  }
  if (isOverLimit && hasNodeCapacity(context)) {
    blocks.push(
      createErrorBlock(
        "unknown",
        {
          omittedPartCount: result.parts.length - parts.length,
          omittedParts: result.parts.slice(parts.length, parts.length + 10),
        },
        { path: [], code: "BLOCK_LIMIT_EXCEEDED" },
        context,
        "BLOCK_LIMIT_EXCEEDED",
      ),
    );
  }
  return blocks;
}

function createNormalizedBlock(raw, context, parentDepth = 1, reservedNodes = 0) {
  if (!hasNodeCapacity(context, reservedNodes)) return [];
  if (!isRecord(raw)) {
    return createErrorBlock(
      "unknown",
      raw,
      { path: [], code: "INVALID_BLOCK_ENVELOPE" },
      context,
      "INVALID_BLOCK_ENVELOPE",
    );
  }

  const rawType = typeof raw.type === "string" ? raw.type : "unknown";
  let type = rawType.slice(0, 64) || "unknown";
  const hasContractEnvelope =
    Object.hasOwn(raw, "content") &&
    (Object.hasOwn(raw, "id") ||
      Object.hasOwn(raw, "status") ||
      Object.hasOwn(raw, "metadata") ||
      Object.hasOwn(raw, "error"));
  let content = hasContractEnvelope
    ? raw.content
    : type === "text"
      ? raw.content
      : Object.fromEntries(
        Object.entries(raw).filter(
          ([key]) =>
            !["type", "id", "metadata", "error"].includes(key) &&
            (type === "tool_result" || key !== "status"),
        ),
      );
  if (type === "text" && isRecord(content) && typeof content.text === "string") {
    content = content.text;
  }
  if (type === "text" && typeof content === "string") {
    return createTextBlocks(content, context, reservedNodes);
  }
  context.nodeCount += 1;

  if (!BLOCK_TYPES.has(type)) {
    const safeUnknownContent = preserveRawContent(content);
    return {
      id: assignBlockId(raw.id, context),
      type,
      status: "complete",
      content: safeUnknownContent,
      metadata: { diagnostics: { code: "UNKNOWN_BLOCK_TYPE" } },
    };
  }

  const normalizationChanges = [];
  if (
    type === "grid" &&
    isRecord(content) &&
    Array.isArray(content.columns) &&
    Array.isArray(content.rows) &&
    !Array.isArray(content.children)
  ) {
    type = "table";
    recordNormalizationChange(
      normalizationChanges,
      ["type"],
      "GRID_TABLE_SHAPE_NORMALIZED",
    );
  }

  content = normalizeAliases(type, content);
  if (
    type === "card" &&
    isRecord(content) &&
    Array.isArray(content.fields) &&
    content.fields.length > 0
  ) {
    type = "form";
    const title =
      typeof content.title === "string" && content.title.trim().length > 0
        ? content.title.trim()
        : "فرم";
    content = {
      title,
      fields: content.fields,
      ...(typeof content.description === "string"
        ? { description: content.description }
        : {}),
      ...(typeof content.submitLabel === "string"
        ? { submitLabel: content.submitLabel }
        : {}),
    };
    recordNormalizationChange(
      normalizationChanges,
      ["type"],
      "CARD_FORM_SHAPE_NORMALIZED",
    );
  }
  if (type === "card" && isRecord(content)) {
    content = coerceFlatCardKpiOnCard(content, normalizationChanges);
  }
  if (type === "custom" && isRecord(content)) {
    content = coerceFlatCustomProps(content, normalizationChanges);
  }
  if (COMPOSABLE_TYPES.has(type) && isRecord(content)) {
    if (Array.isArray(content.children)) {
      content = coerceStringChildrenOnContainer(content, normalizationChanges);
    }
    const depthIssue =
      parentDepth > MAX_COMPOSITION_DEPTH && Array.isArray(content.children);
    if (depthIssue) {
      return createErrorBlock(
        type,
        content,
        { path: ["children"], code: "COMPOSITION_DEPTH_LIMIT" },
        context,
        "INVALID_BLOCK_CONTENT",
        false,
        normalizationChanges,
      );
    }
    if (
      Array.isArray(content.children) &&
      content.children.length > MAX_CONTAINER_CHILDREN
    ) {
      return createErrorBlock(
        type,
        content,
        { path: ["children"], code: "CHILD_LIMIT_EXCEEDED" },
        context,
        "INVALID_BLOCK_CONTENT",
        false,
        normalizationChanges,
      );
    }
    if (Array.isArray(content.children)) {
      const nested = content.children.flatMap((child, index) =>
        addNestedBlock(
          child,
          context,
          parentDepth + 1,
          reservedNodes + content.children.length - index - 1,
        ),
      );
      content = { ...content, children: nested };
    }
  }

  content = normalizeBlockContent(type, content, normalizationChanges);
  let safeContent = sanitizeJson(content);
  if (type === "form") {
    safeContent = removeInvalidFormFields(safeContent, normalizationChanges);
  }
  const issues = validateBlockContent(type, safeContent);
  if (issues.length) {
    return createErrorBlock(
      type,
      content,
      issues[0],
      context,
      "INVALID_BLOCK_CONTENT",
      false,
      normalizationChanges,
    );
  }
  return {
    id: assignBlockId(raw.id, context),
    type,
    status: "complete",
    content: safeContent,
    metadata: normalizationChanges.length
      ? {
          diagnostics: {
            code: "CONTENT_NORMALIZED",
            changes: normalizationChanges,
          },
        }
      : {},
  };
}

function addNestedBlock(raw, context, depth, reservedNodes = 0) {
  if (raw?.type === "text" && typeof raw.content === "string") {
    return createTextBlocks(raw.content, context, reservedNodes);
  }
  return createNormalizedBlock(raw, context, depth, reservedNodes);
}

function collectWireBlocksForFormCheck(blocks, collected = []) {
  if (!Array.isArray(blocks)) return collected;
  for (const block of blocks) {
    if (!isRecord(block)) continue;
    collected.push(block);
    if (
      COMPOSABLE_TYPES.has(block.type) &&
      isRecord(block.content) &&
      Array.isArray(block.content.children)
    ) {
      collectWireBlocksForFormCheck(block.content.children, collected);
    }
  }
  return collected;
}

function wireResponseHasValidForm(blocks) {
  return collectWireBlocksForFormCheck(blocks).some(
    (block) =>
      block.type === "form" &&
      block.status === "complete" &&
      isRecord(block.content) &&
      Array.isArray(block.content.fields) &&
      block.content.fields.length > 0,
  );
}

function coerceFieldsNeededEntry(entry) {
  if (typeof entry === "string" && entry.trim().length > 0) {
    return entry.trim();
  }
  if (isRecord(entry) && typeof entry.label === "string" && entry.label.trim()) {
    return entry.label.trim();
  }
  return null;
}

function inferFormFieldTypeFromLabel(label) {
  const text = label.trim();
  if (/موانع|توضیح|شرح|یادداشت|مستندات|لینک/.test(text)) {
    return "textarea";
  }
  if (/تعداد|عدد|میانگین|ساعت|شاخص|درصد/.test(text)) {
    return "number";
  }
  if (text.length > 56) {
    return "textarea";
  }
  return "text";
}

function allocateStableFormFieldName(index, usedNames) {
  let candidate = `evidence_${index + 1}`;
  if (!usedNames.has(candidate)) {
    return candidate;
  }
  let suffix = 2;
  while (usedNames.has(`${candidate}_${suffix}`)) {
    suffix += 1;
  }
  return `${candidate}_${suffix}`;
}

function buildEvaluationFormContextFromToolData(data) {
  const context = {};
  if (typeof data.recordId === "string" && data.recordId.trim()) {
    context.recordId = data.recordId.trim();
  }
  if (typeof data.phase === "string" && data.phase.trim()) {
    context.phase = data.phase.trim();
  }
  const assignmentId =
    typeof data.assignmentId === "string" && data.assignmentId.trim()
      ? data.assignmentId.trim()
      : typeof data.assignment_id === "string" && data.assignment_id.trim()
        ? data.assignment_id.trim()
        : null;
  if (assignmentId) {
    context.assignmentId = assignmentId;
  }
  if (typeof data.formPurpose === "string" && data.formPurpose.trim()) {
    context.formPurpose = data.formPurpose.trim();
  } else {
    context.formPurpose = "mid_cycle_evidence";
  }
  context.synthesizedFromToolResult = true;
  return context;
}

function findToolResultReadyForFormFallback(blocks) {
  for (const block of collectWireBlocksForFormCheck(blocks)) {
    if (block.type !== "tool_result" || !isRecord(block.content)) continue;
    const data = block.content.data;
    if (!isRecord(data) || data.formReady !== true) continue;
    const labels = (Array.isArray(data.fieldsNeeded) ? data.fieldsNeeded : [])
      .map(coerceFieldsNeededEntry)
      .filter(Boolean);
    if (!labels.length) continue;
    return { toolBlock: block, data, labels };
  }
  return null;
}

export function synthesizeFormBlocksFromToolResults(blocks, context) {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return blocks;
  }
  if (wireResponseHasValidForm(blocks)) {
    return blocks;
  }
  const source = findToolResultReadyForFormFallback(blocks);
  if (!source || !hasNodeCapacity(context)) {
    return blocks;
  }

  const usedNames = new Set();
  const fields = source.labels.slice(0, 30).map((label, index) => {
    const name = allocateStableFormFieldName(index, usedNames);
    usedNames.add(name);
    return {
      fieldType: inferFormFieldTypeFromLabel(label),
      name,
      label,
      required: true,
    };
  });

  const summary =
    typeof source.toolBlock.content?.summary === "string"
      ? source.toolBlock.content.summary.trim()
      : "";
  const rawForm = {
    type: "form",
    title: "فرم تکمیل شواهد",
    ...(summary ? { description: summary.slice(0, 2000) } : {}),
    submitLabel: "ارسال پاسخ‌ها",
    fields,
  };

  const formBlock = createNormalizedBlock(rawForm, context, 0, 0);
  if (!isRecord(formBlock) || formBlock.type !== "form" || formBlock.status !== "complete") {
    return blocks;
  }

  const evaluationForm = buildEvaluationFormContextFromToolData(source.data);
  formBlock.metadata = {
    ...(isRecord(formBlock.metadata) ? formBlock.metadata : {}),
    evaluationForm,
    diagnostics: {
      code: "FORM_SYNTHESIZED_FROM_TOOL_RESULT",
      sourceToolName:
        typeof source.toolBlock.content?.toolName === "string"
          ? source.toolBlock.content.toolName
          : undefined,
    },
  };

  const next = [...blocks];
  const toolIndex = next.indexOf(source.toolBlock);
  if (toolIndex >= 0) {
    next.splice(toolIndex + 1, 0, formBlock);
  } else {
    next.push(formBlock);
  }
  return next;
}

export function normalizeAIResponse(
  providerResult,
  {
    messageId = randomUUID(),
    requestId = randomUUID(),
    createdAt = new Date().toISOString(),
    includeRawOutput = false,
  } = {},
) {
  const source = providerResult?.structuredOutput ?? providerResult;
  if (
    isRecord(source) &&
    source.schemaVersion !== undefined &&
    !SUPPORTED_AI_RESPONSE_SCHEMA_VERSIONS.has(source.schemaVersion)
  ) {
    throw new ResponseNormalizationError(
      "UNSUPPORTED_SCHEMA_VERSION",
      "Unsupported AI response schema version.",
    );
  }

  const context = {
    ids: new Set(),
    nextId: 1,
    nodeCount: 0,
    warnings: [],
  };
  let blocks = normalizeProviderParts(providerResult ?? {}, context);
  if (blocks === null) blocks = addPayload(source, context);
  if (!blocks.length) {
    blocks = [
      createErrorBlock(
        "unknown",
        source ?? null,
        { path: [], code: "EMPTY_MODEL_OUTPUT" },
        context,
        "EMPTY_MODEL_OUTPUT",
      ),
    ];
  }
  blocks = blocks.slice(0, MAX_BLOCKS);
  blocks = synthesizeFormBlocksFromToolResults(blocks, context);
  if (blocks.length > MAX_BLOCKS) {
    blocks = blocks.slice(0, MAX_BLOCKS);
  }
  const status = blocks.length > 0 ? "complete" : "error";
  const response = {
    schemaVersion: AI_RESPONSE_SCHEMA_VERSION,
    messageId,
    requestId,
    status,
    blocks,
    metadata: {
      createdAt,
      ...(status === "complete" ? { completedAt: new Date().toISOString() } : {}),
      ...(providerResult?.usage ? { usage: providerResult.usage } : {}),
      ...(context.warnings.length || includeRawOutput
        ? {
            extensions: {
              ...(context.warnings.length
                ? { normalizationWarnings: context.warnings }
                : {}),
              ...(includeRawOutput
                ? {
                    rawOutput: preserveRawContent(
                      providerResult?.rawProviderResponse ??
                        providerResult?.parts ??
                        providerResult?.structuredOutput ??
                        source,
                    ),
                  }
                : {}),
            },
          }
        : {}),
    },
    ...(status === "error"
      ? {
          error: {
            code: "INVALID_MODEL_OUTPUT",
            message: "پاسخ مدل شامل محتوای قابل‌نمایش معتبر نبود.",
            retryable: true,
          },
        }
      : {}),
  };
  const validationIssues = validateAIResponse(response);
  if (validationIssues.length) {
    throw new ResponseNormalizationError(
      "NORMALIZATION_FAILED",
      "Normalized AI response failed contract validation.",
    );
  }
  return response;
}
