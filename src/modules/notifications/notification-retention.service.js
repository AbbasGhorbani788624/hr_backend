import { ACTION_REQUIRED_NOTIFICATION_TYPES } from "./notification-action-required.js";
import {
  DEFAULT_REMINDER_TZ,
  readNotificationRetentionCutoffInstant,
} from "../evaluations/evaluation-reminder-calendar.js";

export const NOTIFICATION_RETENTION_READ_DAYS = 10;
export const NOTIFICATION_RETENTION_BATCH_SIZE = 500;
export const NOTIFICATION_RETENTION_TIMEZONE = DEFAULT_REMINDER_TZ;

export const buildReadNotificationRetentionWhere = (cutoffDate) => ({
  isRead: true,
  createdAt: { lt: cutoffDate },
  OR: [
    { notificationType: null },
    { notificationType: { notIn: [...ACTION_REQUIRED_NOTIFICATION_TYPES] } },
  ],
});

/**
 * Deletes read FYI notifications older than retention window.
 * Preserves unread rows and action-required types (operational queue).
 */
export const purgeStaleReadNotifications = async (
  prisma,
  {
    now = new Date(),
    retentionDays = NOTIFICATION_RETENTION_READ_DAYS,
    batchSize = NOTIFICATION_RETENTION_BATCH_SIZE,
    timeZone = NOTIFICATION_RETENTION_TIMEZONE,
  },
) => {
  const cutoffDate = readNotificationRetentionCutoffInstant(
    now,
    retentionDays,
    timeZone,
  );
  const where = buildReadNotificationRetentionWhere(cutoffDate);

  let deletedCount = 0;
  let batches = 0;

  while (true) {
    const rows = await prisma.notification.findMany({
      where,
      select: { id: true },
      take: batchSize,
      orderBy: { createdAt: "asc" },
    });
    if (rows.length === 0) {
      break;
    }
    const result = await prisma.notification.deleteMany({
      where: { id: { in: rows.map((row) => row.id) } },
    });
    deletedCount += result.count;
    batches += 1;
    if (rows.length < batchSize) {
      break;
    }
  }

  return {
    cutoffDate: cutoffDate.toISOString(),
    retentionDays,
    timeZone,
    deletedCount,
    batches,
  };
};