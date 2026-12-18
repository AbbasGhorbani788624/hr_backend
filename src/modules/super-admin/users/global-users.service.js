import { createError } from "../../../errors/error.js";
import { hashPassword } from "../../../utils/auth.js";
import { getPagination, getPaginationMeta } from "../../../utils/pagination.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../../utils/text.js";
import { mapCreateError } from "../shared/map-create-error.js";
import {
  assertCanDeactivateUser,
  assertCanRemoveSuperAdminRole,
  mapLastSuperAdminConflict,
  revokeUserSessions,
} from "../../shared/user-account-security.js";
import { createCompanyUser } from "./company-users.service.js";
import {
  writeAuditEvent,
  writeFailedAuditEvent,
} from "../audit-logs/audit-log.service.js";

const SYSTEM_ROLE_CODES = ["SUPER_ADMIN", "COMPANY_ADMIN", "EMPLOYEE"];
const COMPANY_ROLE_CODES = ["COMPANY_ADMIN", "EMPLOYEE"];

const companySelect = {
  id: true,
  name: true,
  isActive: true,
};

const userRelations = {
  person: {
    select: {
      firstName: true,
      lastName: true,
      employee: {
        select: {
          company: { select: companySelect },
        },
      },
    },
  },
  companyRoles: {
    orderBy: { createdAt: "asc" },
    select: {
      companyId: true,
      role: {
        select: {
          code: true,
          name: true,
          companyId: true,
        },
      },
      company: { select: companySelect },
    },
  },
  positionScopes: {
    select: {
      company: { select: companySelect },
    },
  },
};

const userSelect = {
  id: true,
  personId: true,
  username: true,
  email: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  ...userRelations,
};

const toUserRecord = (user) => {
  const companyMap = new Map();
  const systemRoles = new Set();

  const addCompany = (company, roleCode) => {
    if (!company) return;
    const current = companyMap.get(company.id) ?? {
      id: company.id,
      name: company.name,
      isActive: company.isActive,
      roles: new Set(),
    };
    if (COMPANY_ROLE_CODES.includes(roleCode)) {
      current.roles.add(roleCode);
    }
    companyMap.set(company.id, current);
  };

  addCompany(user.person?.employee?.company, null);

  for (const assignment of user.companyRoles ?? []) {
    const { role, company, companyId } = assignment;
    if (!companyId && role?.code === "SUPER_ADMIN") {
      systemRoles.add("SUPER_ADMIN");
      continue;
    }
    addCompany(company, role?.code);
  }

  for (const scope of user.positionScopes ?? []) {
    addCompany(scope.company, null);
  }

  const globalRoles = [...systemRoles];
  const companyList = [...companyMap.values()].map((company) => ({
    ...company,
    roles: [...company.roles],
  }));
  const roleCodes = [
    ...new Set([
      ...globalRoles,
      ...companyList.flatMap((company) => company.roles),
    ]),
  ];

  return {
    id: user.id,
    firstName: user.person?.firstName ?? "",
    lastName: user.person?.lastName ?? "",
    username: user.username,
    email: user.email,
    isActive: user.isActive,
    systemRole: globalRoles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "USER",
    roles: roleCodes,
    companies: companyList,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
};

const searchWhere = (search) => {
  const value = typeof search === "string" ? search.trim() : "";
  if (!value) return {};

  const or = [
    { username: { contains: value, mode: "insensitive" } },
    { email: { contains: value, mode: "insensitive" } },
    {
      person: {
        is: {
          firstName: { contains: value, mode: "insensitive" },
        },
      },
    },
    {
      person: {
        is: {
          lastName: { contains: value, mode: "insensitive" },
        },
      },
    },
  ];

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    or.push({ id: value });
  }

  return { OR: or };
};

const roleWhere = (role) => {
  if (role === "SUPER_ADMIN") {
    return {
      companyRoles: {
        some: {
          companyId: null,
          role: { is: { companyId: null, code: "SUPER_ADMIN" } },
        },
      },
    };
  }

  if (COMPANY_ROLE_CODES.includes(role)) {
    return {
      companyRoles: {
        some: {
          companyId: { not: null },
          role: { is: { code: role, companyId: null } },
        },
      },
    };
  }

  if (role === "UNASSIGNED") {
    return {
      NOT: {
        companyRoles: {
          some: {
            role: { is: { code: { in: SYSTEM_ROLE_CODES } } },
          },
        },
      },
    };
  }

  return {};
};

