import { SYSTEM_ROLE_CODES } from "../rbac/permissions.catalog.js";
import { createDedupedNotification } from "./evaluation-notification-dedupe.service.js";

export const notifyCompanyAdmins = async (
  tx,
  {
    companyId,
    title,
    body,
    notificationType,
    referenceType,
    referenceId,
    dedupeKey = null,
    actorUserId: _actorUserId = null,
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

  let sent = 0;
  for (const { userId } of adminRoles) {
    if (dedupeKey) {
      const key = `${dedupeKey}:admin:${userId}`;
      const result = await createDedupedNotification(tx, {
        companyId,
        userId,
        dedupeKey: key,
        title,
        body,
        notificationType,
        referenceType,
        referenceId,
      });
      if (result.created) {
        sent += 1;
      }
    } else {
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
      sent += 1;
    }
  }

  return sent;
};