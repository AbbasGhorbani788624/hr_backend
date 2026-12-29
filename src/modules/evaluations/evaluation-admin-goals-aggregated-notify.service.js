import { SYSTEM_ROLE_CODES } from "../rbac/permissions.catalog.js";
import { evaluationNotificationDedupeKey } from "./evaluation-notification-keys.js";
import { countAdminGoalsApprovalQueue } from "./evaluation-admin-goals-approval-queue.query.js";

export const ADMIN_GOALS_APPROVAL_QUEUE_REFERENCE_TYPE =
  "EVALUATION_ADMIN_GOALS_APPROVAL_QUEUE";

const ADMIN_GOALS_PENDING_TYPE = "EVALUATION_GOALS_ADMIN_APPROVAL_PENDING";

export const buildAdminGoalsAggregatedNotificationCopy = (count) => {
  if (count <= 0) {
    return { title: "", body: "" };
  }
  if (count === 1) {
    return {
      title: "یک تخصیص منتظر تأیید اهداف شما",
      body:
        "یک تخصیص ارزیابی در دورهٔ فعال منتظر بررسی و تأیید اهداف عملکردی شماست. از کارتابل مدیر شرکت اقدام کنید.",
    };
  }
  return {
    title: `${count} تخصیص منتظر تأیید اهداف شما`,
    body: `${count} تخصیص ارزیابی منتظر بررسی و تأیید اهداف عملکردی شما هستند. از کارتابل مدیر شرکت همه را ببینید.`,
  };
};

const loadCompanyAdminUserIds = async (tx, companyId) => {
  const rows = await tx.userCompanyRole.findMany({
    where: {
      companyId,
      role: {
        is: { code: SYSTEM_ROLE_CODES.COMPANY_ADMIN, companyId: null },
      },
    },
    select: { userId: true },
  });
  return rows.map((row) => row.userId);
};

const adminAggregateDedupeKey = (companyId, adminUserId) =>
  `${evaluationNotificationDedupeKey.adminGoalsApprovalAggregate(companyId)}:admin:${adminUserId}`;

/** Removes legacy per-assignment admin pending rows for this user. */
const purgeLegacyPerAssignmentAdminGoalNotifications = async (
  tx,
  { companyId, userId },
) =>
  tx.notification.deleteMany({
    where: {
      companyId,
      userId,
      notificationType: ADMIN_GOALS_PENDING_TYPE,
      referenceType: "EVALUATION_ASSIGNMENT",
    },
  });

/**
 * One aggregated inbox row per company admin; count from live queue query.
 * Deletes the aggregate when the queue is empty.
 */
export const syncAdminGoalsApprovalAggregatedNotifications = async (
  tx,
  { companyId },
) => {
  const count = await countAdminGoalsApprovalQueue(tx, { companyId });
  const adminUserIds = await loadCompanyAdminUserIds(tx, companyId);

  let aggregatesUpserted = 0;
  let aggregatesRemoved = 0;

  for (const userId of adminUserIds) {
    const dedupeKey = adminAggregateDedupeKey(companyId, userId);
    await purgeLegacyPerAssignmentAdminGoalNotifications(tx, {
      companyId,
      userId,
    });

    if (count === 0) {
      const removed = await tx.notification.deleteMany({
        where: { companyId, userId, dedupeKey },
      });
      aggregatesRemoved += removed.count;
      continue;
    }

    const { title, body } = buildAdminGoalsAggregatedNotificationCopy(count);
    await tx.notification.upsert({
      where: {
        companyId_userId_dedupeKey: {
          companyId,
          userId,
          dedupeKey,
        },
      },
      create: {
        companyId,
        userId,
        dedupeKey,
        title,
        body,
        notificationType: ADMIN_GOALS_PENDING_TYPE,
        referenceType: ADMIN_GOALS_APPROVAL_QUEUE_REFERENCE_TYPE,
        referenceId: companyId,
      },
      update: {
        title,
        body,
        notificationType: ADMIN_GOALS_PENDING_TYPE,
        referenceType: ADMIN_GOALS_APPROVAL_QUEUE_REFERENCE_TYPE,
        referenceId: companyId,
      },
    });
    aggregatesUpserted += 1;
  }

  return {
    queueCount: count,
    adminCount: adminUserIds.length,
    aggregatesUpserted,
    aggregatesRemoved,
  };
};