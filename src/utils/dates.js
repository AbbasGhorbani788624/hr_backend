const FARSI_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Normalize Persian/Arabic-Indic digits to Western (0-9) for API dates and numbers. */
export const toWesternDigits = (value) =>
  String(value ?? "")
    .replace(/[۰-۹]/g, (digit) => String(FARSI_DIGITS.indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)));

/** تاریخ تقویم امروز (پیش‌فرض تهران) برای فیلتر «امروز» در APIها. */
export const calendarTodayIso = (timeZone = "Asia/Tehran") =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

export const formatDate = (value) => {
  if (value == null || value === "") return null;

  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
};

export const parseDate = (value) => {
  if (value == null || value === "") return null;

  if (value instanceof Date) {
    return new Date(`${value.toISOString().slice(0, 10)}T00:00:00.000Z`);
  }

  const dateOnly = toWesternDigits(value).trim().slice(0, 10);
  return new Date(`${dateOnly}T00:00:00.000Z`);
};

export const parseDateTime = (value) => {
  if (value == null || value === "") return null;
  if (value instanceof Date) return value;

  return new Date(toWesternDigits(value));
};