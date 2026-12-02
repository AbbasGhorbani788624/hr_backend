export const normalizeText = (value) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : value;

export const normalizeNullableText = (value) => {
  if (typeof value !== "string") return null;

  const normalized = normalizeText(value);

  return normalized || null;
};

export const normalizeEmail = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : value;