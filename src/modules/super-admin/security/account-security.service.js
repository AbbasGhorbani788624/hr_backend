import { createError } from "../../../errors/error.js";
import { comparePassword, hashPassword } from "../../../utils/auth.js";
import {
  writeAuditEvent,
  writeFailedAuditEvent,
} from "../audit-logs/audit-log.service.js";
import { assertSuperAdmin } from "./access.js";

const activeSessionWhere = (userId, now = new Date()) => ({
  userId,
  revokedAt: null,
  expiresAt: { gt: now },
});

const parseUserAgent = (userAgent) => {
  const value = typeof userAgent === "string" ? userAgent : "";
  const browser =
    value.match(/Edg(?:e|A|iOS)?\/([\d.]+)/i)?.[0] ??
    value.match(/OPR\/([\d.]+)/i)?.[0] ??
    value.match(/Firefox\/([\d.]+)/i)?.[0] ??
    value.match(/Chrome\/([\d.]+)/i)?.[0] ??
    value.match(/Version\/([\d.]+).*Safari/i)?.[0] ??
    null;
  const operatingSystem =
    /Windows NT/i.test(value)
      ? "Windows"
      : /Android/i.test(value)
        ? "Android"
        : /iPhone|iPad|iPod/i.test(value)
          ? "iOS"
          : /Mac OS X/i.test(value)
            ? "macOS"
            : /Linux/i.test(value)
              ? "Linux"
              : null;
  const device =
    /iPad|Tablet/i.test(value)
      ? "Tablet"
      : /Mobile|Android|iPhone|iPod/i.test(value)
        ? "Mobile"
        : value
          ? "Desktop"
          : null;

  return { browser, operatingSystem, device };
};

const getSecurityActor = async (tx, userId, currentPassword) => {
  await assertSuperAdmin(tx, userId);
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { isActive: true, passwordHash: true },
  });

  if (!user?.isActive) {
    throw createError("حساب کاربری فعال نیست", 401, "ACCOUNT_DISABLED");
  }
  if (
    Buffer.byteLength(currentPassword, "utf8") > 72 ||
    !(await comparePassword(currentPassword, user.passwordHash))
  ) {
    throw createError("گذرواژهٔ فعلی اشتباه است", 401, "INVALID_PASSWORD");
  }

  return user;
};

const recordFailure = async (
  fastify,
  { actorUserId, action, ipAddress, userAgent, error },
) =>
  writeFailedAuditEvent(
    fastify,
    {
      companyId: null,
      actorUserId,
      actorRole: "SUPER_ADMIN",
      action,
      entityType: "USER",
      entityId: actorUserId,
      ipAddress,
      userAgent,
    },
    error,
  );

const auditContext = ({ actorUserId, ipAddress, userAgent }) => ({
  companyId: null,
  actorUserId,
  actorRole: "SUPER_ADMIN",
  entityType: "USER",
  entityId: actorUserId,
  ipAddress,
  userAgent,
});

export const listOwnSessions = async (fastify, { userId, currentSessionId }) => {
  await assertSuperAdmin(fastify.prisma, userId);
  const now = new Date();
  const sessions = await fastify.prisma.userSession.findMany({
    where: activeSessionWhere(userId, now),
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: {
      id: true,
      ipAddress: true,
      userAgent: true,
      createdAt: true,
      expiresAt: true,
    },
  });

  return sessions.map((session) => ({
    id: session.id,
    ...parseUserAgent(session.userAgent),
    ipAddress: session.ipAddress,
    createdAt: session.createdAt,
    lastActivityAt: null,
    expiresAt: session.expiresAt,
    status: "ACTIVE",
    isCurrent: session.id === currentSessionId,
  }));
};

export const revokeOwnSession = async (
  fastify,
  {
    actorUserId,
    currentSessionId,
    sessionId,
    currentPassword,
    ipAddress,
    userAgent,
  },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await getSecurityActor(tx, actorUserId, currentPassword);
      const now = new Date();
      const activeSession = await tx.userSession.findFirst({
        where: { id: sessionId, ...activeSessionWhere(actorUserId, now) },
        select: { id: true },
      });
      if (!activeSession) {
        throw createError(
          "نشست فعال پیدا نشد",
          404,
          "SESSION_NOT_FOUND",
        );
      }

      const revoked = await tx.userSession.updateMany({
        where: { id: sessionId, ...activeSessionWhere(actorUserId, now) },
        data: { revokedAt: now },
      });
      if (revoked.count !== 1) {
        throw createError(
          "نشست فعال نیست یا قبلاً خارج شده است",
          409,
          "SESSION_NOT_ACTIVE",
        );
      }

      const isCurrent = sessionId === currentSessionId;
      await writeAuditEvent(tx, {
        ...auditContext({ actorUserId, ipAddress, userAgent }),
        action: "SUPER_ADMIN_SESSION_REVOKED",
        oldValues: { sessionId, status: "ACTIVE" },
        newValues: { sessionId, status: "REVOKED", isCurrent },
      });
      return { sessionId, isCurrent };
    });
  } catch (error) {
    await recordFailure(fastify, {
      actorUserId,
      action: "SUPER_ADMIN_SESSION_REVOKE_FAILED",
      ipAddress,
      userAgent,
      error,
    });
    throw error;
  }
};

