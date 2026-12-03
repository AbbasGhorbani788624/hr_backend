import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";

export const todayUtc = () => {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
};

export const validateJobAssignmentDateRange = (startDate, endDate) => {
  if (endDate && endDate < startDate) {
    throw createError(
      "تاریخ پایان سابقه شغلی نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_JOB_ASSIGNMENT_DATES",
    );
  }
};

export const assertMutableJobAssignmentForPatch = (current) => {
  if (current.status === "INACTIVE") {
    throw createError(
      "سابقه شغلی غیرفعال فقط‌خواندنی است",
      409,
      "INACTIVE_JOB_ASSIGNMENT_IMMUTABLE",
    );
  }
};

export const normalizeJobAssignmentState = (input, current) => {
  const startDate = hasOwn(input, "startDate")
    ? parseDate(input.startDate)
    : current.startDate;
  let endDate = hasOwn(input, "endDate")
    ? input.endDate === null
      ? null
      : parseDate(input.endDate)
    : (current.endDate ?? null);
  const status = input.status ?? current.status;
  let isPrimary = input.isPrimary ?? current.isPrimary;

  if (
    status === "INACTIVE" &&
    current.status !== "INACTIVE" &&
    !hasOwn(input, "endDate") &&
    !endDate
  ) {
    endDate = todayUtc();
  }

  if (
    status === "ACTIVE" &&
    current.status !== "ACTIVE" &&
    !hasOwn(input, "endDate")
  ) {
    endDate = null;
  }

  if (status === "INACTIVE" && !endDate) {
    throw createError(
      "برای سابقه غیرفعال، تاریخ پایان الزامی است",
      400,
      "JOB_ASSIGNMENT_END_DATE_REQUIRED",
    );
  }

  if (status === "INACTIVE") {
    if (input.isPrimary === true) {
      throw createError(
        "سابقه غیرفعال نمی‌تواند شغل اصلی باشد",
        400,
        "INACTIVE_JOB_CANNOT_BE_PRIMARY",
      );
    }
    isPrimary = false;
  }

  validateJobAssignmentDateRange(startDate, endDate);

  return { startDate, endDate, status, isPrimary };
};