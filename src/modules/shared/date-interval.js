import { createError } from "../../errors/error.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

/**
 * Phase 10 interval policy: validFrom inclusive, validTo exclusive; null validTo = open-ended.
 */
export const isIntervalValidOnDate = ({ validFrom, validTo }, asOfDate) => {
  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(validFrom);
  if (start > asOf) {
    return false;
  }
  if (validTo != null && toDateOnly(validTo) <= asOf) {
    return false;
  }
  return true;
};

const toExclusiveEnd = (validTo) =>
  validTo == null ? null : toDateOnly(validTo);

/**
 * Half-open [start, end) overlap on calendar dates.
 */
export const intervalsOverlap = (left, right) => {
  const aStart = toDateOnly(left.validFrom);
  const aEnd = toExclusiveEnd(left.validTo);
  const bStart = toDateOnly(right.validFrom);
  const bEnd = toExclusiveEnd(right.validTo);

  const aEndCmp = aEnd ?? "9999-12-31";
  const bEndCmp = bEnd ?? "9999-12-31";

  return aStart < bEndCmp && bStart < aEndCmp;
};

export const assertValidIntervalBounds = ({ validFrom, validTo }) => {
  if (validTo != null && toDateOnly(validTo) < toDateOnly(validFrom)) {
    throw createError(
      "تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "POSITION_JOB_REQUIREMENT_INVALID_RANGE",
    );
  }
};