import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { toDateOnly } from "../profile-resolution/assignment-resolution.js";
import { isPrimaryActivePositionOnDate } from "./org-structure-version-snapshot-assignments.validation.js";

export const mapSnapshotPositionAssignmentRow = (row) => ({
  id: row.id,
  employeeId: row.employeeId,
  employeeDisplayName: row.employeeDisplayName,
  employeeCode: row.employeeCode ?? null,
  positionEntityId: row.positionEntityId,
  workDepartmentEntityId: row.workDepartmentEntityId ?? null,
  assignmentType: row.assignmentType,
  isPrimary: row.isPrimary,
  startDate: toDateOnly(row.startDate),
  endDate: row.endDate ? toDateOnly(row.endDate) : null,
  status: row.status,
  sourceLiveAssignmentId: row.sourceLiveAssignmentId ?? null,
  provenance: row.provenance,
});

export const mapSnapshotJobAssignmentRow = (row) => ({
  id: row.id,
  employeeId: row.employeeId,
  employeeDisplayName: row.employeeDisplayName,
  employeeCode: row.employeeCode ?? null,
  jobEntityId: row.jobEntityId,
  isPrimary: row.isPrimary,
  startDate: toDateOnly(row.startDate),
  endDate: row.endDate ? toDateOnly(row.endDate) : null,
  status: row.status,
  sourceLiveAssignmentId: row.sourceLiveAssignmentId ?? null,
  provenance: row.provenance,
});

export const loadDraftPositionAssignmentRow = async (
  tx,
  { companyId, versionId, assignmentRowId },
) => {
  const row = await tx.orgStructureVersionEmployeePositionAssignment.findFirst({
    where: { id: assignmentRowId, companyId, versionId },
  });
  if (!row) {
    throw createError(
      "انتساب پست در نسخه پیدا نشد",
      404,
      "DRAFT_POSITION_ASSIGNMENT_NOT_FOUND",
    );
  }
  return row;
};

export const loadDraftJobAssignmentRow = async (
  tx,
  { companyId, versionId, assignmentRowId },
) => {
  const row = await tx.orgStructureVersionEmployeeJobAssignment.findFirst({
    where: { id: assignmentRowId, companyId, versionId },
  });
  if (!row) {
    throw createError(
      "انتساب شغل در نسخه پیدا نشد",
      404,
      "DRAFT_JOB_ASSIGNMENT_NOT_FOUND",
    );
  }
  return row;
};

