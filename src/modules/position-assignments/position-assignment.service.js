import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { assertValidWorkDepartment } from "../departments/department.validation.js";
import { resolveWorkDepartmentId } from "../departments/work-department.js";

const assignmentSelect = {
  id: true,
  companyId: true,
  employeeId: true,
  positionId: true,
  isPrimary: true,
  startDate: true,
  status: true,
  cancellationReason: true,
  cancelledAt: true,
  cancelledById: true,
  deletionReason: true,
  deletedAt: true,
  deletedById: true,
  workDepartmentId: true,
  position: {
    select: {
      id: true,
      positionCode: true,
      title: true,
      departmentId: true,
    },
  },
};

const dateOnly = (value) =>
  value instanceof Date ? value.toISOString().slice(0, 10) : value;

const todayUtc = () => new Date().toISOString().slice(0, 10);

const raiseAssignmentStateError = (assignment) => {
  if (assignment.deletedAt) {
    throw createError(
      "انتساب حذف‌شده قابل ویرایش یا تغییر وضعیت نیست",
      409,
      "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
    );
  }

  if (assignment.status === "CANCELLED") {
    throw createError(
      "انتساب لغوشده قابل اصلاح یا لغو مجدد نیست",
      409,
      "CANCELLED_POSITION_ASSIGNMENT_IMMUTABLE",
    );
  }

  if (assignment.status === "ENDED") {
    throw createError(
      "انتساب پایان‌یافته قابل اصلاح یا لغو نیست؛ سوابق تاریخی باید حفظ شوند",
      409,
      "ENDED_POSITION_ASSIGNMENT_IMMUTABLE",
    );
  }
};

const lockAssignmentForOperation = async (
  tx,
  userId,
  companyId,
  assignmentId,
) => {
  await assertOrganizationPermission(
    tx,
    userId,
    companyId,
    PERMISSIONS.POSITION_ASSIGNMENTS_WRITE,
  );

  const initial = await tx.employeePositionAssignment.findFirst({
    where: {
      id: assignmentId,
      companyId,
    },
    select: {
      id: true,
      employeeId: true,
    },
  });

  if (!initial) {
    throw createError(
      "انتساب پست در این شرکت پیدا نشد",
      404,
      "POSITION_ASSIGNMENT_NOT_FOUND",
    );
  }

  await tx.$queryRaw`
    SELECT id
    FROM employees
    WHERE id = ${initial.employeeId}::uuid
      AND company_id = ${companyId}::uuid
    FOR UPDATE
  `;

  await tx.$queryRaw`
    SELECT id
    FROM employee_position_assignments
    WHERE id = ${assignmentId}::uuid
      AND company_id = ${companyId}::uuid
    FOR UPDATE
  `;

  const assignment = await tx.employeePositionAssignment.findFirst({
    where: {
      id: assignmentId,
      companyId,
      employeeId: initial.employeeId,
    },
    select: assignmentSelect,
  });

  if (!assignment) {
    throw createError(
      "انتساب پست در این شرکت پیدا نشد",
      404,
      "POSITION_ASSIGNMENT_NOT_FOUND",
    );
  }

  return assignment;
};

const countOperationalDependencies = async (tx, assignmentId) => {
  const [
    profileSections,
    performanceGoals,
    performanceEvaluations,
    competencyAssessments,
    evaluationAssignments,
  ] = await Promise.all([
    tx.profileSection.count({
      where: {
        positionAssignmentId: assignmentId,
        OR: [
          { description: { not: null } },
          { completionPercent: { gt: 0 } },
          { aiStatus: { not: "PENDING" } },
          { performanceEntries: { some: {} } },
          { competencyEntries: { some: {} } },
        ],
      },
    }),
    tx.performanceGoal.count({
      where: { positionAssignmentId: assignmentId },
    }),
    tx.performanceEvaluation.count({
      where: { positionAssignmentId: assignmentId },
    }),
    tx.competencyAssessment.count({
      where: { positionAssignmentId: assignmentId },
    }),
    tx.evaluationAssignment.count({
      where: {
        OR: [
          { evaluatorPositionAssignmentId: assignmentId },
          { evaluateePositionAssignmentId: assignmentId },
        ],
      },
    }),
  ]);

  return {
    profileSections,
    performanceGoals,
    performanceEvaluations,
    competencyAssessments,
    evaluationAssignments,
  };
};

