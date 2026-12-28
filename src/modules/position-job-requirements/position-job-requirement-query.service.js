import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { isIntervalValidOnDate } from "../shared/date-interval.js";

export const mapPositionJobRequirementRow = (row) => ({
  id: row.id,
  positionId: row.positionId,
  jobId: row.jobId,
  validFrom: toDateOnly(row.validFrom),
  validTo: row.validTo ? toDateOnly(row.validTo) : null,
  isPrimary: row.isPrimary === true,
});

/**
 * همهٔ بازه‌های ساختاری پست–شغل شرکت (بدون فیلتر تاریخ).
 */
export const listCompanyPositionJobRequirements = async (prismaOrTx, companyId) => {
  const rows = await prismaOrTx.positionJobRequirement.findMany({
    where: { companyId },
    orderBy: [{ positionId: "asc" }, { jobId: "asc" }, { validFrom: "asc" }],
  });
  return rows.map(mapPositionJobRequirementRow);
};

/**
 * بازه‌های ساختاری معتبر در تاریخ asOf (شامل پایان غیرشامل validTo).
 */
export const listStructuralPositionJobLinksOnDate = async (
  prismaOrTx,
  { companyId, asOfDate },
) => {
  const asOf = toDateOnly(asOfDate);
  const rows = await prismaOrTx.positionJobRequirement.findMany({
    where: { companyId },
  });
  const today = toDateOnly(new Date());
  return rows
    .filter((row) => isIntervalValidOnDate(row, asOf))
    .map((row) => {
      const mapped = mapPositionJobRequirementRow(row);
      const current =
        mapped.validFrom <= today &&
        (mapped.validTo == null || mapped.validTo > today);
      return {
        ...mapped,
        employeeCount: 0,
        timing: current ? "CURRENT" : "HISTORICAL",
        source: "STRUCTURAL",
      };
    });
};

const intervalIdentityKey = (link) =>
  `${link.positionId}\0${link.jobId}\0${link.validFrom}\0${link.validTo ?? ""}`;

/** ادغام لینک ساختاری (اولویت) و مشتق‌شده از انتساب برای نمایش/ Capture. */
export const mergeStructuralAndDerivedPositionJobLinks = (structural, derived) => {
  const byKey = new Map();
  for (const row of structural) {
    byKey.set(intervalIdentityKey(row), row);
  }
  for (const row of derived) {
    const key = intervalIdentityKey(row);
    if (!byKey.has(key)) {
      byKey.set(key, row);
    }
  }
  return [...byKey.values()];
};