import {
  resolvePrimaryJobAssignment,
  resolvePrimaryPositionAssignment,
  toDateOnly,
} from "../profile-resolution/assignment-resolution.js";

/**
 * Unique (positionId, jobId) pairs implied by employees who have a valid primary
 * position assignment and primary job assignment on asOfDate (same employee).
 */
export const listPositionJobPairsFromEmployeeAssignments = async (
  prisma,
  { companyId, asOfDate },
) => {
  const asOf = toDateOnly(asOfDate);

  const [positionRows, jobRows] = await Promise.all([
    prisma.employeePositionAssignment.findMany({
      where: {
        companyId,
        isPrimary: true,
        status: { in: ["ACTIVE", "ENDED", "SUSPENDED"] },
        deletedAt: null,
      },
      select: { employeeId: true },
      distinct: ["employeeId"],
    }),
    prisma.employeeJobAssignment.findMany({
      where: {
        companyId,
        isPrimary: true,
        status: { in: ["ACTIVE", "INACTIVE"] },
      },
      select: { employeeId: true },
      distinct: ["employeeId"],
    }),
  ]);

  const employeeIds = new Set([
    ...positionRows.map((r) => r.employeeId),
    ...jobRows.map((r) => r.employeeId),
  ]);

  const pairKey = (positionId, jobId) => `${positionId}\0${jobId}`;
  const pairs = new Map();

  for (const employeeId of employeeIds) {
    try {
      const [primaryPosition, primaryJob] = await Promise.all([
        resolvePrimaryPositionAssignment(prisma, {
          companyId,
          employeeId,
          asOfDate: asOf,
        }),
        resolvePrimaryJobAssignment(prisma, {
          companyId,
          employeeId,
          asOfDate: asOf,
        }),
      ]);

      if (primaryPosition?.positionId && primaryJob?.jobId) {
        const key = pairKey(primaryPosition.positionId, primaryJob.jobId);
        if (!pairs.has(key)) {
          pairs.set(key, {
            positionId: primaryPosition.positionId,
            jobId: primaryJob.jobId,
          });
        }
      }
    } catch {
      // Ambiguous primary assignment on this date — skip this employee for pair extraction.
    }
  }

  return [...pairs.values()];
};

/** Overlap window of two assignment intervals (ISO date strings); null end = open. */
export const assignmentOverlapWindow = (
  leftStart,
  leftEnd,
  rightStart,
  rightEnd,
) => {
  const start = toDateOnly(leftStart) > toDateOnly(rightStart)
    ? toDateOnly(leftStart)
    : toDateOnly(rightStart);

  let end = null;
  if (leftEnd != null && rightEnd != null) {
    const l = toDateOnly(leftEnd);
    const r = toDateOnly(rightEnd);
    end = l < r ? l : r;
    if (end < start) {
      return null;
    }
  } else if (leftEnd != null) {
    end = toDateOnly(leftEnd);
    if (end < start) {
      return null;
    }
  } else if (rightEnd != null) {
    end = toDateOnly(rightEnd);
    if (end < start) {
      return null;
    }
  }

  return { effectiveFrom: start, effectiveTo: end };
};