const companyMembershipWhere = (companyId) => ({
  OR: [
    { companyRoles: { some: { companyId } } },
    { person: { is: { employee: { is: { companyId } } } } },
    { positionScopes: { some: { companyId } } },
  ],
});

const userWhere = (query) => {
  const conditions = [];

  if (query.status === "ACTIVE" || query.status === "INACTIVE") {
    conditions.push({ isActive: query.status === "ACTIVE" });
  }
  if (query.companyId) {
    conditions.push(companyMembershipWhere(query.companyId));
  }
  if (query.role) {
    conditions.push(roleWhere(query.role));
  }
  const search = searchWhere(query.search);
  if (Object.keys(search).length > 0) {
    conditions.push(search);
  }

  return conditions.length > 0 ? { AND: conditions } : {};
};

const recordFailedOperation = async (
  fastify,
  { action, targetUserId, actorUserId, ipAddress, userAgent, error },
) => {
  return writeFailedAuditEvent(
    fastify,
    {
      companyId: null,
      actorUserId,
      action,
      entityType: "USER",
      entityId: targetUserId ?? null,
      ipAddress,
      userAgent,
    },
    error,
  );
};

const findUserOrThrow = async (tx, userId) => {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: userSelect,
  });
  if (!user) {
    throw createError("کاربر پیدا نشد", 404, "USER_NOT_FOUND");
  }
  return user;
};

