import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  assertValidIntervalBounds,
  isIntervalValidOnDate,
} from "../shared/date-interval.js";

export const resolveStructuralEffectiveFrom = (value, { minDate = null } = {}) => {
  const effective =
    value == null || value === ""
      ? toDateOnly(new Date())
      : toDateOnly(parseDate(value));
  if (minDate != null && effective < toDateOnly(minDate)) {
    throw createError(
      "تاریخ اثر ساختاری نمی‌تواند قبل از شروع بازهٔ فعلی باشد",
      400,
      "STRUCTURAL_EFFECTIVE_BEFORE_CURRENT",
    );
  }
  return effective;
};

const snapshotsEqual = (left, right, keys) =>
  keys.every((key) => {
    const a = left[key] ?? null;
    const b = right[key] ?? null;
    return a === b;
  });

const findOpenInterval = async (tx, delegate, { companyId, entityIdField, entityId }) =>
  tx[delegate].findFirst({
    where: {
      companyId,
      [entityIdField]: entityId,
      validTo: null,
    },
    orderBy: { validFrom: "desc" },
  });

export const closeOpenInterval = async (
  tx,
  delegate,
  { companyId, entityIdField, entityId },
  validTo,
) => {
  const open = await findOpenInterval(tx, delegate, {
    companyId,
    entityIdField,
    entityId,
  });
  if (!open) {
    return null;
  }
  assertValidIntervalBounds({
    validFrom: open.validFrom,
    validTo,
  });
  const validToDate = parseDate(validTo);
  if (toDateOnly(validToDate) <= toDateOnly(open.validFrom)) {
    throw createError(
      "تاریخ اثر باید بعد از تاریخ شروع بازهٔ فعلی باشد",
      400,
      "STRUCTURAL_EFFECTIVE_INVALID",
    );
  }
  return tx[delegate].update({
    where: { id: open.id },
    data: { validTo: validToDate },
  });
};

export const rolloverInterval = async (
  tx,
  {
    delegate,
    entityIdField,
    entityId,
    companyId,
    effectiveFrom,
    snapshot,
    compareKeys,
  },
) => {
  const eff = resolveStructuralEffectiveFrom(effectiveFrom);
  const open = await findOpenInterval(tx, delegate, {
    companyId,
    entityIdField,
    entityId,
  });

  if (!open) {
    assertValidIntervalBounds({ validFrom: eff, validTo: null });
    return tx[delegate].create({
      data: {
        companyId,
        [entityIdField]: entityId,
        ...snapshot,
        validFrom: parseDate(eff),
        validTo: null,
      },
    });
  }

  if (snapshotsEqual(open, snapshot, compareKeys)) {
    return open;
  }

  const openFrom = toDateOnly(open.validFrom);
  const effDate = toDateOnly(eff);

  if (openFrom === effDate) {
    return tx[delegate].update({
      where: { id: open.id },
      data: {
        ...snapshot,
        recordedAt: new Date(),
      },
    });
  }

  await closeOpenInterval(
    tx,
    delegate,
    { companyId, entityIdField, entityId },
    eff,
  );

  return tx[delegate].create({
    data: {
      companyId,
      [entityIdField]: entityId,
      ...snapshot,
      validFrom: parseDate(eff),
      validTo: null,
    },
  });
};

/**
 * بستن بازهٔ باز در تاریخ اثر ساختاری.
 * اگر شروع بازه همان روز اثر باشد، validTo = همان روز (پایان غیرشامل → دیگر در آن روز معتبر نیست)
 * و از close با validTo برابر شروع جلوگیری می‌شود.
 */
export const closeOpenIntervalAtStructuralEffective = async (
  tx,
  delegate,
  { companyId, entityIdField, entityId },
  effectiveFrom,
) => {
  const eff = resolveStructuralEffectiveFrom(effectiveFrom);
  const open = await findOpenInterval(tx, delegate, {
    companyId,
    entityIdField,
    entityId,
  });
  if (!open) {
    return null;
  }

  const openFrom = toDateOnly(open.validFrom);
  const effDate = toDateOnly(eff);

  if (openFrom === effDate) {
    assertValidIntervalBounds({
      validFrom: open.validFrom,
      validTo: eff,
    });
    return tx[delegate].update({
      where: { id: open.id },
      data: {
        validTo: parseDate(eff),
        recordedAt: new Date(),
      },
    });
  }

  return closeOpenInterval(tx, delegate, { companyId, entityIdField, entityId }, eff);
};

