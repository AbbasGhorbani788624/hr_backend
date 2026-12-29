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
    dedupeKey,
    actorUserId: _actorUserId = null,
  },
) => {
  if (!dedupeKey) {
    return { sentCount: 0, deduplicatedCount: 0 };
  }

  const adminRoles = await tx.userCompanyRole.findMany({
    where: {
      companyId,
      role: {
        is: { code: SYSTEM_ROLE_CODES.COMPANY_ADMIN, companyId: null },
      },
    },
    select: { userId: true },
  });

  let sentCount = 0;
  let deduplicatedCount = 0;
  for (const { userId } of adminRoles) {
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
      sentCount += 1;
    } else if (result.reason === "DUPLICATE") {
      deduplicatedCount += 1;
    }
  }

  return { sentCount, deduplicatedCount };
};