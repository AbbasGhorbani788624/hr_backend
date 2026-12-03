import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";

export const todayUtc = () => {
  const now = new Date();
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
};

export const validatePositionAssignmentDateRange = (startDate, endDate) => {
  if (endDate && endDate < startDate) {
    throw createError(
      "تاریخ پایان تصدی نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "INVALID_POSITION_ASSIGNMENT_DATES",
    );
  }
};

export const assertMutablePositionAssignment = (current) => {
  if (current.deletedAt) {
    throw createError(
      "انتساب حذف‌شده قابل ویرایش یا فعال‌سازی مجدد نیست",
      409,
      "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
    );
  }
  if (current.status === "CANCELLED") {
    throw createError(
      "انتساب لغوشده قابل ویرایش یا فعال‌سازی مجدد نیست",
      409,
      "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
    );
  }
  if (current.status === "ENDED") {
    throw createError(
      "انتساب خاتمه‌یافته فقط‌خواندنی است و دوباره قابل ویرایش یا فعال‌سازی نیست",
      409,
      "ENDED_POSITION_ASSIGNMENT_IMMUTABLE",
    );
  }
};

export const normalizePositionAssignmentState = (input, current) => {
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
    status === "ENDED" &&
    current.status !== "ENDED" &&
    !hasOwn(input, "endDate") &&
    !endDate
  ) {
    endDate = todayUtc();
  }

  if (
    status === "ACTIVE" &&
    current.status === "ENDED" &&
    !hasOwn(input, "endDate")
  ) {
    endDate = null;
  }

  if (status === "ENDED" && !endDate) {
    throw createError(
      "برای انتساب خاتمه‌یافته، تاریخ پایان الزامی است",
      400,
      "POSITION_ASSIGNMENT_END_DATE_REQUIRED",
    );
  }

  if (status !== "ACTIVE") {
    if (input.isPrimary === true) {
      throw createError(
        "فقط انتساب فعال می‌تواند پست اصلی باشد",
        409,
        "INACTIVE_POSITION_CANNOT_BE_PRIMARY",
      );
    }
    isPrimary = false;
  }

  validatePositionAssignmentDateRange(startDate, endDate);

  return { startDate, endDate, status, isPrimary };
};