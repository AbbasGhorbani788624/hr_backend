import { randomUUID } from "node:crypto";
import { createError } from "../../errors/error.js";
import { parseDate } from "../../utils/dates.js";
import { assertOrgStructureVersionCreate } from "./org-structure-version.authorization.js";
import {
  normalizeJobAssignmentState,
  validateJobAssignmentDateRange,
  assertMutableJobAssignmentForPatch,
} from "../employee-assignments/job-assignment.rules.js";
import {
  normalizePositionAssignmentState,
  validatePositionAssignmentDateRange,
  assertMutablePositionAssignment,
  todayUtc,
} from "../employee-assignments/position-assignment.rules.js";
import { requireEditableDraftVersion } from "./org-structure-version-draft.util.js";
import {
  assertLiveEmployeeReadable,
  assertSnapshotDepartmentEntity,
  assertSnapshotJobEntity,
  assertSnapshotPositionEntity,
  demoteOverlappingPrimarySnapshotJobAssignments,
  demoteOverlappingPrimarySnapshotPositionAssignments,
  assertSnapshotPrimaryPositionCapacity,
  loadDraftJobAssignmentRow,
  loadDraftPositionAssignmentRow,
  mapSnapshotJobAssignmentRow,
  mapSnapshotPositionAssignmentRow,
  parseSnapshotAssignmentDates,
} from "./org-structure-version-draft-assignments.util.js";

const toMutablePositionShape = (row) => ({
  startDate: row.startDate,
  endDate: row.endDate,
  status: row.status,
  isPrimary: row.isPrimary,
  deletedAt: null,
});

const toMutableJobShape = (row) => ({
  startDate: row.startDate,
  endDate: row.endDate,
  status: row.status,
  isPrimary: row.isPrimary,
});

const assertNoActiveSnapshotPositionConflict = async (
  tx,
  { companyId, versionId, employeeId },
  excludedRowId = null,
) => {
  const active = await tx.orgStructureVersionEmployeePositionAssignment.findFirst({
    where: {
      companyId,
      versionId,
      employeeId,
      status: "ACTIVE",
      ...(excludedRowId ? { id: { not: excludedRowId } } : {}),
    },
    select: { id: true },
  });
  if (active) {
    throw createError(
      "کارمند در Snapshot هم‌اکنون پست فعال دارد؛ برای تغییر از پایان انتساب یا placement استفاده کنید",
      409,
      "DRAFT_POSITION_ASSIGNMENT_ACTIVE_EXISTS",
    );
  }
};

const assertNoActiveSnapshotJobConflict = async (
  tx,
  { companyId, versionId, employeeId },
  excludedRowId = null,
) => {
  const active = await tx.orgStructureVersionEmployeeJobAssignment.findFirst({
    where: {
      companyId,
      versionId,
      employeeId,
      status: "ACTIVE",
      ...(excludedRowId ? { id: { not: excludedRowId } } : {}),
    },
    select: { id: true },
  });
  if (active) {
    throw createError(
      "کارمند در Snapshot هم‌اکنون شغل فعال دارد؛ برای تغییر شغل از مسیر change استفاده کنید",
      409,
      "DRAFT_JOB_ASSIGNMENT_ACTIVE_EXISTS",
    );
  }
};

export const listDraftEmployeeAssignments = async (
  prisma,
  { companyId, versionId, employeeId, actorUserId },
) => {
  await assertOrgStructureVersionCreate(prisma, actorUserId, companyId);
  await assertLiveEmployeeReadable(prisma, { companyId, employeeId });

  const [positionAssignments, jobAssignments] = await Promise.all([
    prisma.orgStructureVersionEmployeePositionAssignment.findMany({
      where: { companyId, versionId, employeeId },
      orderBy: [{ startDate: "desc" }, { id: "asc" }],
    }),
    prisma.orgStructureVersionEmployeeJobAssignment.findMany({
      where: { companyId, versionId, employeeId },
      orderBy: [{ startDate: "desc" }, { id: "asc" }],
    }),
  ]);

  return {
    positionAssignments: positionAssignments.map(mapSnapshotPositionAssignmentRow),
    jobAssignments: jobAssignments.map(mapSnapshotJobAssignmentRow),
  };
};

