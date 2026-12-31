import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { isIntervalValidOnDate } from "../shared/date-interval.js";
import {
  closeOpenIntervalAtStructuralEffective,
  resolveStructuralEffectiveFrom,
  rolloverInterval,
} from "./structure-intervals.service.js";

export const responsibilityIntervalSnapshot = (row) => ({
  positionId: row.positionId,
  title: row.title,
  description: row.description ?? null,
  importance: row.importance,
  expectedResult: row.expectedResult ?? null,
  measurementMethod: row.measurementMethod ?? null,
  weight: row.weight ?? null,
  status: row.status,
});

export const RESPONSIBILITY_INTERVAL_KEYS = [
  "positionId",
  "title",
  "description",
  "importance",
  "expectedResult",
  "measurementMethod",
  "weight",
  "status",
];

export const authorityIntervalSnapshot = (row) => ({
  positionId: row.positionId,
  title: row.title,
  description: row.description ?? null,
  authorityType: row.authorityType,
  limitValue: row.limitValue ?? null,
  status: row.status,
});

export const AUTHORITY_INTERVAL_KEYS = [
  "positionId",
  "title",
  "description",
  "authorityType",
  "limitValue",
  "status",
];

export const conditionIntervalSnapshot = (row) => ({
  positionId: row.positionId,
  conditionType: row.conditionType,
  title: row.title,
  description: row.description ?? null,
  minimumValue: row.minimumValue ?? null,
  isMandatory: row.isMandatory === true,
  priority: row.priority ?? null,
});

export const CONDITION_INTERVAL_KEYS = [
  "positionId",
  "conditionType",
  "title",
  "description",
  "minimumValue",
  "isMandatory",
  "priority",
];

export const syncPositionResponsibilityInterval = async (
  tx,
  { companyId, responsibility, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "positionResponsibilityInterval",
    entityIdField: "responsibilityId",
    entityId: responsibility.id,
    companyId,
    effectiveFrom,
    snapshot: responsibilityIntervalSnapshot(responsibility),
    compareKeys: RESPONSIBILITY_INTERVAL_KEYS,
  });

export const syncPositionAuthorityInterval = async (
  tx,
  { companyId, authority, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "positionAuthorityInterval",
    entityIdField: "authorityId",
    entityId: authority.id,
    companyId,
    effectiveFrom,
    snapshot: authorityIntervalSnapshot(authority),
    compareKeys: AUTHORITY_INTERVAL_KEYS,
  });

export const syncPositionConditionInterval = async (
  tx,
  { companyId, condition, effectiveFrom },
) =>
  rolloverInterval(tx, {
    delegate: "positionConditionInterval",
    entityIdField: "conditionId",
    entityId: condition.id,
    companyId,
    effectiveFrom,
    snapshot: conditionIntervalSnapshot(condition),
    compareKeys: CONDITION_INTERVAL_KEYS,
  });

/** بستن بازهٔ باز بدون ایجاد ردیف جدید — هنگام حذف فیزیکی ردیف جاری */
export const closePositionFacetInterval = async (
  tx,
  {
    delegate,
    entityIdField,
    entityId,
    companyId,
    effectiveFrom,
  },
) => {
  return closeOpenIntervalAtStructuralEffective(
    tx,
    delegate,
    { companyId, entityIdField, entityId },
    effectiveFrom,
  );
};

const pickFacetRowsOnDate = (rows, asOfDate, facetIdField, { statusFilter = null } = {}) => {
  const asOf = toDateOnly(asOfDate);
  const byFacetId = new Map();
  for (const row of rows) {
    if (!isIntervalValidOnDate(row, asOf)) {
      continue;
    }
    const facetId = row[facetIdField];
    const existing = byFacetId.get(facetId);
    if (!existing || toDateOnly(row.validFrom) > toDateOnly(existing.validFrom)) {
      byFacetId.set(facetId, row);
    }
  }
  let picked = [...byFacetId.values()];
  if (statusFilter === "ACTIVE") {
    picked = picked.filter((row) => row.status === "ACTIVE");
  }
  return picked;
};

const groupFacetsByPosition = (rows, positionIdField) => {
  const map = new Map();
  for (const row of rows) {
    const positionId = row[positionIdField];
    const list = map.get(positionId) ?? [];
    list.push(row);
    map.set(positionId, list);
  }
  return map;
};

export const listPositionResponsibilitiesOnDate = async (
  prisma,
  { companyId, positionId, asOfDate, statusFilter = "ACTIVE" },
) => {
  const rows = await prisma.positionResponsibilityInterval.findMany({
    where: { companyId, positionId },
    orderBy: [{ responsibilityId: "asc" }, { validFrom: "desc" }],
  });
  return pickFacetRowsOnDate(rows, asOfDate, "responsibilityId", { statusFilter });
};

export const listPositionAuthoritiesOnDate = async (
  prisma,
  { companyId, positionId, asOfDate, statusFilter = "ACTIVE" },
) => {
  const rows = await prisma.positionAuthorityInterval.findMany({
    where: { companyId, positionId },
    orderBy: [{ authorityId: "asc" }, { validFrom: "desc" }],
  });
  return pickFacetRowsOnDate(rows, asOfDate, "authorityId", { statusFilter });
};

