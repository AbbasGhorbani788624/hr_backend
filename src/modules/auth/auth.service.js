import crypto from "crypto";

import {
  comparePassword,
  hashPassword,
  hashToken,
} from "../../utils/auth.js";
import { assertSuperAdmin } from "../super-admin/security/access.js";
import { normalizeEmail, normalizeText } from "../../utils/text.js";

const ACCESS_TOKEN_TTL = "15m";

const REFRESH_TOKEN_DAYS = 1;
const MAX_SESSION_DAYS = 30;

const createError = (message, statusCode = 400, code = "AUTH_ERROR") => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;

  return error;
};

// Generate Refresh Token
const createRefreshToken = () => {
  return crypto.randomBytes(32).toString("hex");
};

// Refresh Token Hash
const getRefreshExpiry = (baseDate = new Date()) => {
  const date = new Date(baseDate);
  date.setDate(date.getDate() + REFRESH_TOKEN_DAYS);

  return date;
};

// Maximum Session Expiration
const getAbsoluteSessionExpiry = (createdAt) => {
  const date = new Date(createdAt);
  date.setDate(date.getDate() + MAX_SESSION_DAYS);

  return date;
};

const attachEmployeeLink = async (prisma, safeUser) => {
  if (!safeUser?.person?.id) {
    return { ...safeUser, employee: null };
  }

  const employee = await prisma.employee.findFirst({
    where: {
      personId: safeUser.person.id,
      company: { isActive: true },
    },
    select: {
      id: true,
      companyId: true,
    },
    orderBy: { id: "asc" },
  });

  return {
    ...safeUser,
    employee: employee
      ? { id: employee.id, companyId: employee.companyId }
      : null,
  };
};

// Safe User Response
const getSafeUser = (user) => {
  if (!user) return null;

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    isActive: user.isActive,

    person: user.person
      ? {
          id: user.person.id,
          firstName: user.person.firstName,
          lastName: user.person.lastName,
          phone: user.person.phone,
        }
      : null,

    companyRoles: (user.companyRoles || []).map((item) => ({
      companyId: item.companyId,

      company: item.company
        ? {
            id: item.company.id,
            name: item.company.name,
          }
        : null,

      role: {
        id: item.role.id,
        name: item.role.name,
        code: item.role.code,
      },
    })),
  };
};

// User Relations
const userInclude = {
  person: true,

  companyRoles: {
    where: {
      OR: [
        { companyId: null },
        {
          company: {
            is: {
              isActive: true,
            },
          },
        },
      ],
    },
    include: {
      role: true,

      company: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  },
};

// Create Access Token
const createAccessToken = (fastify, userId, sessionId) => {
  return fastify.jwt.sign(
    {
      sub: userId,
      sessionId,
    },
    {
      expiresIn: ACCESS_TOKEN_TTL,
    },
  );
};

// ======================================================
// LOGIN
// ======================================================

export const login = async (
  fastify,
  { identifier, password, ipAddress, userAgent },
) => {
  const normalizedIdentifier = identifier.trim();

  // bcrypt only processes up to 72 bytes
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw createError(
      "نام کاربری یا رمز عبور اشتباه است",
      401,
      "INVALID_CREDENTIALS",
    );
  }

  const user = await fastify.prisma.user.findFirst({
    where: {
      OR: [
        {
          username: normalizedIdentifier,
        },
        {
          email: normalizedIdentifier.toLowerCase(),
        },
      ],
    },
    include: userInclude,
  });

  if (!user) {
    throw createError(
      "نام کاربری یا رمز عبور اشتباه است",
      401,
      "INVALID_CREDENTIALS",
    );
  }

  if (!user.isActive) {
    throw createError("حساب کاربری غیرفعال است", 403, "ACCOUNT_DISABLED");
  }

  const passwordIsValid = await comparePassword(password, user.passwordHash);

  if (!passwordIsValid) {
    throw createError(
      "نام کاربری یا رمز عبور اشتباه است",
      401,
      "INVALID_CREDENTIALS",
    );
  }

  const refreshToken = createRefreshToken();
  const refreshTokenHash = hashToken(refreshToken);

  const now = new Date();
  const expiresAt = getRefreshExpiry(now);

  const session = await fastify.prisma.$transaction(async (tx) => {
    const newSession = await tx.userSession.create({
      data: {
        userId: user.id,
        tokenHash: refreshTokenHash,
        ipAddress,
        userAgent,
        expiresAt,
      },
    });

    await tx.user.update({
      where: {
        id: user.id,
      },
      data: {
        lastLoginAt: now,
      },
    });

    return newSession;
  });

  const accessToken = createAccessToken(fastify, user.id, session.id);

  const safeUser = await attachEmployeeLink(fastify.prisma, getSafeUser(user));

  return {
    accessToken,
    refreshToken,
    user: safeUser,
  };
};