export const findIntervalOnDate = async (
  prisma,
  delegate,
  { companyId, entityIdField, entityId, asOfDate },
) => {
  const asOf = toDateOnly(asOfDate);
  const rows = await prisma[delegate].findMany({
    where: {
      companyId,
      [entityIdField]: entityId,
      validFrom: { lte: parseDate(asOf) },
      OR: [{ validTo: null }, { validTo: { gt: parseDate(asOf) } }],
    },
    orderBy: [{ validFrom: "desc" }, { recordedAt: "desc" }],
    take: 1,
  });
  return rows[0] ?? null;
};

/** @param {string} entityIdField — primary id for this interval row (e.g. positionId, not departmentId). */
const pickRowsValidOnDate = (rows, asOfDate, entityIdField) => {
  const asOf = toDateOnly(asOfDate);
  const byEntity = new Map();
  for (const row of rows) {
    if (!isIntervalValidOnDate(row, asOf)) {
      continue;
    }
    const entityKey = row[entityIdField];
    if (entityKey == null || entityKey === "") {
      continue;
    }
    const existing = byEntity.get(entityKey);
    if (!existing || toDateOnly(row.validFrom) > toDateOnly(existing.validFrom)) {
      byEntity.set(entityKey, row);
    }
  }
  return [...byEntity.values()];
};

export const listDepartmentIntervalsOnDate = async (
  prisma,
  { companyId, asOfDate, statusFilter = null },
) => {
  const rows = await prisma.departmentStructureInterval.findMany({
    where: { companyId },
    orderBy: [{ departmentId: "asc" }, { validFrom: "desc" }],
  });
  let picked = pickRowsValidOnDate(rows, asOfDate, "departmentId");
  if (statusFilter) {
    picked = picked.filter((row) => row.status === statusFilter);
  }
  return picked;
};

export const listPositionIntervalsOnDate = async (
  prisma,
  { companyId, asOfDate, statusFilter = null },
) => {
  const rows = await prisma.positionStructureInterval.findMany({
    where: { companyId },
    orderBy: [{ positionId: "asc" }, { validFrom: "desc" }],
  });
  let picked = pickRowsValidOnDate(rows, asOfDate, "positionId");
  if (statusFilter) {
    picked = picked.filter((row) => row.status === statusFilter);
  }
  return picked;
};

export const listJobIntervalsOnDate = async (
  prisma,
  { companyId, asOfDate, statusFilter = null },
) => {
  const rows = await prisma.jobStructureInterval.findMany({
    where: { companyId },
    orderBy: [{ jobId: "asc" }, { validFrom: "desc" }],
  });
  let picked = pickRowsValidOnDate(rows, asOfDate, "jobId");
  if (statusFilter) {
    picked = picked.filter((row) => row.status === statusFilter);
  }
  return picked;
};

export const listOrgLevelIntervalsOnDate = async (
  prisma,
  { companyId, asOfDate },
) => {
  const rows = await prisma.departmentOrganizationalLevelInterval.findMany({
    where: { companyId },
    orderBy: [{ levelId: "asc" }, { validFrom: "desc" }],
  });
  return pickRowsValidOnDate(rows, asOfDate, "levelId");
};

export const departmentIntervalSnapshot = (department) => ({
  name: department.name,
  parentId: department.parentId ?? null,
  organizationalLevelId: department.organizationalLevelId ?? null,
  managerPositionId: department.managerPositionId ?? null,
  unitRole: department.unitRole ?? null,
  isSalesUnit: department.isSalesUnit === true,
  status: department.status,
});

export const DEPARTMENT_INTERVAL_KEYS = [
  "name",
  "parentId",
  "organizationalLevelId",
  "managerPositionId",
  "unitRole",
  "isSalesUnit",
  "status",
];

