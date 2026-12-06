import { createError } from "../../errors/error.js";

const ownerFieldByScope = {
  COMPANY: {
    required: [],
    forbidden: ["departmentId", "positionId", "jobId", "employeeId"],
  },
  DEPARTMENT: {
    required: ["departmentId"],
    forbidden: ["positionId", "jobId", "employeeId"],
  },
  POSITION: {
    required: ["positionId"],
    forbidden: ["departmentId", "jobId", "employeeId"],
  },
  JOB: {
    required: ["jobId"],
    forbidden: ["departmentId", "positionId", "employeeId"],
  },
  EMPLOYEE: {
    required: ["employeeId"],
    forbidden: ["departmentId", "positionId", "jobId"],
  },
};

const ownerIdFields = [
  "departmentId",
  "positionId",
  "jobId",
  "employeeId",
];

export const assertEntityProfileOwnerShape = (scope, owner) => {
  const rules = ownerFieldByScope[scope];

  if (!rules) {
    throw createError("سطح پروفایل نامعتبر است", 400, "INVALID_ENTITY_PROFILE_SCOPE");
  }

  for (const field of rules.required) {
    if (!owner[field]) {
      throw createError(
        "شناسه مالک برای این سطح پروفایل الزامی است",
        400,
        "ENTITY_PROFILE_OWNER_REQUIRED",
      );
    }
  }

  for (const field of rules.forbidden) {
    if (owner[field] != null) {
      throw createError(
        "شناسه مالک با سطح پروفایل هم‌خوان نیست",
        400,
        "ENTITY_PROFILE_OWNER_MISMATCH",
      );
    }
  }
};

const nullishEqual = (left, right) =>
  (left == null && right == null) || left === right;

export const assertAiRunEntityProfileLink = (
  companyId,
  scope,
  owner,
  profile,
) => {
  if (!profile) {
    throw createError("پروفایل مرتبط پیدا نشد", 404, "ENTITY_PROFILE_NOT_FOUND");
  }

  if (profile.companyId !== companyId) {
    throw createError(
      "پروفایل متعلق به شرکت دیگری است",
      400,
      "ENTITY_PROFILE_COMPANY_MISMATCH",
    );
  }

  if (profile.scope !== scope) {
    throw createError(
      "سطح پروفایل با اجرای AI هم‌خوان نیست",
      400,
      "ENTITY_PROFILE_SCOPE_MISMATCH",
    );
  }

  for (const field of ownerIdFields) {
    if (!nullishEqual(owner[field] ?? null, profile[field] ?? null)) {
      throw createError(
        "شناسه مالک پروفایل با اجرای AI یکسان نیست",
        400,
        "ENTITY_PROFILE_OWNER_MISMATCH",
      );
    }
  }

  if (profile.contentSource !== "AI") {
    throw createError(
      "اجرای AI باید به نسخه مستقل هوش مصنوعی متصل شود",
      400,
      "AI_RUN_PROFILE_SOURCE_MISMATCH",
    );
  }
};

export const assertAiRunIdempotentPayload = (existing, inputHash) => {
  if (existing.inputHash === inputHash) {
    return;
  }

  throw createError(
    "کلید یکتای تکراری با محتوای متفاوت ارسال شده است",
    409,
    "AI_RUN_IDEMPOTENCY_CONFLICT",
  );
};