export const assertLiveEmployeeReadable = async (tx, { companyId, employeeId }) => {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, companyId },
    select: {
      id: true,
      employeeCode: true,
      person: { select: { firstName: true, lastName: true } },
    },
  });
  if (!employee) {
    throw createError("کارمند در این شرکت پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }
  const employeeDisplayName = [employee.person?.firstName, employee.person?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim() || "کارمند";
  return {
    employeeId: employee.id,
    employeeDisplayName,
    employeeCode: employee.employeeCode ?? null,
  };
};

export const assertSnapshotPositionEntity = async (
  tx,
  { companyId, versionId, positionEntityId },
) => {
  const position = await tx.orgStructureVersionPosition.findFirst({
    where: { companyId, versionId, entityId: positionEntityId },
    select: { entityId: true, title: true, status: true, departmentEntityId: true },
  });
  if (!position) {
    throw createError("پست در Snapshot نسخه پیدا نشد", 400, "DRAFT_POSITION_ENTITY_NOT_FOUND");
  }
  if (position.status !== "ACTIVE") {
    throw createError("پست انتخاب‌شده در Snapshot فعال نیست", 400, "DRAFT_POSITION_NOT_ACTIVE");
  }
  return position;
};

export const assertSnapshotJobEntity = async (tx, { companyId, versionId, jobEntityId }) => {
  const job = await tx.orgStructureVersionJob.findFirst({
    where: { companyId, versionId, entityId: jobEntityId },
    select: { entityId: true, title: true, status: true },
  });
  if (!job) {
    throw createError("شغل در Snapshot نسخه پیدا نشد", 400, "DRAFT_JOB_ENTITY_NOT_FOUND");
  }
  if (job.status !== "ACTIVE") {
    throw createError("شغل انتخاب‌شده در Snapshot فعال نیست", 400, "DRAFT_JOB_NOT_ACTIVE");
  }
  return job;
};

export const assertSnapshotDepartmentEntity = async (
  tx,
  { companyId, versionId, departmentEntityId },
) => {
  if (departmentEntityId == null) {
    return null;
  }
  const department = await tx.orgStructureVersionDepartment.findFirst({
    where: { companyId, versionId, entityId: departmentEntityId },
    select: { entityId: true, status: true },
  });
  if (!department) {
    throw createError("واحد در Snapshot نسخه پیدا نشد", 400, "DRAFT_DEPARTMENT_ENTITY_NOT_FOUND");
  }
  if (department.status !== "ACTIVE") {
    throw createError("واحد انتخاب‌شده در Snapshot فعال نیست", 400, "DRAFT_DEPARTMENT_NOT_ACTIVE");
  }
  return department;
};

export const parseSnapshotAssignmentDates = (startDate, endDate) => ({
  startDate: parseDate(startDate),
  endDate: endDate != null && endDate !== "" ? parseDate(endDate) : null,
});

export const demoteOverlappingPrimarySnapshotPositionAssignments = async (
  tx,
  { companyId, versionId, employeeId },
  assignmentRange,
  excludedRowId = null,
) => {
  const rows = await tx.orgStructureVersionEmployeePositionAssignment.findMany({
    where: {
      companyId,
      versionId,
      employeeId,
      isPrimary: true,
      status: { in: ["ACTIVE", "ENDED"] },
      ...(excludedRowId ? { id: { not: excludedRowId } } : {}),
    },
  });

  const overlapping = rows.filter((row) => {
    const rowEnd = row.endDate;
    if (assignmentRange.endDate && row.startDate > assignmentRange.endDate) {
      return false;
    }
    if (rowEnd && rowEnd < assignmentRange.startDate) {
      return false;
    }
    return true;
  });

  if (overlapping.length === 0) {
    return;
  }

  await tx.orgStructureVersionEmployeePositionAssignment.updateMany({
    where: { id: { in: overlapping.map((row) => row.id) } },
    data: { isPrimary: false },
  });
};

export const demoteOverlappingPrimarySnapshotJobAssignments = async (
  tx,
  { companyId, versionId, employeeId },
  assignmentRange,
  excludedRowId = null,
) => {
  const rows = await tx.orgStructureVersionEmployeeJobAssignment.findMany({
    where: {
      companyId,
      versionId,
      employeeId,
      isPrimary: true,
      status: "ACTIVE",
      ...(excludedRowId ? { id: { not: excludedRowId } } : {}),
    },
  });

  const overlapping = rows.filter((row) => {
    const rowEnd = row.endDate;
    if (assignmentRange.endDate && row.startDate > assignmentRange.endDate) {
      return false;
    }
    if (rowEnd && rowEnd < assignmentRange.startDate) {
      return false;
    }
    return true;
  });

  if (overlapping.length === 0) {
    return;
  }

  await tx.orgStructureVersionEmployeeJobAssignment.updateMany({
    where: { id: { in: overlapping.map((row) => row.id) } },
    data: { isPrimary: false },
  });
};

export const assertSnapshotPrimaryPositionCapacity = async (
  tx,
  { companyId, versionId, positionEntityId, asOfDate = new Date() },
) => {
  const position = await tx.orgStructureVersionPosition.findFirst({
    where: { companyId, versionId, entityId: positionEntityId },
    select: { title: true, capacity: true, status: true },
  });
  if (!position) {
    return;
  }
  const rows = await tx.orgStructureVersionEmployeePositionAssignment.findMany({
    where: { companyId, versionId, positionEntityId, status: "ACTIVE", isPrimary: true },
  });
  const asOfD = toDateOnly(asOfDate);
  let count = 0;
  for (const row of rows) {
    if (isPrimaryActivePositionOnDate(row, asOfD)) {
      count += 1;
    }
  }
  if (count >= position.capacity) {
    throw createError(
      `پست «${position.title}» در Snapshot پر است (ظرفیت ${position.capacity})`,
      409,
      "DRAFT_POSITION_CAPACITY_EXCEEDED",
      { positionEntityId, capacity: position.capacity, activeAssignments: count },
    );
  }
};