const assertNoOperationalDependencies = async (
  tx,
  assignmentId,
  { operation = "change" } = {},
) => {
  const dependencies = await countOperationalDependencies(tx, assignmentId);
  const attachedRecords = Object.entries(dependencies)
    .filter(([, count]) => count > 0)
    .map(([name]) => name);

  if (attachedRecords.length > 0) {
    const isDelete = operation === "delete";
    throw createError(
      isDelete
        ? "این انتساب دارای سوابق عملکرد یا شایستگی است؛ حذف از فهرست مجاز نیست. برای پایان فعالیت از گزینه «پایان فعالیت در این پست» استفاده کنید."
        : "این انتساب دارای اطلاعات یا ارزیابی وابسته است؛ برای حفظ تاریخچه، انتساب جدید ایجاد کنید",
      409,
      isDelete
        ? "POSITION_ASSIGNMENT_DELETE_BLOCKED_BY_HISTORY"
        : "POSITION_ASSIGNMENT_HAS_OPERATIONAL_HISTORY",
      { dependencies: attachedRecords },
    );
  }
};

const handleDatabaseError = (error) => {
  if (error?.code === "P2003") {
    throw createError(
      "پست یا کاربر انتخاب‌شده معتبر نیست",
      400,
      "INVALID_POSITION_ASSIGNMENT_REFERENCE",
    );
  }

  if (error?.code === "P2004") {
    throw createError(
      "اصلاح با ظرفیت یا محدودیت هم‌پوشانی پست سازگار نیست",
      409,
      "POSITION_ASSIGNMENT_CONFLICT",
    );
  }

  if (error?.code === "P2025") {
    throw createError(
      "انتساب یا پست انتخاب‌شده پیدا نشد",
      404,
      "POSITION_ASSIGNMENT_NOT_FOUND",
    );
  }

  if (error?.code === "P2034") {
    throw createError(
      "انتساب هم‌زمان تغییر کرده است؛ دوباره تلاش کنید",
      409,
      "POSITION_ASSIGNMENT_TRANSACTION_CONFLICT",
    );
  }

  throw error;
};