export const listPositionConditionsOnDate = async (
  prisma,
  { companyId, positionId, asOfDate },
) => {
  const rows = await prisma.positionConditionInterval.findMany({
    where: { companyId, positionId },
    orderBy: [{ conditionId: "asc" }, { validFrom: "desc" }],
  });
  return pickFacetRowsOnDate(rows, asOfDate, "conditionId", { statusFilter: null });
};

export const listCompanyPositionFacetsOnDate = async (
  prisma,
  { companyId, asOfDate, positionIds, statusFilter = "ACTIVE" },
) => {
  if (positionIds.length === 0) {
    return {
      responsibilitiesByPosition: new Map(),
      authoritiesByPosition: new Map(),
      conditionsByPosition: new Map(),
    };
  }

  const asOf = toDateOnly(asOfDate);
  const [respRows, authRows, condRows] = await Promise.all([
    prisma.positionResponsibilityInterval.findMany({
      where: { companyId, positionId: { in: positionIds } },
      orderBy: [{ positionId: "asc" }, { responsibilityId: "asc" }, { validFrom: "desc" }],
    }),
    prisma.positionAuthorityInterval.findMany({
      where: { companyId, positionId: { in: positionIds } },
      orderBy: [{ positionId: "asc" }, { authorityId: "asc" }, { validFrom: "desc" }],
    }),
    prisma.positionConditionInterval.findMany({
      where: { companyId, positionId: { in: positionIds } },
      orderBy: [{ positionId: "asc" }, { conditionId: "asc" }, { validFrom: "desc" }],
    }),
  ]);

  const pickForPositions = (rows, facetIdField, applyStatusFilter) => {
    const byPosition = groupFacetsByPosition(rows, "positionId");
    const result = new Map();
    for (const positionId of positionIds) {
      const subset = byPosition.get(positionId) ?? [];
      const picked = pickFacetRowsOnDate(subset, asOf, facetIdField, {
        statusFilter: applyStatusFilter ? statusFilter : null,
      });
      result.set(positionId, picked);
    }
    return result;
  };

  return {
    responsibilitiesByPosition: pickForPositions(respRows, "responsibilityId", true),
    authoritiesByPosition: pickForPositions(authRows, "authorityId", true),
    conditionsByPosition: pickForPositions(condRows, "conditionId", false),
  };
};

const mapResponsibilityIntervalToSnapshotShape = (row) => ({
  responsibilityId: row.responsibilityId,
  title: row.title,
  description: row.description,
  importance: row.importance,
  expectedResult: row.expectedResult,
  measurementMethod: row.measurementMethod,
  weight: row.weight == null ? null : Number(row.weight),
});

const mapAuthorityIntervalToSnapshotShape = (row) => ({
  authorityId: row.authorityId,
  title: row.title,
  description: row.description,
  authorityType: row.authorityType,
  limitValue: row.limitValue == null ? null : Number(row.limitValue),
});

const mapConditionIntervalToSnapshotShape = (row) => ({
  conditionId: row.conditionId,
  conditionType: row.conditionType,
  title: row.title,
  description: row.description,
  minimumValue: row.minimumValue,
  isMandatory: row.isMandatory,
  priority: row.priority,
});

export const mapFacetIntervalsForSnapshot = {
  responsibility: mapResponsibilityIntervalToSnapshotShape,
  authority: mapAuthorityIntervalToSnapshotShape,
  condition: mapConditionIntervalToSnapshotShape,
};

/**
 * برای پست‌هایی که قبل از intervalها ساخته شده‌اند: اگر برای یک facet هیچ بازه‌ای نیست،
 * یک بازهٔ اولیه از وضعیت جاری می‌سازد (بدون بازنویسی بازهٔ موجود).
 */
export const seedPositionFacetIntervals = async (tx, { companyId, positionId, effectiveFrom = null }) => {
  const eff = resolveStructuralEffectiveFrom(effectiveFrom);
  const [responsibilities, authorities, conditions] = await Promise.all([
    tx.positionResponsibility.findMany({ where: { positionId } }),
    tx.positionAuthority.findMany({ where: { positionId } }),
    tx.positionCondition.findMany({ where: { positionId } }),
  ]);

  for (const row of responsibilities) {
    const existing = await tx.positionResponsibilityInterval.findFirst({
      where: { companyId, responsibilityId: row.id },
      select: { id: true },
    });
    if (existing) {
      continue;
    }
    await syncPositionResponsibilityInterval(tx, {
      companyId,
      responsibility: row,
      effectiveFrom: eff,
    });
  }

  for (const row of authorities) {
    const existing = await tx.positionAuthorityInterval.findFirst({
      where: { companyId, authorityId: row.id },
      select: { id: true },
    });
    if (existing) {
      continue;
    }
    await syncPositionAuthorityInterval(tx, {
      companyId,
      authority: row,
      effectiveFrom: eff,
    });
  }

  for (const row of conditions) {
    const existing = await tx.positionConditionInterval.findFirst({
      where: { companyId, conditionId: row.id },
      select: { id: true },
    });
    if (existing) {
      continue;
    }
    await syncPositionConditionInterval(tx, {
      companyId,
      condition: row,
      effectiveFrom: eff,
    });
  }
};