export const createDraftPositionAssignment = async (
  prisma,
  { companyId, versionId, employeeId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const employee = await assertLiveEmployeeReadable(tx, { companyId, employeeId });
    await assertSnapshotPositionEntity(tx, {
      companyId,
      versionId,
      positionEntityId: input.positionEntityId,
    });
    if (input.workDepartmentEntityId != null) {
      await assertSnapshotDepartmentEntity(tx, {
        companyId,
        versionId,
        departmentEntityId: input.workDepartmentEntityId,
      });
    }

    const { startDate, endDate } = parseSnapshotAssignmentDates(input.startDate, input.endDate);
    validatePositionAssignmentDateRange(startDate, endDate);

    await assertNoActiveSnapshotPositionConflict(tx, { companyId, versionId, employeeId });

    const isPrimary = input.isPrimary ?? true;
    if (isPrimary) {
      await demoteOverlappingPrimarySnapshotPositionAssignments(
        tx,
        { companyId, versionId, employeeId },
        { startDate, endDate },
      );
      await assertSnapshotPrimaryPositionCapacity(tx, {
        companyId,
        versionId,
        positionEntityId: input.positionEntityId,
        asOfDate: startDate,
      });
    }

    const created = await tx.orgStructureVersionEmployeePositionAssignment.create({
      data: {
        id: randomUUID(),
        companyId,
        versionId,
        employeeId: employee.employeeId,
        employeeDisplayName: employee.employeeDisplayName,
        employeeCode: employee.employeeCode,
        positionEntityId: input.positionEntityId,
        workDepartmentEntityId: input.workDepartmentEntityId ?? null,
        assignmentType: input.assignmentType ?? "PRIMARY",
        isPrimary,
        startDate,
        endDate,
        status: "ACTIVE",
        provenance: "DRAFT_CREATE",
      },
    });

    return mapSnapshotPositionAssignmentRow(created);
  });

export const patchDraftPositionAssignment = async (
  prisma,
  { companyId, versionId, assignmentRowId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadDraftPositionAssignmentRow(tx, {
      companyId,
      versionId,
      assignmentRowId,
    });
    assertMutablePositionAssignment(toMutablePositionShape(current));

    const normalized = normalizePositionAssignmentState(input, toMutablePositionShape(current));
    validatePositionAssignmentDateRange(normalized.startDate, normalized.endDate);

    if (input.workDepartmentEntityId !== undefined && input.workDepartmentEntityId != null) {
      await assertSnapshotDepartmentEntity(tx, {
        companyId,
        versionId,
        departmentEntityId: input.workDepartmentEntityId,
      });
    }

    if (normalized.isPrimary && normalized.status === "ACTIVE") {
      await demoteOverlappingPrimarySnapshotPositionAssignments(
        tx,
        { companyId, versionId, employeeId: current.employeeId },
        { startDate: normalized.startDate, endDate: normalized.endDate },
        assignmentRowId,
      );
    }

    const updated = await tx.orgStructureVersionEmployeePositionAssignment.update({
      where: { id: current.id },
      data: {
        workDepartmentEntityId:
          input.workDepartmentEntityId !== undefined
            ? input.workDepartmentEntityId
            : current.workDepartmentEntityId,
        assignmentType: input.assignmentType ?? current.assignmentType,
        isPrimary: normalized.isPrimary,
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        status: normalized.status,
      },
    });

    return mapSnapshotPositionAssignmentRow(updated);
  });

export const endDraftPositionAssignment = async (
  prisma,
  { companyId, versionId, assignmentRowId, actorUserId, endDate: endDateInput },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadDraftPositionAssignmentRow(tx, {
      companyId,
      versionId,
      assignmentRowId,
    });
    assertMutablePositionAssignment(toMutablePositionShape(current));

    const endDate = endDateInput != null ? parseDate(endDateInput) : todayUtc();
    if (endDate < current.startDate) {
      throw createError(
        "تاریخ پایان تصدی نمی‌تواند قبل از تاریخ شروع باشد",
        400,
        "INVALID_POSITION_ASSIGNMENT_DATES",
      );
    }

    const updated = await tx.orgStructureVersionEmployeePositionAssignment.update({
      where: { id: current.id },
      data: { status: "ENDED", endDate, isPrimary: false },
    });

    return mapSnapshotPositionAssignmentRow(updated);
  });

export const createDraftJobAssignment = async (
  prisma,
  { companyId, versionId, employeeId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const employee = await assertLiveEmployeeReadable(tx, { companyId, employeeId });
    await assertSnapshotJobEntity(tx, {
      companyId,
      versionId,
      jobEntityId: input.jobEntityId,
    });

    const { startDate, endDate } = parseSnapshotAssignmentDates(input.startDate, input.endDate);
    validateJobAssignmentDateRange(startDate, endDate);

    await assertNoActiveSnapshotJobConflict(tx, { companyId, versionId, employeeId });

    const isPrimary = input.isPrimary ?? true;
    const status = input.status ?? "ACTIVE";
    if (isPrimary && status === "ACTIVE") {
      await demoteOverlappingPrimarySnapshotJobAssignments(
        tx,
        { companyId, versionId, employeeId },
        { startDate, endDate },
      );
    }

    const created = await tx.orgStructureVersionEmployeeJobAssignment.create({
      data: {
        id: randomUUID(),
        companyId,
        versionId,
        employeeId: employee.employeeId,
        employeeDisplayName: employee.employeeDisplayName,
        employeeCode: employee.employeeCode,
        jobEntityId: input.jobEntityId,
        isPrimary,
        startDate,
        endDate,
        status,
        provenance: "DRAFT_CREATE",
      },
    });

    return mapSnapshotJobAssignmentRow(created);
  });

