import { success } from "../../../utils/response.js";
import { clearAuthCookies } from "../../../utils/cookie.js";
import {
  changeOwnPassword,
  listOwnSessions,
  revokeOtherSessions,
  revokeOwnSession,
} from "./account-security.service.js";

const requestMetadata = (request) => ({
  actorUserId: request.auth.userId,
  currentSessionId: request.auth.sessionId,
  ipAddress: request.ip,
  userAgent: request.headers["user-agent"],
});

export const listSessions = async (request, reply) => {
  const data = await listOwnSessions(request.server, {
    userId: request.auth.userId,
    currentSessionId: request.auth.sessionId,
  });
  return success(reply, data, "نشست‌های فعال دریافت شدند");
};

export const revokeSession = async (request, reply) => {
  const result = await revokeOwnSession(request.server, {
    ...requestMetadata(request),
    sessionId: request.params.sessionId,
    currentPassword: request.body.currentPassword,
  });
  if (result.isCurrent) {
    clearAuthCookies(reply);
  }
  return success(reply, result, "نشست انتخاب‌شده باطل شد");
};

export const revokeOtherSessionsHandler = async (request, reply) => {
  const result = await revokeOtherSessions(request.server, {
    ...requestMetadata(request),
    currentPassword: request.body.currentPassword,
  });
  return success(reply, result, "نشست‌های دیگر باطل شدند");
};

export const changePassword = async (request, reply) => {
  const result = await changeOwnPassword(request.server, {
    ...requestMetadata(request),
    currentPassword: request.body.currentPassword,
    newPassword: request.body.newPassword,
  });
  return success(reply, result, "گذرواژه تغییر کرد؛ نشست جاری فعال باقی ماند");
};
