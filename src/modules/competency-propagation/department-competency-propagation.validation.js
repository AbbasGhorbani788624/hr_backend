import { createError } from "../../errors/error.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

export const parseOptionalDate = (value, fieldName) => {
  if (value == null || value === "") {
    return null;
  }
  const asOf = toDateOnly(value);
  if (Number.isNaN(asOf.getTime())) {
    throw createError(`${fieldName} نامعتبر است`, 400, "INVALID_DATE");
  }
  return asOf;
};

export const assertPropagationDateRange = (effectiveFrom, effectiveTo) => {
  if (effectiveFrom && effectiveTo && effectiveTo < effectiveFrom) {
    throw createError(
      "تاریخ پایان اعتبار باید بعد از تاریخ شروع باشد",
      400,
      "INVALID_PROPAGATION_DATE_RANGE",
    );
  }
};

export const assertNoOverlappingActivePropagation = async (
  tx,
  {
    companyId,
    departmentId,
    sourceProfileId,
    scopeMode,
    excludeId = null,
    effectiveFrom,
    effectiveTo,
  },
) => {
  const rows = await tx.departmentCompetencyPropagation.findMany({
    where: {
      companyId,
      departmentId,
      sourceProfileId,
      scopeMode,
      status: "ACTIVE",
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: {
      id: true,
      effectiveFrom: true,
      effectiveTo: true,
    },
  });

  for (const row of rows) {
    const startA = effectiveFrom ?? null;
    const endA = effectiveTo ?? null;
    const startB = row.effectiveFrom ?? null;
    const endB = row.effectiveTo ?? null;

    const overlap =
      (startA == null || endB == null || toDateOnly(startA) <= toDateOnly(endB)) &&
      (endA == null || startB == null || toDateOnly(endA) >= toDateOnly(startB));

    if (overlap) {
      throw createError(
        "تخصیص فعال هم‌پوشان برای همین پروفایل و دامنه وجود دارد",
        409,
        "PROPAGATION_OVERLAP",
      );
    }
  }
};