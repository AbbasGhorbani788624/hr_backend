import { hashPassword } from "../../../utils/auth.js";
import { createError } from "../../../errors/error.js";
import { getPagination, getPaginationMeta } from "../../../utils/pagination.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../../utils/text.js";
import { mapCreateError } from "../shared/map-create-error.js";
import {
  assertCanDeactivateUser,
  mapLastSuperAdminConflict,
  revokeUserSessions,
} from "../../shared/user-account-security.js";
import {
  writeAuditEvent,
} from "../audit-logs/audit-log.service.js";

export const createCompanyUser = async (
  fastify,
  {
    companyId,
    person: personInput,
    user: userInput,
    roleCode,
    createdById,
    ipAddress,
    userAgent,
  },
) => {
  const firstName = normalizeText(personInput.firstName);
  const lastName = normalizeText(personInput.lastName);
  const phone = normalizeNullableText(personInput.phone);
  const username = normalizeText(userInput.username);
  const email = normalizeEmail(userInput.email);

  if (
    !firstName ||
    !lastName ||
    !username ||
    !email ||
    !userInput.password
  ) {
    throw createError(
      "نام، نام خانوادگی و اطلاعات حساب کاربری الزامی هستند",
      400,
      "REQUIRED_FIELD_EMPTY",
    );
  }

  if (!["EMPLOYEE", "COMPANY_ADMIN"].includes(roleCode)) {
    throw createError("نقش انتخاب‌شده معتبر نیست", 400, "INVALID_ROLE");
  }

  if (Buffer.byteLength(userInput.password, "utf8") > 72) {
    throw createError(
      "رمز عبور نباید بیشتر از ۷۲ بایت باشد",
      400,
      "PASSWORD_TOO_LONG",
    );
  }

  const passwordHash = await hashPassword(userInput.password);

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({
        where: { id: companyId },
        select: { id: true, isActive: true },
      });

      if (!company || !company.isActive) {
        throw createError(
          "شرکت پیدا نشد یا غیرفعال است",
          404,
          "COMPANY_NOT_FOUND",
        );
      }

      const role = await tx.role.findFirst({
        where: {
          companyId: null,
          code: roleCode,
        },
        select: { id: true },
      });

      if (!role) {
        throw createError(
          "نقش انتخاب‌شده در سیستم تعریف نشده است",
          500,
          "SYSTEM_ROLE_NOT_FOUND",
        );
      }

      const person = await tx.person.create({
        data: { firstName, lastName, phone },
        select: { id: true, firstName: true, lastName: true, phone: true },
      });

      const user = await tx.user.create({
        data: {
          personId: person.id,
          username,
          email,
          passwordHash,
          isActive: true,
        },
        select: { id: true, username: true, email: true },
      });

      const employee = await tx.employee.create({
        data: { companyId, personId: person.id },
        select: { id: true, companyId: true, employmentStatus: true },
      });

      await tx.userCompanyRole.create({
        data: {
          userId: user.id,
          companyId,
          roleId: role.id,
        },
      });

      await writeAuditEvent(tx, {
        companyId,
        actorUserId: createdById,
        action:
          roleCode === "COMPANY_ADMIN"
            ? "COMPANY_ADMIN_CREATED"
            : "COMPANY_USER_CREATED",
        entityType: "USER",
        entityId: user.id,
        newValues: {
            userId: user.id,
            employeeId: employee.id,
            username: user.username,
            email: user.email,
            roleCode,
        },
        ipAddress,
        userAgent,
      });

      return { employee, user, person, roleCode };
    });
  } catch (error) {
    mapCreateError(error);
  }
};

const companyUserSearchWhere = (search) => {
  const normalizedSearch = typeof search === "string" ? search.trim() : "";
  if (!normalizedSearch) {
    return {};
  }
  return {
    OR: [
      { person: { firstName: { contains: normalizedSearch, mode: "insensitive" } } },
      { person: { lastName: { contains: normalizedSearch, mode: "insensitive" } } },
      {
        person: {
          user: {
            is: { username: { contains: normalizedSearch, mode: "insensitive" } },
          },
        },
      },
      {
        person: {
          user: {
            is: { email: { contains: normalizedSearch, mode: "insensitive" } },
          },
        },
      },
    ],
  };
};

