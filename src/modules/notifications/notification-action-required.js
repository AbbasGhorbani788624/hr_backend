import { EVALUATION_NOTIFICATION_TYPES } from "../evaluations/evaluation-notification-types.js";

/** Notification types that imply the recipient should take workflow action. */
export const ACTION_REQUIRED_NOTIFICATION_TYPES = [
  EVALUATION_NOTIFICATION_TYPES.GOALS_APPROVAL_PENDING,
  EVALUATION_NOTIFICATION_TYPES.GOALS_SUBMITTED_FOR_AGREEMENT,
  EVALUATION_NOTIFICATION_TYPES.DEADLINE_REMINDER,
  "EVALUATION_GOALS_ADMIN_APPROVAL_PENDING",
];

export const isActionRequiredNotificationType = (notificationType) =>
  notificationType != null &&
  ACTION_REQUIRED_NOTIFICATION_TYPES.includes(notificationType);

export const NOTIFICATION_LIST_FILTERS = ["all", "unread", "action_required"];

export const normalizeNotificationListFilter = (value) => {
  if (value == null || value === "" || value === "all") {
    return "all";
  }
  if (NOTIFICATION_LIST_FILTERS.includes(value)) {
    return value;
  }
  return "all";
};

export const buildNotificationListWhere = (userId, filter) => {
  const normalized = normalizeNotificationListFilter(filter);
  const where = { userId };
  if (normalized === "unread") {
    where.isRead = false;
  }
  if (normalized === "action_required") {
    where.notificationType = { in: ACTION_REQUIRED_NOTIFICATION_TYPES };
  }
  return where;
};