export const listGlobalUsers = async (fastify, query = {}) => {
  const { page, limit, skip } = getPagination(query);
  const where = userWhere(query);
  const sortOrder = query.sortOrder === "desc" ? "desc" : "asc";
  const sortField =
    query.sortBy === "username"
      ? "username"
      : query.sortBy === "email"
        ? "email"
        : query.sortBy === "status"
          ? "isActive"
          : query.sortBy === "lastLoginAt"
            ? "lastLoginAt"
            : "createdAt";

  const [users, total] = await Promise.all([
    fastify.prisma.user.findMany({
      where,
      orderBy: [{ [sortField]: sortOrder }, { id: "asc" }],
      skip,
      take: limit,
      select: userSelect,
    }),
    fastify.prisma.user.count({ where }),
  ]);

  return {
    data: users.map(toUserRecord),
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const getGlobalUser = async (fastify, userId) => {
  const user = await fastify.prisma.user.findUnique({
    where: { id: userId },
    select: userSelect,
  });
  if (!user) {
    throw createError("کاربر پیدا نشد", 404, "USER_NOT_FOUND");
  }
  return toUserRecord(user);
};

export const createGlobalUser = async (
  fastify,
  {
    person: personInput,
    user: userInput,
    companyId,
    roleCode,
    actorUserId,
    ipAddress,
    userAgent,
  },
) => {
  let targetUserId;
  try {
    const firstName = normalizeText(personInput.firstName);
    const lastName = normalizeText(personInput.lastName);
    const phone = normalizeNullableText(personInput.phone);
    const username = normalizeText(userInput.username);
    const email = normalizeEmail(userInput.email);

    if (!firstName || !lastName || !username || !email || !userInput.password) {
      throw createError(
        "نام، نام خانوادگی و مشخصات حساب کاربری الزامی هستند",
        400,
        "REQUIRED_FIELD_EMPTY",
      );
    }
    if (Buffer.byteLength(userInput.password, "utf8") > 72) {
      throw createError(
        "رمز عبور نباید بیشتر از ۷۲ بایت باشد",
        400,
        "PASSWORD_TOO_LONG",
      );
    }

    if (Boolean(companyId) !== Boolean(roleCode)) {
      throw createError(
        "برای تخصیص کاربر به شرکت، انتخاب هم‌زمان شرکت و نقش الزامی است",
        400,
        "COMPANY_ROLE_PAIR_REQUIRED",
      );
    }

    if (companyId) {
      if (!COMPANY_ROLE_CODES.includes(roleCode)) {
        throw createError(
          "فقط نقش‌های مجاز شرکت قابل تخصیص هستند",
          400,
          "INVALID_SYSTEM_ROLE",
        );
      }
      const created = await createCompanyUser(fastify, {
        companyId,
        person: { firstName, lastName, phone },
        user: { username, email, password: userInput.password },
        roleCode,
        createdById: actorUserId,
        ipAddress,
        userAgent,
      });
      targetUserId = created.user.id;
    } else {
      const passwordHash = await hashPassword(userInput.password);
      const created = await fastify.prisma.$transaction(async (tx) => {
        const person = await tx.person.create({
          data: { firstName, lastName, phone },
          select: { id: true },
        });
        const user = await tx.user.create({
          data: {
            personId: person.id,
            username,
            email,
            passwordHash,
            isActive: true,
          },
          select: { id: true },
        });
        await writeAuditEvent(tx, {
          companyId: null,
          actorUserId,
          action: "SUPER_ADMIN_USER_CREATED",
          entityType: "USER",
          entityId: user.id,
          newValues: {
              username,
              email,
              companyId: null,
          },
          ipAddress,
          userAgent,
        });
        return user;
      });
      targetUserId = created.id;
    }
  } catch (error) {
    await recordFailedOperation(fastify, {
      action: "SUPER_ADMIN_USER_CREATE_FAILED",
      targetUserId,
      actorUserId,
      ipAddress,
      userAgent,
      error,
    });
    mapCreateError(error);
  }

  return getGlobalUser(fastify, targetUserId);
};

export const updateGlobalUser = async (
  fastify,
  {
    userId,
    person: personInput = {},
    user: userInput = {},
    actorUserId,
    ipAddress,
    userAgent,
  },
) => {
  try {
    const firstName =
      personInput.firstName === undefined
        ? undefined
        : normalizeText(personInput.firstName);
    const lastName =
      personInput.lastName === undefined
        ? undefined
        : normalizeText(personInput.lastName);
    const email =
      userInput.email === undefined ? undefined : normalizeEmail(userInput.email);
    const username =
      userInput.username === undefined
        ? undefined
        : normalizeText(userInput.username);

    if (firstName === "" || lastName === "" || email === "" || username === "") {
      throw createError(
        "نام، نام خانوادگی و اطلاعات حساب نمی‌توانند خالی باشند",
        400,
        "REQUIRED_FIELD_EMPTY",
      );
    }

    const result = await fastify.prisma.$transaction(async (tx) => {
      const current = await findUserOrThrow(tx, userId);
      const personData = {};
      if (firstName !== undefined) personData.firstName = firstName;
      if (lastName !== undefined) personData.lastName = lastName;
      if (Object.prototype.hasOwnProperty.call(personInput, "phone")) {
        personData.phone = normalizeNullableText(personInput.phone);
      }

      const userData = {};
      if (email !== undefined) userData.email = email;
      if (username !== undefined) userData.username = username;
      if (userInput.isActive !== undefined) {
        if (current.isActive && !userInput.isActive) {
          await assertCanDeactivateUser(tx, userId);
        }
        userData.isActive = userInput.isActive;
      }

      if (Object.keys(personData).length > 0) {
        await tx.person.update({
          where: { id: current.personId },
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

      const action =
        userData.isActive === false
          ? "SUPER_ADMIN_USER_DEACTIVATED"
          : userData.isActive === true
            ? "SUPER_ADMIN_USER_ACTIVATED"
            : "SUPER_ADMIN_USER_UPDATED";
      await writeAuditEvent(tx, {
        companyId: null,
        actorUserId,
        action,
        entityType: "USER",
        entityId: userId,
        oldValues: {
            isActive: current.isActive,
            email: current.email,
            username: current.username,
        },
        newValues: {
            ...userData,
            ...(Object.keys(personData).length
              ? { person: personData }
              : {}),
        },
        ipAddress,
        userAgent,
      });

      if (revokedSessionCount > 0) {
        await writeAuditEvent(tx, {
          companyId: null,
          actorUserId,
          action: "SUPER_ADMIN_SESSIONS_REVOKED",
          entityType: "USER",
          entityId: userId,
          newValues: { revokedSessionCount },
          ipAddress,
          userAgent,
        });
      }

      return findUserOrThrow(tx, userId);
    }, { isolationLevel: "Serializable" });

    return toUserRecord(result);
  } catch (error) {
    const operationError =
      userInput.isActive === false
        ? await mapLastSuperAdminConflict(fastify.prisma, error)
        : error;
    await recordFailedOperation(fastify, {
      action: "SUPER_ADMIN_USER_UPDATE_FAILED",
      targetUserId: userId,
      actorUserId,
      ipAddress,
      userAgent,
      error: operationError,
    });
    mapCreateError(operationError);
  }
};

export const setGlobalSuperAdminRole = async (
  fastify,
  { userId, isSuperAdmin, actorUserId, ipAddress, userAgent },
) => {
  try {
    const result = await fastify.prisma.$transaction(async (tx) => {
      const user = await findUserOrThrow(tx, userId);
      const assignment = user.companyRoles.find(
        (row) => row.companyId === null && row.role?.code === "SUPER_ADMIN",
      );
      const currentlySuperAdmin = Boolean(assignment);

      if (currentlySuperAdmin === isSuperAdmin) {
        return user;
      }

      if (isSuperAdmin && !user.isActive) {
        throw createError(
          "برای اعطای نقش Super Admin ابتدا حساب را فعال کنید",
          409,
          "USER_DISABLED",
        );
      }

      if (!isSuperAdmin) {
        await assertCanRemoveSuperAdminRole(tx, {
          userId,
          isActive: user.isActive,
        });
      }

      if (isSuperAdmin) {
        const role = await tx.role.findFirst({
          where: { companyId: null, code: "SUPER_ADMIN" },
          select: { id: true },
        });
        if (!role) {
          throw createError(
            "نقش Super Admin در سیستم تعریف نشده است",
            500,
            "SYSTEM_ROLE_NOT_FOUND",
          );
        }
        await tx.userCompanyRole.create({
          data: { userId, companyId: null, roleId: role.id },
        });
      } else {
        await tx.userCompanyRole.delete({
          where: { id: assignment.id },
        });
      }

      await writeAuditEvent(tx, {
        companyId: null,
        actorUserId,
        action: isSuperAdmin
          ? "SUPER_ADMIN_ROLE_GRANTED"
          : "SUPER_ADMIN_ROLE_REVOKED",
        entityType: "USER",
        entityId: userId,
        oldValues: { isSuperAdmin: currentlySuperAdmin },
        newValues: { isSuperAdmin },
        ipAddress,
        userAgent,
      });

      return findUserOrThrow(tx, userId);
    }, { isolationLevel: "Serializable" });

    return toUserRecord(result);
  } catch (error) {
    const operationError = isSuperAdmin
      ? error
      : await mapLastSuperAdminConflict(fastify.prisma, error);
    await recordFailedOperation(fastify, {
      action: "SUPER_ADMIN_ROLE_CHANGE_FAILED",
      targetUserId: userId,
      actorUserId,
      ipAddress,
      userAgent,
      error: operationError,
    });
    mapCreateError(operationError);
  }
};

export const listUserAuditLogs = async (
  fastify,
  { userId, page: requestedPage, limit: requestedLimit },
) => {
  const exists = await fastify.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!exists) {
    throw createError("کاربر پیدا نشد", 404, "USER_NOT_FOUND");
  }

  const { page, limit, skip } = getPagination({
    page: requestedPage,
    limit: requestedLimit,
  });
  const where = { entityType: "USER", entityId: userId };
  const [logs, total] = await Promise.all([
    fastify.prisma.auditLog.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip,
      take: limit,
      select: {
        id: true,
        action: true,
        createdAt: true,
        user: { select: { id: true, username: true } },
        company: { select: { id: true, name: true } },
      },
    }),
    fastify.prisma.auditLog.count({ where }),
  ]);

  return { data: logs, pagination: getPaginationMeta(total, page, limit) };
};

export const listCompanyOptions = async (fastify, query = {}) => {
  const { page, limit, skip } = getPagination(query);
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const where = {
    ...(query.status === "ACTIVE"
      ? { isActive: true }
      : query.status === "INACTIVE"
        ? { isActive: false }
        : {}),
    ...(search
      ? { name: { contains: search, mode: "insensitive" } }
      : {}),
  };
  const [companies, total] = await Promise.all([
    fastify.prisma.company.findMany({
      where,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      skip,
      take: limit,
      select: companySelect,
    }),
    fastify.prisma.company.count({ where }),
  ]);

  return {
    data: companies,
    pagination: getPaginationMeta(total, page, limit),
  };
};