export const listCompanyUsers = async (fastify, { companyId, query }) => {
  const company = await fastify.prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true },
  });
  if (!company) {
    throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
  }

  const { page = 1, limit = 20, search = "" } = query ?? {};
  const { skip, take } = getPagination(page, limit);
  const where = {
    companyId,
    person: { user: { isNot: null } },
    ...companyUserSearchWhere(search),
  };

  const [employees, total] = await Promise.all([
    fastify.prisma.employee.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip,
      take,
      select: {
        id: true,
        employmentStatus: true,
        createdAt: true,
        person: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            phone: true,
            user: {
              select: {
                id: true,
                username: true,
                email: true,
                isActive: true,
                lastLoginAt: true,
              },
            },
          },
        },
      },
    }),
    fastify.prisma.employee.count({ where }),
  ]);

  const userIds = employees
    .map((row) => row.person.user?.id)
    .filter(Boolean);

  const roleRows =
    userIds.length > 0
      ? await fastify.prisma.userCompanyRole.findMany({
          where: { companyId, userId: { in: userIds } },
          select: {
            userId: true,
            role: { select: { code: true } },
          },
        })
      : [];

  const roleByUserId = new Map();
  for (const row of roleRows) {
    const code = row.role?.code;
    if (!code) continue;
    const existing = roleByUserId.get(row.userId);
    if (code === "COMPANY_ADMIN" || !existing) {
      roleByUserId.set(row.userId, code);
    }
  }

  const data = employees.map((row) => {
    const user = row.person.user;
    return {
      employeeId: row.id,
      employmentStatus: row.employmentStatus,
      createdAt: row.createdAt,
      person: {
        id: row.person.id,
        firstName: row.person.firstName,
        lastName: row.person.lastName,
        phone: row.person.phone,
      },
      user: user
        ? {
            id: user.id,
            username: user.username,
            email: user.email,
            isActive: user.isActive,
            lastLoginAt: user.lastLoginAt,
          }
        : null,
      roleCode: user ? (roleByUserId.get(user.id) ?? "EMPLOYEE") : "EMPLOYEE",
    };
  });

  return {
    data,
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const updateCompanyUser = async (
  fastify,
  {
    companyId,
    userId,
    person,
    user,
    roleCode,
    updatedById,
    ipAddress,
    userAgent,
  },
) => {
  const employee = await fastify.prisma.employee.findFirst({
    where: {
      companyId,
      person: { user: { is: { id: userId } } },
    },
    select: {
      id: true,
      personId: true,
      person: {
        select: {
          firstName: true,
          lastName: true,
          phone: true,
          user: {
            select: {
              id: true,
              username: true,
              email: true,
              isActive: true,
            },
          },
        },
      },
    },
  });

  if (!employee?.person?.user) {
    throw createError("کاربر در این شرکت پیدا نشد", 404, "USER_NOT_FOUND");
  }

  const personData = {};
  if (person?.firstName != null) {
    personData.firstName = normalizeText(person.firstName);
  }
  if (person?.lastName != null) {
    personData.lastName = normalizeText(person.lastName);
  }
  if (Object.prototype.hasOwnProperty.call(person ?? {}, "phone")) {
    personData.phone = normalizeNullableText(person.phone);
  }

  const userData = {};
  if (user?.username != null) {
    userData.username = normalizeText(user.username);
  }
  if (user?.email != null) {
    userData.email = normalizeEmail(user.email);
  }
  if (user?.isActive != null) {
    userData.isActive = Boolean(user.isActive);
  }
  if (user?.password) {
    if (Buffer.byteLength(user.password, "utf8") > 72) {
      throw createError(
        "رمز عبور نباید بیشتر از ۷۲ بایت باشد",
        400,
        "PASSWORD_TOO_LONG",
      );
    }
    userData.passwordHash = await hashPassword(user.password);
  }

  if (roleCode && !["EMPLOYEE", "COMPANY_ADMIN"].includes(roleCode)) {
    throw createError("نقش انتخاب‌شده معتبر نیست", 400, "INVALID_ROLE");
  }

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const currentRole = await tx.userCompanyRole.findFirst({
        where: { userId, companyId },
        select: { role: { select: { code: true } } },
      });

      if (userData.isActive === false) {
        await assertCanDeactivateUser(tx, userId);
      }

      if (Object.keys(personData).length > 0) {
        await tx.person.update({
          where: { id: employee.personId },
          data: personData,
        });
      }

      if (Object.keys(userData).length > 0) {
        await tx.user.update({
          where: { id: userId },
          data: userData,
        });
      }
      let revokedSessionCount = 0;
      if (userData.isActive === false) {
        const revokedSessions = await revokeUserSessions(tx, userId);
        revokedSessionCount = revokedSessions.count;
      }

      if (roleCode) {
        const role = await tx.role.findFirst({
          where: { companyId: null, code: roleCode },
          select: { id: true },
        });
        if (!role) {
          throw createError(
            "نقش انتخاب‌شده در سیستم تعریف نشده است",
            500,
            "SYSTEM_ROLE_NOT_FOUND",
          );
        }
        const assignment = await tx.userCompanyRole.findFirst({
          where: { userId, companyId },
          select: { id: true },
        });
        if (assignment) {
          await tx.userCompanyRole.update({
            where: { id: assignment.id },
            data: { roleId: role.id },
          });
        } else {
          await tx.userCompanyRole.create({
            data: { userId, companyId, roleId: role.id },
          });
        }
      }

      const auditUserData = { ...userData };
      delete auditUserData.passwordHash;
      await writeAuditEvent(tx, {
        companyId,
        actorUserId: updatedById,
        action: "COMPANY_USER_UPDATED",
        entityType: "USER",
        entityId: userId,
        oldValues: {
          person: {
            firstName: employee.person.firstName,
            lastName: employee.person.lastName,
            phone: employee.person.phone,
          },
          user: {
            username: employee.person.user.username,
            email: employee.person.user.email,
            isActive: employee.person.user.isActive,
          },
          roleCode: currentRole?.role?.code ?? null,
        },
        newValues: {
            person: personData,
            user: auditUserData,
            roleCode: roleCode ?? currentRole?.role?.code ?? null,
            passwordChanged: Boolean(userData.passwordHash),
        },
        ipAddress,
        userAgent,
      });

      if (revokedSessionCount > 0) {
        await writeAuditEvent(tx, {
          companyId,
          actorUserId: updatedById,
          action: "SUPER_ADMIN_SESSIONS_REVOKED",
          entityType: "USER",
          entityId: userId,
          newValues: { revokedSessionCount },
          ipAddress,
          userAgent,
        });
      }

      const refreshed = await tx.employee.findFirst({
        where: { id: employee.id },
        select: {
          id: true,
          employmentStatus: true,
          person: {
            select: {
              firstName: true,
              lastName: true,
              phone: true,
              user: {
                select: {
                  id: true,
                  username: true,
                  email: true,
                  isActive: true,
                },
              },
            },
          },
        },
      });

      const roleRow = await tx.userCompanyRole.findFirst({
        where: { userId, companyId },
        select: { role: { select: { code: true } } },
      });

      return {
        employeeId: refreshed.id,
        person: {
          firstName: refreshed.person.firstName,
          lastName: refreshed.person.lastName,
          phone: refreshed.person.phone,
        },
        user: refreshed.person.user,
        roleCode: roleRow?.role?.code ?? roleCode ?? "EMPLOYEE",
      };
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const operationError =
      userData.isActive === false
        ? await mapLastSuperAdminConflict(fastify.prisma, error)
        : error;
    mapCreateError(operationError);
  }
};