// ======================================================
// REFRESH TOKEN
// ======================================================

export const refresh = async (fastify, refreshToken) => {
  if (!refreshToken) {
    throw createError(
      "Refresh Token ارسال نشده است",
      401,
      "REFRESH_TOKEN_MISSING",
    );
  }

  const oldTokenHash = hashToken(refreshToken);
  const now = new Date();

  const absoluteCutoff = new Date(
    now.getTime() - MAX_SESSION_DAYS * 24 * 60 * 60 * 1000,
  );

  const session = await fastify.prisma.userSession.findFirst({
    where: {
      tokenHash: oldTokenHash,
      revokedAt: null,
      expiresAt: {
        gt: now,
      },
      createdAt: {
        gt: absoluteCutoff,
      },
    },

    include: {
      user: {
        include: userInclude,
      },
    },
  });

  if (!session || !session.user.isActive) {
    throw createError(
      "نشست کاربری معتبر نیست یا منقضی شده است",
      401,
      "INVALID_SESSION",
    );
  }

  // Calculate absolute expiration
  const absoluteExpiresAt = getAbsoluteSessionExpiry(session.createdAt);

  // New Refresh Token
  const newRefreshToken = createRefreshToken();
  const newTokenHash = hashToken(newRefreshToken);

  // Idle expiration cannot exceed absolute expiration
  const nextExpiresAt = new Date(
    Math.min(getRefreshExpiry(now).getTime(), absoluteExpiresAt.getTime()),
  );

  // Refresh Token Rotation
  const updated = await fastify.prisma.userSession.updateMany({
    where: {
      id: session.id,
      tokenHash: oldTokenHash,
      revokedAt: null,

      expiresAt: {
        gt: now,
      },

      createdAt: {
        gt: absoluteCutoff,
      },
    },

    data: {
      tokenHash: newTokenHash,
      expiresAt: nextExpiresAt,
    },
  });

  if (updated.count !== 1) {
    throw createError(
      "Refresh Token قبلاً استفاده شده یا معتبر نیست",
      401,
      "REFRESH_TOKEN_REUSED",
    );
  }

  const accessToken = createAccessToken(fastify, session.userId, session.id);

  const safeUser = await attachEmployeeLink(
    fastify.prisma,
    getSafeUser(session.user),
  );

  return {
    accessToken,
    refreshToken: newRefreshToken,
    user: safeUser,
  };
};

// ======================================================
// LOGOUT
// ======================================================

export const logout = async (fastify, refreshToken) => {
  if (!refreshToken) {
    return true;
  }

  const tokenHash = hashToken(refreshToken);

  await fastify.prisma.userSession.updateMany({
    where: {
      tokenHash,
      revokedAt: null,
    },

    data: {
      revokedAt: new Date(),
    },
  });

  return true;
};

// ======================================================
// ME
// ======================================================

export const me = async (fastify, userId) => {
  const user = await fastify.prisma.user.findUnique({
    where: {
      id: userId,
    },

    include: userInclude,
  });

  if (!user || !user.isActive) {
    throw createError(
      "کاربر پیدا نشد یا حساب کاربری غیرفعال است",
      401,
      "USER_NOT_FOUND",
    );
  }

  return attachEmployeeLink(fastify.prisma, getSafeUser(user));
};

export const updateSuperAdminProfile = async (
  fastify,
  { userId, email: emailInput, firstName: firstNameInput, lastName: lastNameInput, currentPassword },
) => {
  if (
    emailInput === undefined &&
    firstNameInput === undefined &&
    lastNameInput === undefined
  ) {
    throw createError(
      "حداقل یک فیلد پروفایل باید ارسال شود",
      400,
      "PROFILE_FIELD_REQUIRED",
    );
  }

  const email = emailInput === undefined ? undefined : normalizeEmail(emailInput);
  const firstName =
    firstNameInput === undefined ? undefined : normalizeText(firstNameInput);
  const lastName =
    lastNameInput === undefined ? undefined : normalizeText(lastNameInput);

  if (firstName !== undefined && !firstName) {
    throw createError("نام نمی‌تواند خالی باشد", 400, "INVALID_FIRST_NAME");
  }
  if (lastName !== undefined && !lastName) {
    throw createError(
      "نام خانوادگی نمی‌تواند خالی باشد",
      400,
      "INVALID_LAST_NAME",
    );
  }

  try {
    await fastify.prisma.$transaction(async (tx) => {
      await assertSuperAdmin(tx, userId);

      const currentUser = await tx.user.findUnique({
        where: { id: userId },
        select: {
          email: true,
          passwordHash: true,
          personId: true,
          isActive: true,
        },
      });

      if (!currentUser || !currentUser.isActive) {
        throw createError(
          "کاربر پیدا نشد یا حساب کاربری غیرفعال است",
          401,
          "USER_NOT_FOUND",
        );
      }

      if (email !== undefined && email !== currentUser.email) {
        if (
          !currentPassword ||
          Buffer.byteLength(currentPassword, "utf8") > 72 ||
          !(await comparePassword(currentPassword, currentUser.passwordHash))
        ) {
          throw createError(
            "برای تغییر ایمیل، گذرواژهٔ فعلی را درست وارد کنید",
            401,
            "INVALID_PASSWORD",
          );
        }

        await tx.user.update({
          where: { id: userId },
          data: { email },
        });
      }

      const personData = {};
      if (firstName !== undefined) personData.firstName = firstName;
      if (lastName !== undefined) personData.lastName = lastName;

      if (Object.keys(personData).length > 0) {
        await tx.person.update({
          where: { id: currentUser.personId },
          data: personData,
        });
      }
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "این ایمیل قبلاً برای حساب دیگری ثبت شده است",
        409,
        "EMAIL_TAKEN",
      );
    }

    throw error;
  }

  return me(fastify, userId);
};

