import { createError } from "../../errors/error.js";
import { assertValidWorkDepartment } from "../departments/department.validation.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { parseDate } from "../../utils/dates.js";
import { demoteOverlappingPrimaryPositionAssignments } from "./assignment-primary.js";
import {
  assertMutablePositionAssignment,
  normalizePositionAssignmentState,
  todayUtc,
  validatePositionAssignmentDateRange,
} from "./position-assignment.rules.js";
import { hasOwn } from "../../utils/object.js";

const assignmentSelect = {
  id: true,
  companyId: true,
  employeeId: true,
  positionId: true,
  workDepartmentId: true,
  assignmentType: true,
  isPrimary: true,
  startDate: true,
  endDate: true,
  allocationPercentage: true,
  status: true,
  deletedAt: true,
  position: {
    select: { id: true, title: true, positionCode: true, departmentId: true },
  },
  workDepartment: {
    select: { id: true, name: true, code: true },
  },
};

const assertEmployeeInCompany = async (tx, companyId, employeeId) => {
  const employee = await tx.employee.findFirst({
    where: { id: employeeId, companyId, company: { isActive: true } },
    select: { id: true },
  });
  if (!employee) {
    throw createError("کارمند در این شرکت پیدا نشد", 404, "EMPLOYEE_NOT_FOUND");
  }
};

const mapPositionRow = (row) => ({
  ...row,
  startDate: row.startDate instanceof Date ? row.startDate.toISOString().slice(0, 10) : row.startDate,
  endDate: row.endDate
    ? row.endDate instanceof Date
      ? row.endDate.toISOString().slice(0, 10)
      : row.endDate
    : null,
  allocationPercentage: row.allocationPercentage?.toString?.() ?? row.allocationPercentage,
});

const positionSelectForUpdate = {
  id: true,
  companyId: true,
  employeeId: true,
  positionId: true,
  workDepartmentId: true,
  assignmentType: true,
  isPrimary: true,
  startDate: true,
  endDate: true,
  allocationPercentage: true,
  status: true,
  deletedAt: true,
};

const lockPositionAssignment = async (
  tx,
  { companyId, employeeId, assignmentId },
) => {
  await assertEmployeeInCompany(tx, companyId, employeeId);

  await tx.$queryRaw`
    SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE
  `;

  const current = await tx.employeePositionAssignment.findFirst({
    where: { id: assignmentId, companyId, employeeId },
    select: positionSelectForUpdate,
  });

  if (!current) {
    throw createError("انتساب پست پیدا نشد", 404, "POSITION_ASSIGNMENT_NOT_FOUND");
  }

  return current;
};

const handleDatabaseError = (error) => {
  if (error?.code === "P2002" || error?.code === "P2004") {
    throw createError(
      "انتساب با محدودیت هم‌پوشانی یا یکتایی سازگار نیست",
      409,
      "POSITION_ASSIGNMENT_CONFLICT",
    );
  }
  if (error?.code === "P2003") {
    throw createError("ارجاع نامعتبر است", 400, "INVALID_POSITION_ASSIGNMENT_REFERENCE");
  }
  throw error;
};

export const listAdminPositionAssignments = async (
  prisma,
  { userId, companyId, employeeId },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_READ,
  );
  await assertEmployeeInCompany(prisma, companyId, employeeId);

  const rows = await prisma.employeePositionAssignment.findMany({
    where: { companyId, employeeId, deletedAt: null },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    select: assignmentSelect,
  });

  return rows.map(mapPositionRow);
};

