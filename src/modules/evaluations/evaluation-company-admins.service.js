import { SYSTEM_ROLE_CODES } from "../rbac/permissions.catalog.js";

export const listCompanyAdminEmployees = async (prisma, companyId) => {
  const employees = await prisma.employee.findMany({
    where: {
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
    },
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