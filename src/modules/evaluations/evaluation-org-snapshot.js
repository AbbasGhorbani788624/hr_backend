import { buildEmployeeOrgContext } from "../org-structure/employee-org-context.service.js";

export const buildAssignmentOrgSnapshot = async (prisma, { companyId, employeeId, asOfDate }) => {
  const context = await buildEmployeeOrgContext(prisma, {
    companyId,
    employeeId,
    asOfDate,
  });

  return {
    capturedAt: new Date().toISOString(),
    employeeId,
    ...context,
  };
};