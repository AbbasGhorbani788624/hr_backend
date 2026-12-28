import { createError } from "../../errors/error.js";
import { calendarTodayIso, parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

export const ORG_STRUCTURE_VERSION_VALID_FROM_FUTURE =
  "ORG_STRUCTURE_VERSION_VALID_FROM_IN_FUTURE";

/**
 * مقایسهٔ تاریخ فقط-روز (ISO YYYY-MM-DD) — هم‌تراز calendarTodayIso (Asia/Tehran).
 */
export const compareDateOnlyIso = (leftIso, rightIso) => {
  if (leftIso === rightIso) {
    return 0;
  }
  return leftIso < rightIso ? -1 : 1;
};

export const isDecreeValidFromInFuture = (
  validFrom,
  { referenceTodayIso = calendarTodayIso() } = {},
) => {
  if (validFrom == null || validFrom === "") {
    return false;
  }
  const decreeIso =
    validFrom instanceof Date ? toDateOnly(validFrom) : toDateOnly(parseDate(validFrom));
  return compareDateOnlyIso(decreeIso, referenceTodayIso) > 0;
};

/**
 * Policy A — تاریخ مصوبه نمی‌تواند بعد از امروز (تقویم تهران) باشد.
 */
export const assertDecreeValidFromNotFuture = (
  validFrom,
  { referenceTodayIso = calendarTodayIso() } = {},
) => {
  if (validFrom == null || validFrom === "") {
    return;
  }
  const decreeIso =
    validFrom instanceof Date ? toDateOnly(validFrom) : toDateOnly(parseDate(validFrom));
  if (compareDateOnlyIso(decreeIso, referenceTodayIso) > 0) {
    throw createError(
      "تاریخ اثر مصوبه نمی‌تواند بعد از امروز باشد؛ عملیاتی‌سازی با تاریخ روز جاری انجام می‌شود",
      409,
      ORG_STRUCTURE_VERSION_VALID_FROM_FUTURE,
      {
        validFrom: decreeIso,
        referenceToday: referenceTodayIso,
      },
    );
  }
};