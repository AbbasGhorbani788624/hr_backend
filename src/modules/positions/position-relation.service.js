import { createError } from "../../errors/error.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  addCalendarDays,
  isRelationActiveOnDate,
  mapRelationRow,
  parseRelationDate,
  relationIntervalsOverlap,
  validateRelationDateRange,
} from "./position-relation-interval.js";

const defaultStartDate = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
};

const relationSelect = {
  id: true,
  companyId: true,
  parentPositionId: true,
  childPositionId: true,
  relationType: true,
  isPrimary: true,
  status: true,
  startDate: true,
  endDate: true,
  parentPosition: { select: { id: true, title: true } },
  childPosition: { select: { id: true, title: true } },
};

const assertSameCompanyPosition = async (tx, companyId, positionId, label) => {
  const row = await tx.position.findFirst({
    where: { id: positionId, companyId, status: "ACTIVE" },
    select: { id: true, title: true },
  });
  if (!row) {
    throw createError(
      `${label} پیدا نشد یا غیرفعال است`,
      400,
      "POSITION_NOT_FOUND",
    );
  }
  return row;
};

const loadPrimaryManagerialForChild = async (tx, companyId, childPositionId) =>
  tx.positionRelation.findMany({
    where: {
      companyId,
      childPositionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
    },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    select: relationSelect,
  });

const assertNoPrimaryOverlap = (existingRows, candidate, excludeId = null) => {
  for (const row of existingRows) {
    if (excludeId && row.id === excludeId) {
      continue;
    }
    if (relationIntervalsOverlap(row, candidate)) {
      throw createError(
        "بازهٔ زمانی این رابطه با رابطهٔ مدیریتی دیگر هم‌پوشانی دارد",
        409,
        "POSITION_RELATION_PRIMARY_OVERLAP",
      );
    }
  }
};

const collectDescendantPositionIds = async (
  tx,
  companyId,
  rootPositionId,
  asOfDate = new Date(),
) => {
  const descendants = new Set();
  let frontier = [rootPositionId];

  while (frontier.length > 0) {
    const relations = await tx.positionRelation.findMany({
      where: {
        companyId,
        relationType: "MANAGERIAL",
        isPrimary: true,
        parentPositionId: { in: frontier },
      },
      select: {
        childPositionId: true,
        startDate: true,
        endDate: true,
        status: true,
      },
    });

    const next = [];
    for (const rel of relations) {
      if (!isRelationActiveOnDate(rel, asOfDate)) {
        continue;
      }
      if (!descendants.has(rel.childPositionId)) {
        descendants.add(rel.childPositionId);
        next.push(rel.childPositionId);
      }
    }
    frontier = next;
  }

  return descendants;
};

const assertNoCycle = async (tx, companyId, childPositionId, parentPositionId, effectiveFrom) => {
  const descendants = await collectDescendantPositionIds(
    tx,
    companyId,
    childPositionId,
    effectiveFrom,
  );
  if (descendants.has(parentPositionId)) {
    throw createError(
      "پست بالادست نمی‌تواند زیرمجموعهٔ این پست باشد",
      409,
      "POSITION_RELATION_CYCLE",
    );
  }
};

const closeRelationsEndingBefore = async (tx, rows, newStartIso) => {
  const prevEndIso = addCalendarDays(newStartIso, -1);

  for (const rel of rows) {
    if (!isRelationActiveOnDate(rel, newStartIso)) {
      continue;
    }
    const relStart = toDateOnly(rel.startDate);
    if (relStart > prevEndIso) {
      throw createError(
        "تاریخ مؤثر تغییر بالادست باید بعد از تاریخ شروع رابطهٔ فعلی باشد",
        400,
        "POSITION_RELATION_EFFECTIVE_BEFORE_START",
      );
    }
    validateRelationDateRange(rel.startDate, prevEndIso);
    await tx.positionRelation.update({
      where: { id: rel.id },
      data: {
        endDate: parseRelationDate(prevEndIso),
        status: "INACTIVE",
      },
    });
  }
};

/**
 * Set or clear primary managerial parent effective from a calendar date.
 * Previous open relations for the child are closed the day before effectiveFrom.
 */