// ======================================================
// CHANGE USERNAME
// ======================================================

export const changeUsername = async (
  fastify,
  { userId, username, currentPassword },
) => {
  const normalizedUsername = username.trim();
  const user = await fastify.prisma.user.findUnique({
    where: { id: userId },
    select: {
      username: true,
      passwordHash: true,
      isActive: true,
    },
  });

  if (!user || !user.isActive) {
    throw createError(
      "کاربر پیدا نشد یا حساب کاربری غیرفعال است",
      401,
      "USER_NOT_FOUND",
    );
  }

  if (
    Buffer.byteLength(currentPassword, "utf8") > 72 ||
    !(await comparePassword(currentPassword, user.passwordHash))
  ) {
    throw createError("رمز عبور فعلی اشتباه است", 401, "INVALID_PASSWORD");
  }

  if (user.username === normalizedUsername) {
    return me(fastify, userId);
  }

  try {
    const updatedUser = await fastify.prisma.user.update({
      where: { id: userId },
      data: { username: normalizedUsername },
      include: userInclude,
    });

    return getSafeUser(updatedUser);
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "این نام کاربری قبلاً استفاده شده است",
        409,
        "USERNAME_TAKEN",
      );
    }

    throw error;
  }
};

// ======================================================
// CHANGE PASSWORD
// ======================================================

export const changePassword = async (
  fastify,
  { userId, currentPassword, newPassword },
) => {
  if (Buffer.byteLength(currentPassword, "utf8") > 72) {
    throw createError("رمز عبور فعلی اشتباه است", 401, "INVALID_PASSWORD");
  }

  if (Buffer.byteLength(newPassword, "utf8") > 72) {
    throw createError(
      "رمز عبور جدید نباید بیشتر از ۷۲ بایت باشد",
      400,
      "PASSWORD_TOO_LONG",
    );
  }

  const user = await fastify.prisma.user.findUnique({
    where: { id: userId },
    select: {
      passwordHash: true,
      isActive: true,
      companyRoles: {
        where: { companyId: null },
        select: {
          role: { select: { code: true, companyId: true } },
        },
      },
    },
  });

  if (!user || !user.isActive) {
    throw createError(
      "کاربر پیدا نشد یا حساب کاربری غیرفعال است",
      401,
      "USER_NOT_FOUND",
    );
  }

  if (
    user.companyRoles?.some(
      (assignment) =>
        assignment.role?.companyId === null &&
        assignment.role?.code === "SUPER_ADMIN",
    )
  ) {
    throw createError(
      "برای تغییر گذرواژهٔ Super Admin از بخش امنیت حساب استفاده کنید",
      403,
      "SUPER_ADMIN_SECURITY_REQUIRED",
    );
  }

  if (!(await comparePassword(currentPassword, user.passwordHash))) {
    throw createError("رمز عبور فعلی اشتباه است", 401, "INVALID_PASSWORD");
  }

  if (await comparePassword(newPassword, user.passwordHash)) {
    throw createError(
      "رمز عبور جدید باید با رمز فعلی متفاوت باشد",
      400,
      "PASSWORD_UNCHANGED",
    );
  }

  const passwordHash = await hashPassword(newPassword);
  const now = new Date();

  await fastify.prisma.$transaction(async (tx) => {
    const updated = await tx.user.updateMany({
      where: {
        id: userId,
        passwordHash: user.passwordHash,
        isActive: true,
      },
      data: { passwordHash },
    });

    if (updated.count !== 1) {
      throw createError(
        "رمز عبور هم‌زمان تغییر کرده است؛ دوباره تلاش کنید",
        409,
        "PASSWORD_CHANGE_CONFLICT",
      );
    }

    await tx.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    });
  });
};