export const syncDepartmentStructureInterval = async (
  tx,
  { companyId, department, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "departmentStructureInterval",
    entityIdField: "departmentId",
    entityId: department.id,
    companyId,
    effectiveFrom,
    snapshot: departmentIntervalSnapshot(department),
    compareKeys: DEPARTMENT_INTERVAL_KEYS,
  });

export const positionIntervalSnapshot = (position) => ({
  departmentId: position.departmentId ?? null,
  title: position.title,
  positionCode: position.positionCode,
  purpose: position.purpose ?? null,
  description: position.description ?? null,
  positionType: position.positionType ?? null,
  managementLevel: position.managementLevel ?? null,
  capacity: position.capacity,
  isManagerial: position.isManagerial === true,
  status: position.status,
});

export const POSITION_INTERVAL_KEYS = [
  "departmentId",
  "title",
  "positionCode",
  "purpose",
  "description",
  "positionType",
  "managementLevel",
  "capacity",
  "isManagerial",
  "status",
];

export const syncPositionStructureInterval = async (
  tx,
  { companyId, position, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "positionStructureInterval",
    entityIdField: "positionId",
    entityId: position.id,
    companyId,
    effectiveFrom,
    snapshot: positionIntervalSnapshot(position),
    compareKeys: POSITION_INTERVAL_KEYS,
  });

export const jobIntervalSnapshot = (job) => ({
  title: job.title,
  code: job.code ?? null,
  jobFamilyId: job.jobFamilyId ?? null,
  jobLevelId: job.jobLevelId ?? null,
  parentJobId: job.parentJobId ?? null,
  status: job.status,
});

export const JOB_INTERVAL_KEYS = [
  "title",
  "code",
  "jobFamilyId",
  "jobLevelId",
  "parentJobId",
  "status",
];

export const syncJobStructureInterval = async (
  tx,
  { companyId, job, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "jobStructureInterval",
    entityIdField: "jobId",
    entityId: job.id,
    companyId,
    effectiveFrom,
    snapshot: jobIntervalSnapshot(job),
    compareKeys: JOB_INTERVAL_KEYS,
  });

export const jobFamilyIntervalSnapshot = (row) => ({
  name: row.name,
  code: row.code ?? null,
  parentId: row.parentId ?? null,
  status: row.status,
});

export const JOB_FAMILY_INTERVAL_KEYS = ["name", "code", "parentId", "status"];

export const syncJobFamilyStructureInterval = async (
  tx,
  { companyId, jobFamily, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "jobFamilyStructureInterval",
    entityIdField: "jobFamilyId",
    entityId: jobFamily.id,
    companyId,
    effectiveFrom,
    snapshot: jobFamilyIntervalSnapshot(jobFamily),
    compareKeys: JOB_FAMILY_INTERVAL_KEYS,
  });

export const jobLevelIntervalSnapshot = (row) => ({
  name: row.name,
  code: row.code ?? null,
  rank: row.rank,
});

export const JOB_LEVEL_INTERVAL_KEYS = ["name", "code", "rank"];

export const syncJobLevelStructureInterval = async (
  tx,
  { companyId, jobLevel, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "jobLevelStructureInterval",
    entityIdField: "jobLevelId",
    entityId: jobLevel.id,
    companyId,
    effectiveFrom,
    snapshot: jobLevelIntervalSnapshot(jobLevel),
    compareKeys: JOB_LEVEL_INTERVAL_KEYS,
  });

export const orgLevelIntervalSnapshot = (row) => ({
  name: row.name,
  code: row.code,
  rank: row.rank,
  isActive: row.isActive === true,
});

export const ORG_LEVEL_INTERVAL_KEYS = ["name", "code", "rank", "isActive"];

export const syncOrgLevelStructureInterval = async (
  tx,
  { companyId, level, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "departmentOrganizationalLevelInterval",
    entityIdField: "levelId",
    entityId: level.id,
    companyId,
    effectiveFrom,
    snapshot: orgLevelIntervalSnapshot(level),
    compareKeys: ORG_LEVEL_INTERVAL_KEYS,
  });

export {
  seedPositionFacetIntervals,
  listPositionResponsibilitiesOnDate,
  listPositionAuthoritiesOnDate,
  listPositionConditionsOnDate,
} from "./position-facet-intervals.service.js";