export const changeDraftJobAssignment = async (
  prisma,
  { companyId, versionId, employeeId, assignmentRowId, actorUserId, input },
) =>
  prisma.$transaction(async (tx) => {
    await requireEditableDraftVersion(tx, { companyId, versionId, actorUserId });
    const current = await loadDraftJobAssignmentRow(tx, {
      companyId,
      versionId,
      assignmentRowId,
    });
    if (current.employeeId !== employeeId) {
      throw createError("انتساب شغل متعلق به این کارمند نیست", 400, "DRAFT_JOB_ASSIGNMENT_EMPLOYEE_MISMATCH");
    }
    assertMutableJobAssignmentForPatch(toMutableJobShape(current));

    const effectiveDate = parseDate(input.effectiveDate);
    await assertSnapshotJobEntity(tx, {
      companyId,
      versionId,
      jobEntityId: input.newJobEntityId,
    });

    await tx.orgStructureVersionEmployeeJobAssignment.update({
      where: { id: current.id },
      data: {
        status: "INACTIVE",
        endDate: effectiveDate < current.startDate ? current.startDate : effectiveDate,
        isPrimary: false,
      },
    });

    const employee = await assertLiveEmployeeReadable(tx, { companyId, employeeId });
    const isPrimary = input.isPrimary ?? true;
    if (isPrimary) {
      await demoteOverlappingPrimarySnapshotJobAssignments(
        tx,
        { companyId, versionId, employeeId },
        { startDate: effectiveDate, endDate: null },
      );
    }

    const created = await tx.orgStructureVersionEmployeeJobAssignment.create({
      data: {
        id: randomUUID(),
        companyId,
        versionId,
        employeeId,
        employeeDisplayName: employee.employeeDisplayName,
        employeeCode: employee.employeeCode,
        jobEntityId: input.newJobEntityId,
        isPrimary,
        startDate: effectiveDate,
        endDate: null,
        status: "ACTIVE",
        provenance: "DRAFT_CREATE",
      },
    });

    return mapSnapshotJobAssignmentRow(created);
  });

export const applyDraftEmployeePlacement = async (
  prisma,
  { companyId, versionId, employeeId, actorUserId, input },
) => {
  const {
    positionEntityId,
    jobEntityId,
    workDepartmentEntityId = null,
    startDate,
    previousPositionEndDate,
  } = input;

  const employeeRows = await listDraftEmployeeAssignments(prisma, {
    companyId,
    versionId,
    employeeId,
    actorUserId,
  });
  const activePosition = employeeRows.positionAssignments.find(
    (row) => row.status === "ACTIVE" && row.isPrimary,
  );
  const activeJob = employeeRows.jobAssignments.find(
    (row) => row.status === "ACTIVE" && row.isPrimary,
  );

  if (!activePosition) {
    await createDraftPositionAssignment(prisma, {
      companyId,
      versionId,
      employeeId,
      actorUserId,
      input: {
        positionEntityId,
        workDepartmentEntityId,
        startDate,
        isPrimary: true,
        assignmentType: "PRIMARY",
      },
    });
  } else if (activePosition.positionEntityId !== positionEntityId) {
    await endDraftPositionAssignment(prisma, {
      companyId,
      versionId,
      assignmentRowId: activePosition.id,
      actorUserId,
      endDate: previousPositionEndDate || startDate,
    });
    await createDraftPositionAssignment(prisma, {
      companyId,
      versionId,
      employeeId,
      actorUserId,
      input: {
        positionEntityId,
        workDepartmentEntityId,
        startDate,
        isPrimary: true,
        assignmentType: "PRIMARY",
      },
    });
  } else {
    await patchDraftPositionAssignment(prisma, {
      companyId,
      versionId,
      assignmentRowId: activePosition.id,
      actorUserId,
      input: {
        workDepartmentEntityId,
        startDate,
      },
    });
  }

  if (!activeJob) {
    await createDraftJobAssignment(prisma, {
      companyId,
      versionId,
      employeeId,
      actorUserId,
      input: { jobEntityId, startDate, isPrimary: true },
    });
  } else if (activeJob.jobEntityId !== jobEntityId) {
    await changeDraftJobAssignment(prisma, {
      companyId,
      versionId,
      employeeId,
      assignmentRowId: activeJob.id,
      actorUserId,
      input: { newJobEntityId: jobEntityId, effectiveDate: startDate },
    });
  }

  return listDraftEmployeeAssignments(prisma, {
    companyId,
    versionId,
    employeeId,
    actorUserId,
  });
};