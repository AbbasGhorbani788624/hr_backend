import { createError } from "../../errors/error.js";
import { isStoredProfileSnapshot } from "./evaluation.validation.js";

export const MUTABLE_ASSIGNMENT_STATUSES = new Set(["PENDING", "IN_PROGRESS"]);
export const TERMINAL_ASSIGNMENT_STATUSES = new Set(["SUBMITTED", "REVIEWED", "CANCELLED"]);

const STRUCTURAL_ASSIGNMENT_FIELDS = new Set([
  "evaluatorEmployeeId",
  "evaluateeEmployeeId",
  "evaluationDirection",
  "evaluatorPositionAssignmentId",
  "evaluateePositionAssignmentId",
]);

export const assertAssignmentExists = (assignment) => {
  if (!assignment) {
    throw createError("تخصیص ارزیابی پیدا نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
};

export const assertAssignmentCancelAllowed = (assignment) => {
  assertAssignmentExists(assignment);
  if (assignment.status === "CANCELLED") {
    throw createError(
      "این تخصیص قبلاً لغو شده است",
      409,
      "EVALUATION_ASSIGNMENT_ALREADY_CANCELLED",
    );
  }
  if (TERMINAL_ASSIGNMENT_STATUSES.has(assignment.status)) {
    throw createError(
      "تخصیص دارای پیشرفت ارزیابی قابل لغو نیست",
      409,
      "EVALUATION_ASSIGNMENT_CANCEL_FORBIDDEN",
    );
  }
};

export const assertAssignmentPatchAllowed = (assignment, patch) => {
  assertAssignmentExists(assignment);
  if (!MUTABLE_ASSIGNMENT_STATUSES.has(assignment.status)) {
    throw createError(
      "تخصیص در وضعیت فعلی قابل ویرایش نیست",
      409,
      "EVALUATION_ASSIGNMENT_IMMUTABLE",
    );
  }

  const hasSnapshot = isStoredProfileSnapshot(assignment.snapshot);
  const keys = Object.keys(patch);
  if (keys.length === 0) {
    throw createError("حداقل یک فیلد برای ویرایش لازم است", 400, "EMPTY_PATCH");
  }

  if (patch.status === "CANCELLED") {
    throw createError(
      "لغو تخصیص فقط از مسیر cancel انجام می‌شود",
      400,
      "USE_EVALUATION_ASSIGNMENT_CANCEL_ENDPOINT",
    );
  }

  for (const key of keys) {
    if (STRUCTURAL_ASSIGNMENT_FIELDS.has(key)) {
      throw createError(
        "فیلدهای ساختاری تخصیص پس از ایجاد قابل تغییر نیستند",
        409,
        "EVALUATION_ASSIGNMENT_FIELD_IMMUTABLE",
        { field: key },
      );
    }
    if (hasSnapshot && key !== "weight" && key !== "status") {
      throw createError(
        "پس از Snapshot فقط وزن یا وضعیت قابل ویرایش است",
        409,
        "EVALUATION_ASSIGNMENT_SNAPSHOT_LOCKED",
        { field: key },
      );
    }
  }

  if (patch.status && !MUTABLE_ASSIGNMENT_STATUSES.has(patch.status)) {
    throw createError("وضعیت هدف تخصیص مجاز نیست", 400, "INVALID_ASSIGNMENT_STATUS");
  }
};

export const assertAssignmentHasNoRecordedResults = async (tx, assignmentId) => {
  const [perf, comp] = await Promise.all([
    tx.performanceEvaluationItem.count({
      where: { evaluationAssignmentId: assignmentId },
    }),
    tx.competencyAssessmentItem.count({
      where: { evaluationAssignmentId: assignmentId },
    }),
  ]);

  if (perf > 0 || comp > 0) {
    throw createError(
      "تخصیص دارای نتایج ثبت‌شده است و محافظت می‌شود",
      409,
      "EVALUATION_ASSIGNMENT_HAS_RESULTS",
    );
  }
};