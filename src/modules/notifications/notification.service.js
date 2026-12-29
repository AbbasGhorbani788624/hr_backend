import { createError } from "../../errors/error.js";
import {
  buildNotificationListWhere,
  isActionRequiredNotificationType,
  normalizeNotificationListFilter,
} from "./notification-action-required.js";
import { ADMIN_GOALS_APPROVAL_QUEUE_REFERENCE_TYPE } from "../evaluations/evaluation-admin-goals-aggregated-notify.service.js";

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;

const mapNotificationForApi = (row) => ({
  id: row.id,
  companyId: row.companyId,
  title: row.title,
  body: row.body ?? null,
  notificationType: row.notificationType ?? null,
  referenceType: row.referenceType ?? null,
  referenceId: row.referenceId ?? null,
  isRead: row.isRead,
  readAt: row.readAt?.toISOString?.() ?? row.readAt ?? null,
  createdAt: row.createdAt.toISOString(),
  actionRequired: isActionRequiredNotificationType(row.notificationType),
  aggregated:
    row.referenceType === ADMIN_GOALS_APPROVAL_QUEUE_REFERENCE_TYPE,
});

export const listNotificationsForUser = async (
  prisma,
  { userId, limit = DEFAULT_LIMIT, cursor = null, filter = "all" },
) => {
  const take = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const listFilter = normalizeNotificationListFilter(filter);
  const where = buildNotificationListWhere(userId, listFilter);

  const rows = await prisma.notification.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: take + 1,
    ...(cursor
      ? {
          cursor: { id: cursor },
          skip: 1,
        }
      : {}),
  });

  const hasMore = rows.length > take;
  const page = hasMore ? rows.slice(0, take) : rows;
  const nextCursor = hasMore ? page[page.length - 1]?.id ?? null : null;

  const unreadCount = await prisma.notification.count({
    where: { userId, isRead: false },
  });

  return {
    items: page.map(mapNotificationForApi),
    nextCursor,
    unreadCount,
  };
};

export const getUnreadNotificationCount = async (prisma, { userId }) => {
  const count = await prisma.notification.count({
    where: { userId, isRead: false },
  });
  return { count };
};

export const markNotificationRead = async (
  prisma,
  { userId, notificationId },
) => {
  const existing = await prisma.notification.findFirst({
    where: { id: notificationId, userId },
    select: { id: true, isRead: true },
  });
  if (!existing) {
    throw createError("اعلان یافت نشد", 404, "NOTIFICATION_NOT_FOUND");
  }
  if (existing.isRead) {
    return { updated: false };
  }

  const now = new Date();
  await prisma.notification.update({
    where: { id: notificationId },
    data: { isRead: true, readAt: now },
  });
  return { updated: true };
};

export const markAllNotificationsRead = async (prisma, { userId }) => {
  const now = new Date();
  const result = await prisma.notification.updateMany({
    where: { userId, isRead: false },
    data: { isRead: true, readAt: now },
  });
  return { updatedCount: result.count };
};