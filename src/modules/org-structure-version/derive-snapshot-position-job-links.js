import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { assignmentOverlapWindow } from "../org-structure/position-job-assignment-pairs.util.js";
import {
  isPrimaryActiveJobOnDate,
  isPrimaryActivePositionOnDate,
} from "./org-structure-version-snapshot-assignments.validation.js";

/**
 * Derived position↔job links from snapshot assignment rows (same idea as Live derived links).
 */
export const derivePositionJobLinksFromSnapshotAssignments = (
  content,
  { asOfDate } = {},
) => {
  const asOf = toDateOnly(asOfDate ?? content.captureAsOfDate ?? new Date());
  const positionById = new Map((content.positions ?? []).map((row) => [row.entityId, row]));
  const jobById = new Map((content.jobs ?? []).map((row) => [row.entityId, row]));

  const posByEmployee = new Map();
  for (const row of content.employeePositionAssignments ?? []) {
    if (!isPrimaryActivePositionOnDate(row, asOf)) {
      continue;
    }
    if (!posByEmployee.has(row.employeeId)) {
      posByEmployee.set(row.employeeId, row);
    }
  }

  const jobByEmployee = new Map();
  for (const row of content.employeeJobAssignments ?? []) {
    if (!isPrimaryActiveJobOnDate(row, asOf)) {
      continue;
    }
    if (!jobByEmployee.has(row.employeeId)) {
      jobByEmployee.set(row.employeeId, row);
    }
  }

  const pairSegments = new Map();

  for (const [employeeId, posRow] of posByEmployee) {
    const jobRow = jobByEmployee.get(employeeId);
    if (!jobRow) {
      continue;
    }
    const window = assignmentOverlapWindow(
      posRow.startDate,
      posRow.endDate,
      jobRow.startDate,
      jobRow.endDate,
    );
    if (!window) {
      continue;
    }
    const key = `${posRow.positionEntityId}\0${jobRow.jobEntityId}`;
    const segments = pairSegments.get(key) ?? [];
    segments.push({ ...window, employeeIds: new Set([employeeId]) });
    pairSegments.set(key, segments);
  }

  const links = [];
  for (const [key, segments] of pairSegments) {
    const [positionEntityId, jobEntityId] = key.split("\0");
    const mergedStart = segments.reduce(
      (min, seg) => (seg.effectiveFrom < min ? seg.effectiveFrom : min),
      segments[0].effectiveFrom,
    );
    let mergedEnd = null;
    const ends = segments.map((seg) => seg.effectiveTo).filter(Boolean);
    if (ends.length === segments.length) {
      mergedEnd = ends.reduce((max, end) => (end > max ? end : max), ends[0]);
    }
    const employeeCount = new Set(
      segments.flatMap((seg) => [...seg.employeeIds]),
    ).size;

    links.push({
      positionEntityId,
      jobEntityId,
      positionTitle: positionById.get(positionEntityId)?.title ?? "",
      jobTitle: jobById.get(jobEntityId)?.title ?? "",
      validFrom: mergedStart,
      validTo: mergedEnd,
      employeeCountAtCapture: employeeCount,
    });
  }

  return links.sort((a, b) =>
    a.positionEntityId === b.positionEntityId
      ? a.jobEntityId.localeCompare(b.jobEntityId)
      : a.positionEntityId.localeCompare(b.positionEntityId),
  );
};

export const enrichSnapshotContentPositionJobLinks = (content, { asOfDate } = {}) => {
  const derived = derivePositionJobLinksFromSnapshotAssignments(content, { asOfDate });
  if ((content.employeePositionAssignments ?? []).length === 0) {
    return content;
  }
  if (derived.length === 0) {
    return { ...content, positionJobLinks: [] };
  }
  return {
    ...content,
    positionJobLinks: derived,
  };
};