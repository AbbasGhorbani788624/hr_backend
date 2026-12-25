import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { assignmentOverlapWindow } from "./position-job-assignment-pairs.util.js";

const mapDate = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

const openEnd = (end) => end ?? "9999-12-31";

const intervalsOverlapInclusive = (a, b) =>
  a.effectiveFrom <= openEnd(b.effectiveTo) &&
  b.effectiveFrom <= openEnd(a.effectiveTo);

const mergeSegments = (segments) => {
  if (segments.length === 0) {
    return [];
  }
  const sorted = [...segments].sort((left, right) =>
    left.effectiveFrom < right.effectiveFrom
      ? -1
      : left.effectiveFrom > right.effectiveFrom
        ? 1
        : openEnd(left.effectiveTo).localeCompare(openEnd(right.effectiveTo)),
  );

  const merged = [];
  for (const seg of sorted) {
    const last = merged[merged.length - 1];
    if (!last) {
      merged.push({ ...seg, employeeIds: new Set(seg.employeeIds) });
      continue;
    }
    if (
      intervalsOverlapInclusive(last, seg) ||
      openEnd(last.effectiveTo) >= seg.effectiveFrom
    ) {
      last.effectiveTo =
        openEnd(last.effectiveTo) > openEnd(seg.effectiveTo)
          ? last.effectiveTo
          : seg.effectiveTo;
      for (const id of seg.employeeIds) {
        last.employeeIds.add(id);
      }
    } else {
      merged.push({ ...seg, employeeIds: new Set(seg.employeeIds) });
    }
  }

  return merged.map((row) => ({
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    employeeCount: row.employeeIds.size,
  }));
};

const isPrimaryRowHistoricallyValid = (row) => row.isPrimary && row.deletedAt == null;

const positionStatuses = new Set(["ACTIVE", "ENDED", "SUSPENDED"]);
const jobStatuses = new Set(["ACTIVE", "INACTIVE"]);

/**
 * Aggregate position↔job links from overlapping primary assignment intervals.
 */
export const listDerivedPositionJobLinks = async (
  prisma,
  { companyId, asOfDate = null },
) => {
  const [positionAssignments, jobAssignments] = await Promise.all([
    prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        isPrimary: true,
        status: { in: [...positionStatuses] },
        deletedAt: null,
      },
      select: {
        employeeId: true,
        positionId: true,
        startDate: true,
        endDate: true,
        status: true,
        isPrimary: true,
        deletedAt: true,
      },
    }),
    prisma.employeeJobAssignment.findMany({
      where: {
        companyId,
        isPrimary: true,
        status: { in: [...jobStatuses] },
      },
      select: {
        employeeId: true,
        jobId: true,
        startDate: true,
        endDate: true,
        status: true,
        isPrimary: true,
      },
    }),
  ]);

  const jobsByEmployee = new Map();
  for (const row of jobAssignments) {
    if (!row.isPrimary) {
      continue;
    }
    const list = jobsByEmployee.get(row.employeeId) ?? [];
    list.push(row);
    jobsByEmployee.set(row.employeeId, list);
  }

  const rawSegments = [];

  for (const pos of positionAssignments) {
    if (!isPrimaryRowHistoricallyValid(pos)) {
      continue;
    }
    const jobs = jobsByEmployee.get(pos.employeeId) ?? [];
    for (const job of jobs) {
      const window = assignmentOverlapWindow(
        mapDate(pos.startDate),
        pos.endDate ? mapDate(pos.endDate) : null,
        mapDate(job.startDate),
        job.endDate ? mapDate(job.endDate) : null,
      );
      if (!window) {
        continue;
      }
      rawSegments.push({
        positionId: pos.positionId,
        jobId: job.jobId,
        effectiveFrom: window.effectiveFrom,
        effectiveTo: window.effectiveTo,
        employeeIds: new Set([pos.employeeId]),
      });
    }
  }

  const byPair = new Map();
  for (const seg of rawSegments) {
    const key = `${seg.positionId}\0${seg.jobId}`;
    const bucket = byPair.get(key) ?? [];
    bucket.push(seg);
    byPair.set(key, bucket);
  }

  const asOf = asOfDate ? toDateOnly(asOfDate) : null;
  const today = toDateOnly(new Date());
  const links = [];

  for (const [key, segments] of byPair.entries()) {
    const [positionId, jobId] = key.split("\0");
    const merged = mergeSegments(segments);
    for (const interval of merged) {
      const activeOnAsOf =
        asOf == null ||
        (interval.effectiveFrom <= asOf &&
          openEnd(interval.effectiveTo) >= asOf);
      if (asOf != null && !activeOnAsOf) {
        continue;
      }
      const current =
        interval.effectiveFrom <= today && openEnd(interval.effectiveTo) >= today;
      links.push({
        id: `${positionId}:${jobId}:${interval.effectiveFrom}:${interval.effectiveTo ?? "open"}`,
        positionId,
        jobId,
        validFrom: interval.effectiveFrom,
        validTo: interval.effectiveTo,
        employeeCount: interval.employeeCount,
        timing: current ? "CURRENT" : "HISTORICAL",
      });
    }
  }

  links.sort((a, b) =>
    a.positionId.localeCompare(b.positionId) ||
    a.jobId.localeCompare(b.jobId) ||
    b.validFrom.localeCompare(a.validFrom),
  );

  return links;
};

export const listPositionJobPairsOnDate = async (prisma, { companyId, asOfDate }) => {
  const links = await listDerivedPositionJobLinks(prisma, { companyId, asOfDate });
  const unique = new Map();
  for (const link of links) {
    const key = `${link.positionId}\0${link.jobId}`;
    if (!unique.has(key)) {
      unique.set(key, { positionId: link.positionId, jobId: link.jobId });
    }
  }
  return [...unique.values()];
};