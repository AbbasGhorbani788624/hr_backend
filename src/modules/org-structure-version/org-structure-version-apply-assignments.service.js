import { parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import {
  demoteOverlappingPrimaryJobAssignments,
  demoteOverlappingPrimaryPositionAssignments,
} from "../employee-assignments/assignment-primary.js";
import {
  isPrimaryActivePositionOnDate,
  isPrimaryActiveJobOnDate,
} from "./org-structure-version-snapshot-assignments.validation.js";

const pickPrimaryPositionRow = (rows, employeeId, asOfD) => {
  for (const row of rows) {
    if (row.employeeId !== employeeId) {
      continue;
    }
    if (isPrimaryActivePositionOnDate(row, asOfD)) {
      return row;
    }
  }
  return null;
};

const pickPrimaryJobRow = (rows, employeeId, asOfD) => {
  for (const row of rows) {
    if (row.employeeId !== employeeId) {
      continue;
    }
    if (isPrimaryActiveJobOnDate(row, asOfD)) {
      return row;
    }
  }
  return null;
};

/**
 * Reconcile Live primary assignments with snapshot rows on the activation structural date.
 */
export const applySnapshotAssignmentsToLive = async (
  tx,
  { companyId, content, effectiveFrom, actorUserId: _actorUserId },
) => {
  const posRows = content.employeePositionAssignments ?? [];
  const jobRows = content.employeeJobAssignments ?? [];
  if (posRows.length === 0 && jobRows.length === 0) {
    return {
      skipped: true,
      positionUpdates: 0,
      jobUpdates: 0,
      employeesTouched: 0,
    };
  }

  const asOf = parseDate(effectiveFrom);
  const asOfD = toDateOnly(effectiveFrom);
  const employeeIds = new Set([
    ...posRows.map((row) => row.employeeId),
    ...jobRows.map((row) => row.employeeId),
  ]);

  let positionUpdates = 0;
  let jobUpdates = 0;
  let employeesTouched = 0;

  for (const employeeId of employeeIds) {
    let touched = false;
    const snapPos = pickPrimaryPositionRow(posRows, employeeId, asOfD);
    const snapJob = pickPrimaryJobRow(jobRows, employeeId, asOfD);

    const livePos = await tx.employeePositionAssignment.findFirst({
      where: {
        companyId,
        employeeId,
        status: "ACTIVE",
        deletedAt: null,
        isPrimary: true,
      },
      select: { id: true, positionId: true, startDate: true },
    });

    if (snapPos) {
      if (!livePos || livePos.positionId !== snapPos.positionEntityId) {
        if (livePos) {
          const endDate = asOf < livePos.startDate ? livePos.startDate : asOf;
          await tx.employeePositionAssignment.update({
            where: { id: livePos.id },
            data: {
              status: "ENDED",
              endDate,
              isPrimary: false,
            },
          });
        }
        const startDate =
          parseDate(snapPos.startDate) > asOf ? parseDate(snapPos.startDate) : asOf;
        await demoteOverlappingPrimaryPositionAssignments(
          tx,
          { companyId, employeeId },
          { startDate, endDate: snapPos.endDate ? parseDate(snapPos.endDate) : null },
        );
        await tx.employeePositionAssignment.create({
          data: {
            companyId,
            employeeId,
            positionId: snapPos.positionEntityId,
            assignmentType: snapPos.assignmentType ?? "PRIMARY",
            isPrimary: true,
            startDate,
            endDate: snapPos.endDate ? parseDate(snapPos.endDate) : null,
            workDepartmentId: snapPos.workDepartmentEntityId ?? null,
            status: "ACTIVE",
          },
        });
        positionUpdates += 1;
        touched = true;
      }
    }

    const liveJob = await tx.employeeJobAssignment.findFirst({
      where: {
        companyId,
        employeeId,
        status: "ACTIVE",
        isPrimary: true,
      },
      select: { id: true, jobId: true, startDate: true },
    });

    if (snapJob) {
      if (!liveJob || liveJob.jobId !== snapJob.jobEntityId) {
        if (liveJob) {
          const endDate = asOf < liveJob.startDate ? liveJob.startDate : asOf;
          await tx.employeeJobAssignment.update({
            where: { id: liveJob.id },
            data: {
              status: "INACTIVE",
              endDate,
              isPrimary: false,
            },
          });
        }
        const startDate =
          parseDate(snapJob.startDate) > asOf ? parseDate(snapJob.startDate) : asOf;
        await demoteOverlappingPrimaryJobAssignments(
          tx,
          { companyId, employeeId },
          { startDate, endDate: snapJob.endDate ? parseDate(snapJob.endDate) : null },
        );
        await tx.employeeJobAssignment.create({
          data: {
            companyId,
            employeeId,
            jobId: snapJob.jobEntityId,
            isPrimary: true,
            startDate,
            endDate: snapJob.endDate ? parseDate(snapJob.endDate) : null,
            status: "ACTIVE",
          },
        });
        jobUpdates += 1;
        touched = true;
      }
    }

    if (touched) {
      employeesTouched += 1;
    }
  }

  return {
    skipped: false,
    positionUpdates,
    jobUpdates,
    employeesTouched,
  };
};