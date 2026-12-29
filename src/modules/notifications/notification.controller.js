import { success } from "../../utils/response.js";
import {
  getUnreadNotificationCount,
  listNotificationsForUser,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notification.service.js";

export const list = async (request, reply) => {
  const data = await listNotificationsForUser(request.server.prisma, {
    userId: request.auth.userId,
    limit: request.query.limit,
    cursor: request.query.cursor,
    filter: request.query.filter,
  });
  return success(reply, data);
};

export const unreadCount = async (request, reply) => {
  const data = await getUnreadNotificationCount(request.server.prisma, {
    userId: request.auth.userId,
  });
  return success(reply, data);
};

export const markRead = async (request, reply) => {
  const data = await markNotificationRead(request.server.prisma, {
    userId: request.auth.userId,
    notificationId: request.params.notificationId,
  });
  return success(reply, data);
};

export const markAllRead = async (request, reply) => {
  const data = await markAllNotificationsRead(request.server.prisma, {
    userId: request.auth.userId,
  });
  return success(reply, data);
};