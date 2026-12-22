import { createError } from "../../errors/error.js";
import { SYSTEM_ROLE_CODES } from "../rbac/permissions.catalog.js";

const companyAdminEmployeeWhere = (companyId) => ({
  companyId,
  employmentStatus: "ACTIVE",
  person: {
    user: {
      companyRoles: {
        some: {
          companyId,
          role: {
            is: {
              code: SYSTEM_ROLE_CODES.COMPANY_ADMIN,
              companyId: null,
            },
          },
        },
      },
    },
  },
});

export const listCompanyAdminEmployeeIds = async (prisma, companyId) => {
  const employees = await prisma.employee.findMany({
    where: companyAdminEmployeeWhere(companyId),
    select: { id: true },
  });
  return new Set(employees.map((employee) => employee.id));
};

export const excludeCompanyAdminEvaluateeIds = async (
  prisma,
  companyId,
  employeeIds,
) => {
  if (!employeeIds?.length) {
    return [];
  }
  const adminIds = await listCompanyAdminEmployeeIds(prisma, companyId);
  return employeeIds.filter((id) => !adminIds.has(id));
};

export const assertTopDownEvaluateeIsNotCompanyAdmin = async (
  prisma,
  companyId,
  evaluateeEmployeeId,
) => {
  const adminIds = await listCompanyAdminEmployeeIds(prisma, companyId);
  if (adminIds.has(evaluateeEmployeeId)) {
    throw createError(
      "مدیرعامل در ارزیابی بالا به پایین به‌عنوان ارزیابی‌شونده شرکت نمی‌کند",
      422,
      "COMPANY_ADMIN_NOT_TOP_DOWN_EVALUATEE",
    );
  }
};

export const assertTopDownEvaluateesRemain = (evaluateeIds) => {
  if (!evaluateeIds?.length) {
    throw createError(
      "مدیرعامل در ارزیابی بالا به پایین ارزیابی‌شونده نیست و فرد دیگری در انتخاب نیست",
      422,
      "NO_ELIGIBLE_EVALUATEES",
    );
  }
};

export const listCompanyAdminEmployees = async (prisma, companyId) => {
  const employees = await prisma.employee.findMany({
    where: companyAdminEmployeeWhere(companyId),
    select: {
      id: true,
      employeeCode: true,
      employmentStatus: true,
      person: {
        select: {
          firstName: true,
          lastName: true,
        },
      },
    },
    orderBy: [{ person: { lastName: "asc" } }, { person: { firstName: "asc" } }],
  });

  return employees.map((employee) => ({
    id: employee.id,
    employeeCode: employee.employeeCode,
    employmentStatus: employee.employmentStatus,
    person: {
      firstName: employee.person.firstName,
      lastName: employee.person.lastName,
    },
    orgContext: {
      workDepartmentName: null,
      positionTitle: "مدیر شرکت",
      directManagerEmployeeId: null,
      directManagerName: null,
      directManagerReason: null,
    },
  }));
};