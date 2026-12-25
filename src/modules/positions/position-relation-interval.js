import { createError } from "../../errors/error.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";

export const parseRelationDate = (value) => {
  if (value == null || value === "") {
    return null;
  }
  if (value instanceof Date) {
    return new Date(
      Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()),
    );
  }
  const iso = String(value).slice(0, 10);
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

export const addCalendarDays = (isoDate, deltaDays) => {
  const base = parseRelationDate(isoDate);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
};

/** Inclusive calendar-day window only (ignores relation status). */
export const isRelationDateWindowActiveOnDate = (relation, asOfDate) => {
  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(relation.startDate);
  const end = relation.endDate ? toDateOnly(relation.endDate) : null;
  if (start > asOf) {
    return false;
  }
  if (end != null && end < asOf) {
    return false;
  }
  return true;
};

/**
 * Operational org relation (commercial contract): ACTIVE status and valid inclusive date window.
 * INACTIVE rows are never operational, even when the date window still covers asOfDate.
 */
export const isPositionRelationOperational = (relation, asOfDate) => {
  if (relation.status !== "ACTIVE") {
    return false;
  }
  return isRelationDateWindowActiveOnDate(relation, asOfDate);
};

/** @alias isPositionRelationOperational — canonical name used across the codebase */
export const isRelationActiveOnDate = isPositionRelationOperational;

/** Prisma `where` fragment for operational relations on a calendar day. */
export const operationalPositionRelationWhereOnDate = (asOfDate) => {
  const day = parseRelationDate(asOfDate);
  return {
    status: "ACTIVE",
    startDate: { lte: day },
    OR: [{ endDate: null }, { endDate: { gte: day } }],
  };
};

/**
 * Among primary MANAGERIAL rows for one child, pick parent at asOfDate (latest start wins).
 */
export const pickPrimaryManagerialParentPositionId = (relations, asOfDate) => {
  const operational = relations.filter((row) =>
    isPositionRelationOperational(row, asOfDate),
  );
  if (operational.length === 0) {
    return null;
  }
  operational.sort((left, right) => {
    const ls = toDateOnly(left.startDate);
    const rs = toDateOnly(right.startDate);
    if (ls !== rs) {
      return ls < rs ? 1 : -1;
    }
    const li = left.id ?? "";
    const ri = right.id ?? "";
    return li < ri ? -1 : li > ri ? 1 : 0;
  });
  return operational[0].parentPositionId ?? null;
};

/**
 * True when operational primary MANAGERIAL edges (at asOfDate) contain a cycle.
 * INACTIVE or date-out-of-range rows are excluded from the graph.
 */
export const detectOperationalManagerialCycle = (relations, asOfDate) => {
  const primary = relations.filter(
    (row) =>
      row.relationType === "MANAGERIAL" &&
      row.isPrimary &&
      isPositionRelationOperational(
        {
          status: row.status,
          startDate: row.startDate,
          endDate: row.endDate,
        },
        asOfDate,
      ),
  );
  const parentByChild = new Map(
    primary.map((row) => [
      row.childPositionEntityId ?? row.childPositionId,
      row.parentPositionEntityId ?? row.parentPositionId,
    ]),
  );
  const visiting = new Set();
  const done = new Set();

  const visit = (id) => {
    if (done.has(id)) {
      return false;
    }
    if (visiting.has(id)) {
      return true;
    }
    visiting.add(id);
    const parent = parentByChild.get(id);
    if (parent && visit(parent)) {
      return true;
    }
    visiting.delete(id);
    done.add(id);
    return false;
  };

  for (const id of parentByChild.keys()) {
    if (visit(id)) {
      return true;
    }
  }
  return false;
};

const openEndCmp = (end) => end ?? "9999-12-31";

export const relationIntervalsOverlap = (left, right) => {
  const aStart = toDateOnly(left.startDate);
  const aEnd = openEndCmp(left.endDate ? toDateOnly(left.endDate) : null);
  const bStart = toDateOnly(right.startDate);
  const bEnd = openEndCmp(right.endDate ? toDateOnly(right.endDate) : null);
  return aStart <= bEnd && bStart <= aEnd;
};

export const validateRelationDateRange = (startDate, endDate) => {
  if (endDate != null && toDateOnly(endDate) < toDateOnly(startDate)) {
    throw createError(
      "تاریخ پایان رابطه نمی‌تواند قبل از تاریخ شروع باشد",
      400,
      "POSITION_RELATION_INVALID_DATES",
    );
  }
};

export const mapRelationRow = (row) => ({
  id: row.id,
  companyId: row.companyId,
  parentPositionId: row.parentPositionId,
  childPositionId: row.childPositionId,
  relationType: row.relationType,
  isPrimary: row.isPrimary,
  status: row.status,
  startDate:
    row.startDate instanceof Date
      ? row.startDate.toISOString().slice(0, 10)
      : row.startDate,
  endDate: row.endDate
    ? row.endDate instanceof Date
      ? row.endDate.toISOString().slice(0, 10)
      : row.endDate
    : null,
  parentPosition: row.parentPosition ?? undefined,
  childPosition: row.childPosition ?? undefined,
});