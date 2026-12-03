import { createError } from "../../errors/error.js";

const assignmentTypesOrder = { PRIMARY: 0, TEMPORARY: 1, PROJECT: 2 };

export const toDateOnly = (value) => {
  if (value == null) {
    return new Date().toISOString().slice(0, 10);
  }
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
};

export const isAssignmentActiveOnDate = (assignment, asOfDate) => {
  const asOf = toDateOnly(asOfDate);
  const start = toDateOnly(assignment.startDate);
  const end = assignment.endDate ? toDateOnly(assignment.endDate) : null;
  if (start > asOf) {
    return false;
  }
  if (end != null && end < asOf) {
    return false;
  }
  return true;
};

const comparePositionPrimaryCandidates = (left, right) => {
  const typeDelta =
    (assignmentTypesOrder[left.assignmentType] ?? 99) -
    (assignmentTypesOrder[right.assignmentType] ?? 99);
  if (typeDelta !== 0) {
    return typeDelta;
  }

  const leftStart = toDateOnly(left.startDate);
  const rightStart = toDateOnly(right.startDate);
  if (leftStart !== rightStart) {
    return leftStart < rightStart ? -1 : 1;
  }

  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

const compareJobPrimaryCandidates = (left, right) => {
  const leftStart = toDateOnly(left.startDate);
  const rightStart = toDateOnly(right.startDate);
  if (leftStart !== rightStart) {
    return leftStart < rightStart ? -1 : 1;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
};

const pickUniqueOrThrow = (candidates, compare, code, message) => {
  if (candidates.length === 0) {
    return null;
  }
  const sorted = [...candidates].sort(compare);
  if (sorted.length > 1 && compare(sorted[0], sorted[1]) === 0) {
    throw createError(message, 409, code);
  }
  return sorted[0];
};

export const resolvePrimaryPositionAssignment = async (
  prisma,
  { companyId, employeeId, asOfDate },
) => {
  const rows = await prisma.employeePositionAssignment.findMany({
    where: {
      companyId,
      employeeId,
      status: "ACTIVE",
      deletedAt: null,
      isPrimary: true,
    },
    select: {
      id: true,
      positionId: true,
      workDepartmentId: true,
      assignmentType: true,
      startDate: true,
      endDate: true,
      position: {
        select: {
          id: true,
          departmentId: true,
          title: true,
          positionCode: true,
        },
      },
    },
  });

  const active = rows.filter((row) => isAssignmentActiveOnDate(row, asOfDate));
  return pickUniqueOrThrow(
    active,
    comparePositionPrimaryCandidates,
    "PROFILE_RESOLUTION_AMBIGUOUS_PRIMARY_POSITION",
    "انتخاب پست اصلی کارمند در این تاریخ مبهم است",
  );
};

export const resolvePrimaryJobAssignment = async (
  prisma,
  { companyId, employeeId, asOfDate },
) => {
  const rows = await prisma.employeeJobAssignment.findMany({
    where: {
      companyId,
      employeeId,
      status: "ACTIVE",
      isPrimary: true,
    },
    select: {
      id: true,
      jobId: true,
      startDate: true,
      endDate: true,
      job: {
        select: {
          id: true,
          code: true,
          title: true,
        },
      },
    },
  });

  const active = rows.filter((row) => isAssignmentActiveOnDate(row, asOfDate));
  return pickUniqueOrThrow(
    active,
    compareJobPrimaryCandidates,
    "PROFILE_RESOLUTION_AMBIGUOUS_PRIMARY_JOB",
    "انتخاب شغل اصلی کارمند در این تاریخ مبهم است",
  );
};