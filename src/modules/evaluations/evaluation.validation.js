import { createError } from "../../errors/error.js";

export const FORCE_ALLOWED_ASSIGNMENT_STATUSES = new Set(["PENDING", "IN_PROGRESS"]);
export const FORCE_ALLOWED_CYCLE_STATUSES = new Set(["DRAFT", "SCHEDULED", "ACTIVE"]);

export const POSITION_JOB_SNAPSHOT_STATUSES = new Set([
  "VALID",
  "INVALID",
  "NOT_APPLICABLE",
]);

export const toDateOnly = (value) => {
  if (value == null) {
    return new Date().toISOString().slice(0, 10);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
};

export const isStoredProfileSnapshot = (snapshot) => {
  if (snapshot == null || typeof snapshot !== "object") {
    return false;
  }
  if (snapshot.schemaVersion === 1) {
    return true;
  }
  if (snapshot.profileResolution != null) {
    return true;
  }
  if (snapshot.capturedAt != null) {
    return true;
  }
  return false;
};

export const parseSnapshotAsOfDate = (value, fieldName = "asOfDate") => {
  if (value == null || value === "") {
    return null;
  }
  const normalized = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    throw createError(`${fieldName} نامعتبر است`, 400, "INVALID_AS_OF_DATE");
  }
  return normalized;
};

export const validateSnapshotAsOfDate = (cycle, asOfDate) => {
  const asOf = parseSnapshotAsOfDate(asOfDate, "تاریخ مبنای Resolve");
  const start = toDateOnly(cycle.startDate);
  const end = toDateOnly(cycle.endDate);
  const today = new Date().toISOString().slice(0, 10);

  if (asOf < start || asOf > end) {
    throw createError(
      "تاریخ مبنای Resolve باید در بازه دوره ارزیابی باشد",
      400,
      "AS_OF_DATE_OUT_OF_CYCLE",
    );
  }
  if (asOf > today) {
    throw createError(
      "تاریخ مبنای Resolve نمی‌تواند بعد از امروز باشد",
      400,
      "AS_OF_DATE_FUTURE",
    );
  }
  return asOf;
};

export const assertForceSnapshotAllowed = (assignment, cycle) => {
  if (!FORCE_ALLOWED_ASSIGNMENT_STATUSES.has(assignment.status)) {
    throw createError(
      "بازنویسی Snapshot در وضعیت فعلی تخصیص مجاز نیست",
      409,
      "SNAPSHOT_FORCE_LIFECYCLE_BLOCKED",
    );
  }
  if (!FORCE_ALLOWED_CYCLE_STATUSES.has(cycle.status)) {
    throw createError(
      "بازنویسی Snapshot در وضعیت فعلی چرخه مجاز نیست",
      409,
      "SNAPSHOT_FORCE_CYCLE_BLOCKED",
    );
  }
};

export const assertPositionJobRequirementForSnapshot = (
  status,
  { allowNotApplicableSnapshot = false },
) => {
  if (!status || !POSITION_JOB_SNAPSHOT_STATUSES.has(status)) {
    throw createError(
      "وضعیت ارتباط پست و شغل برای Snapshot مشخص نیست",
      409,
      "PROFILE_SNAPSHOT_POLICY_UNRESOLVED",
    );
  }
  if (status === "INVALID") {
    throw createError(
      "ثبت Snapshot به‌دلیل نبود ارتباط معتبر پست و شغل مجاز نیست",
      409,
      "PROFILE_SNAPSHOT_FORBIDDEN",
    );
  }
  if (status === "NOT_APPLICABLE") {
    if (!allowNotApplicableSnapshot) {
      throw createError(
        "ثبت Snapshot بدون پست یا شغل اصلی نیازمند تأیید صریح allowNotApplicableSnapshot است",
        409,
        "PROFILE_SNAPSHOT_NOT_APPLICABLE",
      );
    }
  }
};