export const setPrimaryManagerialParent = async (
  tx,
  { companyId, childPositionId, parentPositionId, effectiveFrom },
) => {
  const startDate = effectiveFrom
    ? parseRelationDate(effectiveFrom)
    : defaultStartDate();
  const startIso = toDateOnly(startDate);

  const existing = await loadPrimaryManagerialForChild(tx, companyId, childPositionId);
  const openAtEffective = existing.filter((rel) =>
    isRelationActiveOnDate(rel, startIso),
  );

  if (parentPositionId == null || parentPositionId === "") {
    await closeRelationsEndingBefore(tx, openAtEffective, startIso);
    return null;
  }

  if (parentPositionId === childPositionId) {
    throw createError(
      "پست نمی‌تواند بالادست خودش باشد",
      400,
      "POSITION_RELATION_SELF",
    );
  }

  await assertSameCompanyPosition(tx, companyId, childPositionId, "پست");
  await assertSameCompanyPosition(tx, companyId, parentPositionId, "پست بالادست");
  await assertNoCycle(tx, companyId, childPositionId, parentPositionId, startIso);

  const unchanged = openAtEffective.find(
    (rel) =>
      rel.parentPositionId === parentPositionId &&
      toDateOnly(rel.startDate) === startIso,
  );
  if (unchanged) {
    return unchanged;
  }

  await closeRelationsEndingBefore(tx, openAtEffective, startIso);

  const candidate = {
    startDate: startIso,
    endDate: null,
  };
  assertNoPrimaryOverlap(existing, candidate);

  return tx.positionRelation.create({
    data: {
      companyId,
      childPositionId,
      parentPositionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
      status: "ACTIVE",
      startDate,
    },
    select: relationSelect,
  });
};

/** @deprecated name — use setPrimaryManagerialParent */
export const upsertPrimaryManagerialParent = async (tx, params) =>
  setPrimaryManagerialParent(tx, {
    ...params,
    effectiveFrom: params.effectiveFrom ?? undefined,
  });

export const patchPositionRelation = async (
  prisma,
  { companyId, relationId, input, userId, ipAddress = null },
) => {
  return prisma.$transaction(async (tx) => {
    const current = await tx.positionRelation.findFirst({
      where: { id: relationId, companyId },
      select: relationSelect,
    });
    if (!current) {
      throw createError("رابطه پیدا نشد", 404, "POSITION_RELATION_NOT_FOUND");
    }

    const startDate = input.startDate
      ? parseRelationDate(input.startDate)
      : current.startDate;
    const endDate = hasEndInput(input)
      ? input.endDate === null
        ? null
        : parseRelationDate(input.endDate)
      : current.endDate;

    validateRelationDateRange(startDate, endDate);

    const next = {
      ...current,
      startDate: toDateOnly(startDate),
      endDate: endDate ? toDateOnly(endDate) : null,
    };

    if (current.isPrimary && current.relationType === "MANAGERIAL") {
      const siblings = await loadPrimaryManagerialForChild(
        tx,
        companyId,
        current.childPositionId,
      );
      assertNoPrimaryOverlap(siblings, next, current.id);
    }

    const status =
      input.status ??
      (endDate && toDateOnly(endDate) < toDateOnly(new Date())
        ? "INACTIVE"
        : current.status);

    const updated = await tx.positionRelation.update({
      where: { id: relationId },
      data: {
        startDate,
        endDate,
        status,
      },
      select: relationSelect,
    });

    await tx.auditLog.create({
      data: {
        companyId,
        userId,
        action: "POSITION_RELATION_UPDATED",
        entityType: "POSITION_RELATION",
        entityId: relationId,
        oldValues: {
          startDate: mapRelationRow(current).startDate,
          endDate: mapRelationRow(current).endDate,
          status: current.status,
        },
        newValues: {
          startDate: mapRelationRow(updated).startDate,
          endDate: mapRelationRow(updated).endDate,
          status: updated.status,
        },
        ipAddress,
      },
    });

    return mapRelationRow(updated);
  });
};

function hasEndInput(input) {
  return Object.prototype.hasOwnProperty.call(input, "endDate");
}

export const listManagerialRelations = async (
  prisma,
  companyId,
  { childPositionId = null, asOfDate = null, includeHistory = false } = {},
) => {
  const where = {
    companyId,
    relationType: "MANAGERIAL",
    isPrimary: true,
    ...(childPositionId ? { childPositionId } : {}),
  };

  const rows = await prisma.positionRelation.findMany({
    where,
    select: relationSelect,
    orderBy: [{ childPositionId: "asc" }, { startDate: "desc" }, { id: "asc" }],
  });

  const mapped = rows.map(mapRelationRow);
  if (includeHistory) {
    return mapped;
  }
  const referenceDate = asOfDate ?? new Date();
  return mapped.filter((row) => isRelationActiveOnDate(row, referenceDate));
};

export const listActiveManagerialRelations = async (prisma, companyId, asOfDate) =>
  listManagerialRelations(prisma, companyId, {
    asOfDate: asOfDate ?? new Date(),
    includeHistory: false,
  });

export const getManagerialRelationHistoryForChild = async (
  prisma,
  companyId,
  childPositionId,
) => {
  const rows = await prisma.positionRelation.findMany({
    where: {
      companyId,
      childPositionId,
      relationType: "MANAGERIAL",
      isPrimary: true,
    },
    select: relationSelect,
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
  });
  return rows.map(mapRelationRow);
};