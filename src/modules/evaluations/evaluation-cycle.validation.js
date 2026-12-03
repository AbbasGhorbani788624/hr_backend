import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { hasOwn } from "../../utils/object.js";

export const TERMINAL_CYCLE_STATUSES = new Set(["COMPLETED", "CANCELLED"]);
export const CANCELLABLE_CYCLE_STATUSES = new Set(["DRAFT", "SCHEDULED", "ACTIVE"]);

const ALLOWED_STATUS_TRANSITIONS = {
  DRAFT: new Set(["DRAFT", "SCHEDULED", "ACTIVE"]),
  SCHEDULED: new Set(["SCHEDULED", "ACTIVE"]),
  ACTIVE: new Set(["ACTIVE", "COMPLETED"]),
  COMPLETED: new Set(["COMPLETED"]),
  CANCELLED: new Set(["CANCELLED"]),
};

const STRUCTURAL_PATCH_FIELDS = new Set([
  "startDate",
  "endDate",
  "evaluationCategory",
  "periodType",
  "evaluationStart",
  "evaluationEnd",
]);

const LIMITED_ACTIVE_PATCH_FIELDS = new Set([
  "name",
  "description",
  "allowTopDown",
  "allowBottomUp",
  "allowPeer",
  "allowSelf",
  "peerSelectionMode",
  "peerMaxCount",
  "peerSameDepartmentOnly",
  "peerSameLevelOnly",
  "isAnonymous",
  "status",
]);

export const parseCycleDateOnly = (value, fieldName) => {
  if (value == null) {
    return null;
  }
  const normalized = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw createError(`${fieldName} نامعتبر است`, 400, "INVALID_DATE");
  }
  return parseDate(normalized);
};

export const assertCycleExists = (cycle) => {
  if (!cycle) {
    throw createError("چرخه ارزیابی پیدا نشد", 404, "EVALUATION_CYCLE_NOT_FOUND");
  }
};

export const assertCyclePatchAllowed = (cycle) => {
  assertCycleExists(cycle);
  if (TERMINAL_CYCLE_STATUSES.has(cycle.status)) {
    throw createError(
      "چرخه در وضعیت پایانی قابل ویرایش نیست",
      409,
      "EVALUATION_CYCLE_IMMUTABLE",
    );
  }
};

export const assertCycleCancelAllowed = (cycle) => {
  assertCycleExists(cycle);
  if (!CANCELLABLE_CYCLE_STATUSES.has(cycle.status)) {
    throw createError(
      "لغو چرخه در وضعیت فعلی مجاز نیست",
      409,
      "EVALUATION_CYCLE_CANCEL_FORBIDDEN",
    );
  }
};

export const assertCycleOpenForAssignments = (cycle) => {
  assertCycleExists(cycle);
  if (cycle.status === "CANCELLED" || cycle.status === "COMPLETED") {
    throw createError(
      "ثبت تخصیص برای چرخه پایان‌یافته یا لغوشده مجاز نیست",
      409,
      "EVALUATION_CYCLE_ASSIGNMENT_CLOSED",
    );
  }
};

export const assertStatusTransition = (currentStatus, nextStatus) => {
  const allowed = ALLOWED_STATUS_TRANSITIONS[currentStatus];
  if (!allowed || !allowed.has(nextStatus)) {
    throw createError(
      "انتقال وضعیت چرخه مجاز نیست",
      409,
      "EVALUATION_CYCLE_STATUS_TRANSITION_FORBIDDEN",
    );
  }
};

export const assertPatchFieldsForCycleStatus = (cycleStatus, patch, { hasSnapshotAssignment }) => {
  const keys = Object.keys(patch);
  if (keys.length === 0) {
    throw createError("حداقل یک فیلد برای ویرایش لازم است", 400, "EMPTY_PATCH");
  }

  if (patch.status === "CANCELLED") {
    throw createError(
      "لغو چرخه فقط از مسیر cancel انجام می‌شود",
      400,
      "USE_EVALUATION_CYCLE_CANCEL_ENDPOINT",
    );
  }

  for (const key of keys) {
    if (cycleStatus === "ACTIVE") {
      if (!LIMITED_ACTIVE_PATCH_FIELDS.has(key)) {
        throw createError(
          "در چرخه فعال فقط فیلدهای محدود قابل ویرایش هستند",
          409,
          "EVALUATION_CYCLE_PATCH_FIELD_FORBIDDEN",
          { field: key },
        );
      }
    }

    if (
      hasSnapshotAssignment &&
      STRUCTURAL_PATCH_FIELDS.has(key)
    ) {
      throw createError(
        "پس از ثبت Snapshot تخصیص، فیلدهای ساختاری چرخه قابل تغییر نیستند",
        409,
        "EVALUATION_CYCLE_PATCH_SNAPSHOT_LOCKED",
        { field: key },
      );
    }
  }
};

export const validateCyclePeriod = ({ startDate, endDate, evaluationStart, evaluationEnd }) => {
  if (endDate < startDate) {
    throw createError("تاریخ پایان دوره باید بعد از تاریخ شروع باشد", 400, "INVALID_CYCLE_PERIOD");
  }
  if (evaluationEnd < evaluationStart) {
    throw createError(
      "پایان بازه ارزیابی باید بعد از شروع آن باشد",
      400,
      "INVALID_EVALUATION_WINDOW",
    );
  }
};

export const buildPatchedCycleDates = (current, patch) => {
  const startDate = hasOwn(patch, "startDate")
    ? parseCycleDateOnly(patch.startDate, "تاریخ شروع دوره")
    : current.startDate;
  const endDate = hasOwn(patch, "endDate")
    ? parseCycleDateOnly(patch.endDate, "تاریخ پایان دوره")
    : current.endDate;
  const evaluationStart = hasOwn(patch, "evaluationStart")
    ? new Date(patch.evaluationStart)
    : current.evaluationStart;
  const evaluationEnd = hasOwn(patch, "evaluationEnd")
    ? new Date(patch.evaluationEnd)
    : current.evaluationEnd;

  validateCyclePeriod({ startDate, endDate, evaluationStart, evaluationEnd });

  return { startDate, endDate, evaluationStart, evaluationEnd };
};