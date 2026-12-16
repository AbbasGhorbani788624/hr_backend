import { SYSTEM_ROLE_CODES } from "../rbac/permissions.catalog.js";

export const notifyCompanyAdmins = async (
  tx,
  {
    companyId,
    title,
    body,
    notificationType,
    referenceType,
    referenceId,
  },
) => {
  const adminRoles = await tx.userCompanyRole.findMany({
    where: {
      companyId,
      role: {
        is: { code: SYSTEM_ROLE_CODES.COMPANY_ADMIN, companyId: null },
      },
    },
    select: { userId: true },
  });

  for (const { userId } of adminRoles) {
    await tx.notification.create({
      data: {
        companyId,
        userId,
        title,
        body,
        notificationType,
        referenceType,
        referenceId,
      },
    });
  }

  return adminRoles.length;
};