export const createAdminPositionAssignment = async (
  prisma,
  { userId, companyId, employeeId, input, ipAddress = null },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
  );

  const startDate = parseDate(input.startDate);
  const endDate = input.endDate != null ? parseDate(input.endDate) : null;
  validatePositionAssignmentDateRange(startDate, endDate);

  try {
    return await prisma.$transaction(async (tx) => {
      await assertEmployeeInCompany(tx, companyId, employeeId);
      await tx.$queryRaw`
        SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE
      `;

      const positions = await tx.$queryRaw`
        SELECT id FROM positions
        WHERE id = ${input.positionId}::uuid
          AND company_id = ${companyId}::uuid
          AND status = 'ACTIVE'::"ActiveStatus"
        FOR UPDATE
      `;
      if (!positions[0]) {
        throw createError("پست انتخاب‌شده پیدا نشد یا فعال نیست", 400, "INVALID_POSITION");
      }

      const conflictingActive = await tx.employeePositionAssignment.findFirst({
        where: {
          companyId,
          employeeId,
          status: "ACTIVE",
          deletedAt: null,
        },
        select: { id: true },
      });
      if (conflictingActive) {
        throw createError(
          "کارمند هم‌اکنون پست فعال دارد؛ برای تغییر پست از مسیر «تغییر پست» استفاده کنید",
          409,
          "POSITION_ASSIGNMENT_USE_CHANGE_ENDPOINT",
        );
      }

      const isPrimary = input.isPrimary ?? false;
      if (isPrimary) {
        await demoteOverlappingPrimaryPositionAssignments(
          tx,
          { companyId, employeeId },
          { startDate, endDate },
        );
      }

      let workDepartmentId = null;
      if (input.workDepartmentId != null) {
        await assertValidWorkDepartment(tx, companyId, input.workDepartmentId);
        workDepartmentId = input.workDepartmentId;
      }

      const created = await tx.employeePositionAssignment.create({
        data: {
          companyId,
          employeeId,
          positionId: input.positionId,
          assignmentType: input.assignmentType ?? "PRIMARY",
          isPrimary,
          startDate,
          endDate,
          allocationPercentage: input.allocationPercentage ?? null,
          workDepartmentId,
          status: "ACTIVE",
        },
        select: assignmentSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_POSITION_ASSIGNMENT_CREATED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: created.id,
          newValues: {
            employeeId,
            positionId: input.positionId,
            isPrimary,
            workDepartmentId,
            startDate: startDate.toISOString().slice(0, 10),
          },
          ipAddress,
        },
      });

      return created;
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const patchAdminPositionAssignment = async (
  prisma,
  { userId, companyId, employeeId, assignmentId, input, ipAddress = null },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
  );

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await lockPositionAssignment(tx, {
        companyId,
        employeeId,
        assignmentId,
      });
      assertMutablePositionAssignment(current);

      if (input.status === "ENDED") {
        throw createError(
          "برای پایان تصدی از مسیر end استفاده کنید",
          400,
          "USE_POSITION_ASSIGNMENT_END_ENDPOINT",
        );
      }

      const state = normalizePositionAssignmentState(input, current);

      if (state.isPrimary) {
        await demoteOverlappingPrimaryPositionAssignments(
          tx,
          { companyId, employeeId },
          state,
          current.id,
        );
      }

      let workDepartmentPatch = {};
      if (hasOwn(input, "workDepartmentId")) {
        if (input.workDepartmentId != null) {
          await assertValidWorkDepartment(tx, companyId, input.workDepartmentId);
        }
        workDepartmentPatch = { workDepartmentId: input.workDepartmentId ?? null };
      }

      const updated = await tx.employeePositionAssignment.update({
        where: { id: current.id },
        data: {
          assignmentType: input.assignmentType ?? current.assignmentType,
          ...state,
          allocationPercentage: hasOwn(input, "allocationPercentage")
            ? input.allocationPercentage
            : current.allocationPercentage,
          ...workDepartmentPatch,
        },
        select: assignmentSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_POSITION_ASSIGNMENT_UPDATED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: current.id,
          oldValues: {
            assignmentType: current.assignmentType,
            isPrimary: current.isPrimary,
            startDate: current.startDate,
            endDate: current.endDate,
            status: current.status,
            workDepartmentId: current.workDepartmentId,
          },
          newValues: {
            assignmentType: updated.assignmentType,
            isPrimary: updated.isPrimary,
            status: updated.status,
            workDepartmentId: updated.workDepartmentId,
          },
          ipAddress,
        },
      });

      return mapPositionRow(updated);
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const endAdminPositionAssignment = async (
  prisma,
  { userId, companyId, employeeId, assignmentId, input = {}, ipAddress = null },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
  );

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await lockPositionAssignment(tx, {
        companyId,
        employeeId,
        assignmentId,
      });
      assertMutablePositionAssignment(current);

      if (current.status === "ENDED") {
        throw createError(
          "این انتساب قبلاً خاتمه یافته است",
          409,
          "POSITION_ASSIGNMENT_ALREADY_ENDED",
        );
      }

      const endDate =
        input.endDate != null ? parseDate(input.endDate) : todayUtc();
      validatePositionAssignmentDateRange(current.startDate, endDate);

      const updated = await tx.employeePositionAssignment.update({
        where: { id: current.id },
        data: {
          status: "ENDED",
          isPrimary: false,
          endDate,
        },
        select: assignmentSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_POSITION_ASSIGNMENT_ENDED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: current.id,
          oldValues: {
            status: current.status,
            isPrimary: current.isPrimary,
            endDate: current.endDate,
          },
          newValues: {
            status: "ENDED",
            endDate: endDate.toISOString().slice(0, 10),
          },
          ipAddress,
        },
      });

      return mapPositionRow(updated);
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};