export const revokeOtherSessions = async (
  fastify,
  {
    actorUserId,
    currentSessionId,
    currentPassword,
    ipAddress,
    userAgent,
  },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await getSecurityActor(tx, actorUserId, currentPassword);
      const now = new Date();
      const currentSession = await tx.userSession.findFirst({
        where: {
          id: currentSessionId,
          ...activeSessionWhere(actorUserId, now),
        },
        select: { id: true },
      });
      if (!currentSession) {
        throw createError(
          "نشست جاری معتبر نیست",
          401,
          "CURRENT_SESSION_INVALID",
        );
      }

      const revoked = await tx.userSession.updateMany({
        where: {
          ...activeSessionWhere(actorUserId, now),
          id: { not: currentSessionId },
        },
        data: { revokedAt: now },
      });
      await writeAuditEvent(tx, {
        ...auditContext({ actorUserId, ipAddress, userAgent }),
        action: "SUPER_ADMIN_OTHER_SESSIONS_REVOKED",
        oldValues: { revokedSessionCount: revoked.count },
        newValues: {
          revokedSessionCount: revoked.count,
          currentSessionPreserved: true,
        },
      });
      return { revokedSessionCount: revoked.count };
    });
  } catch (error) {
    await recordFailure(fastify, {
      actorUserId,
      action: "SUPER_ADMIN_OTHER_SESSIONS_REVOKE_FAILED",
      ipAddress,
      userAgent,
      error,
    });
    throw error;
  }
};

export const changeOwnPassword = async (
  fastify,
  {
    actorUserId,
    currentSessionId,
    currentPassword,
    newPassword,
    ipAddress,
    userAgent,
  },
) => {
  try {
    if (Buffer.byteLength(newPassword, "utf8") > 72) {
      throw createError(
        "گذرواژهٔ جدید نباید بیشتر از ۷۲ بایت باشد",
        400,
        "PASSWORD_TOO_LONG",
      );
    }

    return await fastify.prisma.$transaction(async (tx) => {
      const user = await getSecurityActor(tx, actorUserId, currentPassword);
      if (await comparePassword(newPassword, user.passwordHash)) {
        throw createError(
          "گذرواژهٔ جدید باید با گذرواژهٔ فعلی متفاوت باشد",
          400,
          "PASSWORD_UNCHANGED",
        );
      }

      const now = new Date();
      const currentSession = await tx.userSession.findFirst({
        where: {
          id: currentSessionId,
          ...activeSessionWhere(actorUserId, now),
        },
        select: { id: true },
      });
      if (!currentSession) {
        throw createError(
          "نشست جاری معتبر نیست",
          401,
          "CURRENT_SESSION_INVALID",
        );
      }

      const passwordHash = await hashPassword(newPassword);
      const changed = await tx.user.updateMany({
        where: {
          id: actorUserId,
          isActive: true,
          passwordHash: user.passwordHash,
        },
        data: { passwordHash },
      });
      if (changed.count !== 1) {
        throw createError(
          "گذرواژه هم‌زمان تغییر کرده است؛ دوباره تلاش کنید",
          409,
          "PASSWORD_CHANGE_CONFLICT",
        );
      }

      const revoked = await tx.userSession.updateMany({
        where: {
          ...activeSessionWhere(actorUserId, now),
          id: { not: currentSessionId },
        },
        data: { revokedAt: now },
      });
      await writeAuditEvent(tx, {
        ...auditContext({ actorUserId, ipAddress, userAgent }),
        action: "SUPER_ADMIN_PASSWORD_CHANGED",
        oldValues: { passwordSet: true },
        newValues: {
          passwordChanged: true,
          revokedOtherSessionCount: revoked.count,
        },
      });
      return { revokedOtherSessionCount: revoked.count };
    });
  } catch (error) {
    await recordFailure(fastify, {
      actorUserId,
      action: "SUPER_ADMIN_PASSWORD_CHANGE_FAILED",
      ipAddress,
      userAgent,
      error,
    });
    throw error;
  }
};
