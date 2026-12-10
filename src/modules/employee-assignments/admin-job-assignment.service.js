import { createError } from "../../errors/error.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import { assertOrganizationPermission } from "../rbac/organization.authorization.js";
import { parseDate } from "../../utils/dates.js";
import { normalizeNullableText } from "../../utils/text.js";
import { demoteOverlappingPrimaryJobAssignments } from "./assignment-primary.js";
import {
  assertMutableJobAssignmentForPatch,
  normalizeJobAssignmentState,
  todayUtc,
  validateJobAssignmentDateRange,
} from "./job-assignment.rules.js";
import { hasOwn } from "../../utils/object.js";
import {
  applyEmployeeJobChange,
  findActiveJobAssignmentWithDifferentJob,
} from "./job-change.service.js";

const jobProficiencyLevels = ["BEGINNER", "BASIC", "INTERMEDIATE", "ADVANCED", "EXPERT"];

const assignmentSelect = {
  id: true,
  companyId: true,
  employeeId: true,
  jobId: true,
  isPrimary: true,
  proficiencyLevel: true,
  startDate: true,
  endDate: true,
  status: true,
  description: true,
  job: { select: { id: true, title: true, code: true } },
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

const ensureActiveJob = async (tx, companyId, jobId) => {
  const job = await tx.job.findFirst({
    where: { id: jobId, companyId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!job) {
    throw createError("شغل انتخاب‌شده پیدا نشد یا فعال نیست", 400, "INVALID_JOB");
  }
  return job;
};

const mapJobRow = (row) => ({
  ...row,
  startDate: row.startDate instanceof Date ? row.startDate.toISOString().slice(0, 10) : row.startDate,
  endDate: row.endDate
    ? row.endDate instanceof Date
      ? row.endDate.toISOString().slice(0, 10)
      : row.endDate
    : null,
});

const jobSelectForUpdate = {
  id: true,
  companyId: true,
  employeeId: true,
  jobId: true,
  isPrimary: true,
  proficiencyLevel: true,
  startDate: true,
  endDate: true,
  status: true,
  description: true,
};

const lockJobAssignment = async (tx, { companyId, employeeId, assignmentId }) => {
  await assertEmployeeInCompany(tx, companyId, employeeId);

  await tx.$queryRaw`
    SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE
  `;

  const current = await tx.employeeJobAssignment.findFirst({
    where: { id: assignmentId, companyId, employeeId },
    select: jobSelectForUpdate,
  });

  if (!current) {
    throw createError("سابقه شغلی پیدا نشد", 404, "JOB_ASSIGNMENT_NOT_FOUND");
  }

  return current;
};

const handleDatabaseError = (error) => {
  if (error?.code === "P2002" || error?.code === "P2004") {
    throw createError("سابقه شغلی با محدودیت هم‌پوشانی سازگار نیست", 409, "JOB_ASSIGNMENT_CONFLICT");
  }
  if (error?.code === "P2003") {
    throw createError("ارجاع نامعتبر است", 400, "INVALID_JOB_ASSIGNMENT_REFERENCE");
  }
  throw error;
};

export const listAdminJobAssignments = async (
  prisma,
  { userId, companyId, employeeId },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_READ,
  );
  await assertEmployeeInCompany(prisma, companyId, employeeId);

  const rows = await prisma.employeeJobAssignment.findMany({
    where: { companyId, employeeId },
    orderBy: [{ startDate: "desc" }, { id: "asc" }],
    select: assignmentSelect,
  });

  return rows.map(mapJobRow);
};

export const createAdminJobAssignment = async (
  prisma,
  { userId, companyId, employeeId, input, ipAddress = null },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );

  const startDate = parseDate(input.startDate);
  const endDate = input.endDate != null ? parseDate(input.endDate) : null;
  validateJobAssignmentDateRange(startDate, endDate);

  if (input.proficiencyLevel && !jobProficiencyLevels.includes(input.proficiencyLevel)) {
    throw createError("سطح مهارت نامعتبر است", 400, "INVALID_PROFICIENCY_LEVEL");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      await assertEmployeeInCompany(tx, companyId, employeeId);
      await tx.$queryRaw`
        SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE
      `;

      const conflictingActive = await findActiveJobAssignmentWithDifferentJob(
        tx,
        companyId,
        employeeId,
        input.jobId,
      );
      if (conflictingActive) {
        throw createError(
          "کارمند هم‌اکنون سابقه شغلی فعال دیگری دارد؛ برای تغییر شغل از مسیر تغییر شغل استفاده کنید",
          409,
          "JOB_ASSIGNMENT_USE_CHANGE_ENDPOINT",
        );
      }

      const job = await ensureActiveJob(tx, companyId, input.jobId);
      const isPrimary = input.isPrimary ?? false;
      const status = input.status ?? "ACTIVE";

      if (isPrimary && status === "ACTIVE") {
        await demoteOverlappingPrimaryJobAssignments(
          tx,
          { companyId, employeeId },
          { startDate, endDate },
        );
      }

      const created = await tx.employeeJobAssignment.create({
        data: {
          companyId,
          employeeId,
          jobId: job.id,
          isPrimary,
          proficiencyLevel: input.proficiencyLevel ?? null,
          startDate,
          endDate,
          status,
          description: normalizeNullableText(input.description),
        },
        select: assignmentSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_JOB_ASSIGNMENT_CREATED",
          entityType: "EMPLOYEE_JOB_ASSIGNMENT",
          entityId: created.id,
          newValues: {
            employeeId,
            jobId: job.id,
            isPrimary,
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

export const patchAdminJobAssignment = async (
  prisma,
  { userId, companyId, employeeId, assignmentId, input, ipAddress = null },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );

  if (input.proficiencyLevel && !jobProficiencyLevels.includes(input.proficiencyLevel)) {
    throw createError("سطح مهارت نامعتبر است", 400, "INVALID_PROFICIENCY_LEVEL");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await lockJobAssignment(tx, {
        companyId,
        employeeId,
        assignmentId,
      });
      assertMutableJobAssignmentForPatch(current);

      if (hasOwn(input, "jobId") && input.jobId !== current.jobId) {
        throw createError(
          "تغییر شغل از طریق ویرایش سابقه مجاز نیست",
          409,
          "JOB_ASSIGNMENT_JOB_CHANGE_NOT_ALLOWED",
        );
      }

      if (input.status === "INACTIVE") {
        throw createError(
          "برای پایان سابقه شغلی از مسیر end استفاده کنید",
          400,
          "USE_JOB_ASSIGNMENT_END_ENDPOINT",
        );
      }

      const state = normalizeJobAssignmentState(input, current);

      if (state.isPrimary && state.status === "ACTIVE") {
        await demoteOverlappingPrimaryJobAssignments(
          tx,
          { companyId, employeeId },
          state,
          current.id,
        );
      }

      const updated = await tx.employeeJobAssignment.update({
        where: { id: current.id },
        data: {
          ...state,
          ...(hasOwn(input, "proficiencyLevel")
            ? { proficiencyLevel: input.proficiencyLevel }
            : {}),
          ...(hasOwn(input, "description")
            ? { description: normalizeNullableText(input.description) }
            : {}),
        },
        select: assignmentSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_JOB_ASSIGNMENT_UPDATED",
          entityType: "EMPLOYEE_JOB_ASSIGNMENT",
          entityId: current.id,
          oldValues: {
            isPrimary: current.isPrimary,
            startDate: current.startDate,
            endDate: current.endDate,
            status: current.status,
            proficiencyLevel: current.proficiencyLevel,
          },
          newValues: {
            isPrimary: updated.isPrimary,
            status: updated.status,
            proficiencyLevel: updated.proficiencyLevel,
          },
          ipAddress,
        },
      });

      return mapJobRow(updated);
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const changeAdminJobAssignment = async (
  prisma,
  {
    userId,
    companyId,
    employeeId,
    assignmentId,
    input,
    ipAddress = null,
  },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );

  if (
    input.proficiencyLevel &&
    !jobProficiencyLevels.includes(input.proficiencyLevel)
  ) {
    throw createError("سطح مهارت نامعتبر است", 400, "INVALID_PROFICIENCY_LEVEL");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      await assertEmployeeInCompany(tx, companyId, employeeId);
      await tx.$queryRaw`
        SELECT id FROM employees WHERE id = ${employeeId}::uuid FOR UPDATE
      `;

      const changeResult = await applyEmployeeJobChange(tx, {
        companyId,
        employeeId,
        assignmentId,
        newJobId: input.newJobId,
        effectiveDate: input.effectiveDate,
        isPrimary: input.isPrimary ?? false,
        proficiencyLevel: input.proficiencyLevel ?? null,
        description: input.description,
      });

      const [previousAssignment, newAssignment] = await Promise.all([
        tx.employeeJobAssignment.findFirst({
          where: {
            id: changeResult.previousAssignmentId,
            companyId,
            employeeId,
          },
          select: assignmentSelect,
        }),
        tx.employeeJobAssignment.findFirst({
          where: {
            id: changeResult.newAssignmentId,
            companyId,
            employeeId,
          },
          select: assignmentSelect,
        }),
      ]);

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_JOB_ASSIGNMENT_CHANGED",
          entityType: "EMPLOYEE_JOB_ASSIGNMENT",
          entityId: changeResult.newAssignmentId,
          oldValues: {
            previousAssignmentId: changeResult.previousAssignmentId,
            employeeId,
          },
          newValues: {
            newAssignmentId: changeResult.newAssignmentId,
            jobId: input.newJobId,
            effectiveDate: input.effectiveDate,
          },
          ipAddress,
        },
      });

      if (!previousAssignment || !newAssignment) {
        throw createError(
          "تغییر شغل ثبت شد اما بازیابی سوابق ناموفق بود",
          500,
          "JOB_CHANGE_ASSIGNMENT_NOT_FOUND",
        );
      }

      return {
        previousAssignment: mapJobRow(previousAssignment),
        assignment: mapJobRow(newAssignment),
      };
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export const endAdminJobAssignment = async (
  prisma,
  { userId, companyId, employeeId, assignmentId, input = {}, ipAddress = null },
) => {
  await assertOrganizationPermission(
    prisma,
    userId,
    companyId,
    PERMISSIONS.EMPLOYEES_WRITE,
  );

  try {
    return await prisma.$transaction(async (tx) => {
      const current = await lockJobAssignment(tx, {
        companyId,
        employeeId,
        assignmentId,
      });

      if (current.status === "INACTIVE") {
        throw createError(
          "این سابقه شغلی قبلاً پایان یافته است",
          409,
          "JOB_ASSIGNMENT_ALREADY_ENDED",
        );
      }

      const endDate =
        input.endDate != null ? parseDate(input.endDate) : todayUtc();
      validateJobAssignmentDateRange(current.startDate, endDate);

      const updated = await tx.employeeJobAssignment.update({
        where: { id: current.id },
        data: {
          status: "INACTIVE",
          isPrimary: false,
          endDate,
        },
        select: assignmentSelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId,
          action: "EMPLOYEE_JOB_ASSIGNMENT_ENDED",
          entityType: "EMPLOYEE_JOB_ASSIGNMENT",
          entityId: current.id,
          oldValues: {
            status: current.status,
            isPrimary: current.isPrimary,
            endDate: current.endDate,
          },
          newValues: {
            status: "INACTIVE",
            endDate: endDate.toISOString().slice(0, 10),
          },
          ipAddress,
        },
      });

      return mapJobRow(updated);
    });
  } catch (error) {
    handleDatabaseError(error);
  }
};

export { jobProficiencyLevels };