export const correctPositionAssignment = async (
  fastify,
  { userId, companyId, assignmentId, positionId, reason, ipAddress },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const assignment = await lockAssignmentForOperation(
        tx,
        userId,
        companyId,
        assignmentId,
      );
      raiseAssignmentStateError(assignment);

      const nextPosition = await tx.position.findFirst({
        where: {
          id: positionId,
          companyId,
        },
        select: {
          id: true,
          positionCode: true,
          title: true,
        },
      });

      if (!nextPosition) {
        throw createError(
          "پست انتخاب‌شده معتبر نیست یا متعلق به شرکت شما نیست",
          400,
          "INVALID_POSITION",
        );
      }

      if (assignment.positionId === nextPosition.id) {
        throw createError(
          "پست انتخاب‌شده با پست فعلی یکسان است",
          409,
          "POSITION_ASSIGNMENT_UNCHANGED",
        );
      }

      await assertNoOperationalDependencies(tx, assignment.id);

      await tx.employeePositionAssignment.update({
        where: { id: assignment.id },
        data: { positionId: nextPosition.id },
      });

      const history = await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "POSITION_ASSIGNMENT_CORRECTED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: assignment.id,
          oldValues: {
            positionId: assignment.position.id,
            positionCode: assignment.position.positionCode,
            positionTitle: assignment.position.title,
          },
          newValues: {
            positionId: nextPosition.id,
            positionCode: nextPosition.positionCode,
            positionTitle: nextPosition.title,
            reason,
          },
          ipAddress,
        },
        select: {
          id: true,
          createdAt: true,
        },
      });

      return {
        assignmentId: assignment.id,
        previousPosition: assignment.position,
        position: nextPosition,
        reason,
        changedById: userId,
        changedAt: history.createdAt,
      };
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const cancelPositionAssignment = async (
  fastify,
  { userId, companyId, assignmentId, reason, ipAddress },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const assignment = await lockAssignmentForOperation(
        tx,
        userId,
        companyId,
        assignmentId,
      );
      raiseAssignmentStateError(assignment);

      if (dateOnly(assignment.startDate) <= todayUtc()) {
        throw createError(
          "این انتساب شروع شده است؛ برای پایان آن از وضعیت «خاتمه‌یافته» استفاده کنید",
          409,
          "POSITION_ASSIGNMENT_ALREADY_STARTED",
        );
      }

      await assertNoOperationalDependencies(tx, assignment.id);

      const cancelledAt = new Date();
      await tx.employeePositionAssignment.update({
        where: { id: assignment.id },
        data: {
          status: "CANCELLED",
          isPrimary: false,
          cancellationReason: reason,
          cancelledAt,
          cancelledById: userId,
        },
      });

      const history = await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "POSITION_ASSIGNMENT_CANCELLED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: assignment.id,
          oldValues: {
            status: assignment.status,
            positionId: assignment.position.id,
            positionCode: assignment.position.positionCode,
            positionTitle: assignment.position.title,
          },
          newValues: {
            status: "CANCELLED",
            reason,
            cancelledAt: cancelledAt.toISOString(),
          },
          ipAddress,
        },
        select: {
          id: true,
          createdAt: true,
        },
      });

      return {
        assignmentId: assignment.id,
        status: "CANCELLED",
        position: assignment.position,
        reason,
        cancelledById: userId,
        cancelledAt: cancelledAt.toISOString(),
        historyId: history.id,
        historyCreatedAt: history.createdAt,
      };
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const patchAssignmentWorkDepartment = async (
  fastify,
  { userId, companyId, assignmentId, workDepartmentId, ipAddress },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const assignment = await lockAssignmentForOperation(
        tx,
        userId,
        companyId,
        assignmentId,
      );
      raiseAssignmentStateError(assignment);

      const normalizedWorkDept =
        workDepartmentId == null
          ? null
          : await assertValidWorkDepartment(tx, companyId, workDepartmentId);

      if (assignment.workDepartmentId === normalizedWorkDept) {
        throw createError(
          "واحد سازمانی انتخاب‌شده با مقدار فعلی یکسان است",
          409,
          "POSITION_ASSIGNMENT_WORK_DEPARTMENT_UNCHANGED",
        );
      }

      await tx.employeePositionAssignment.update({
        where: { id: assignment.id },
        data: { workDepartmentId: normalizedWorkDept },
      });

      const effectiveWorkDepartmentId = resolveWorkDepartmentId(
        { workDepartmentId: normalizedWorkDept },
        assignment.position,
      );

      const history = await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "POSITION_ASSIGNMENT_WORK_DEPARTMENT_UPDATED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: assignment.id,
          oldValues: {
            workDepartmentId: assignment.workDepartmentId,
          },
          newValues: {
            workDepartmentId: normalizedWorkDept,
            effectiveWorkDepartmentId,
          },
          ipAddress,
        },
        select: { id: true, createdAt: true },
      });

      return {
        assignmentId: assignment.id,
        workDepartmentId: normalizedWorkDept,
        effectiveWorkDepartmentId,
        changedById: userId,
        changedAt: history.createdAt,
      };
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const deletePositionAssignment = async (
  fastify,
  { userId, companyId, assignmentId, reason, ipAddress },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const assignment = await lockAssignmentForOperation(
        tx,
        userId,
        companyId,
        assignmentId,
      );
      if (assignment.deletedAt) {
        throw createError(
          "این انتساب قبلاً حذف شده است",
          409,
          "DELETED_POSITION_ASSIGNMENT_IMMUTABLE",
        );
      }

      await assertNoOperationalDependencies(tx, assignment.id, {
        operation: "delete",
      });

      const deletedAt = new Date();
      await tx.employeePositionAssignment.update({
        where: { id: assignment.id },
        data: {
          isPrimary: false,
          deletionReason: reason,
          deletedAt,
          deletedById: userId,
        },
      });

      const history = await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "POSITION_ASSIGNMENT_DELETED",
          entityType: "EMPLOYEE_POSITION_ASSIGNMENT",
          entityId: assignment.id,
          oldValues: {
            status: assignment.status,
            positionId: assignment.position.id,
            positionCode: assignment.position.positionCode,
            positionTitle: assignment.position.title,
            isPrimary: assignment.isPrimary,
          },
          newValues: {
            status: assignment.status,
            deleted: true,
            reason,
            deletedAt: deletedAt.toISOString(),
          },
          ipAddress,
        },
        select: {
          id: true,
          createdAt: true,
        },
      });

      return {
        assignmentId: assignment.id,
        deleted: true,
        reason,
        deletedById: userId,
        deletedAt: deletedAt.toISOString(),
        historyId: history.id,
        historyCreatedAt: history.createdAt,
      };
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};
