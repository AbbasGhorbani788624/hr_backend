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
  writeAuditEvent,
  writeFailedAuditEvent,
} from "../audit-logs/audit-log.service.js";
import { ensureDefaultOrganizationalLevels } from "../../departments/organizational-level.service.js";

const companySelect = {
  id: true,
  name: true,
  isActive: true,
  region: true,
  industry: true,
  subIndustry: true,
  country: true,
  province: true,
  industryStrategicGoals: true,
  industryMission: true,
  industryKpi: true,
  strategicGoals: true,
  mission: true,
  vision: true,
  kpi: true,
  description: true,
  homeAlignmentPersonPercent: true,
  homeAlignmentUnitPercent: true,
  homeAlignmentOrganizationPercent: true,
  createdAt: true,
  updatedAt: true,
};

const companyTextFields = [
  "name",
  "region",
  "industry",
  "subIndustry",
  "country",
  "province",
  "industryStrategicGoals",
  "industryMission",
  "industryKpi",
  "strategicGoals",
  "mission",
  "vision",
  "kpi",
  "description",
];

const requiredCompanyFields = ["name", "industry"];

const companyAdminRelationSelect = {
  userCompanyRoles: {
    where: {
      role: {
        is: {
          companyId: null,
          code: "COMPANY_ADMIN",
        },
      },
    },
    orderBy: { createdAt: "asc" },
    take: 1,
    select: {
      user: {
        select: {
          id: true,
          username: true,
          email: true,
          isActive: true,
          person: {
            select: {
              firstName: true,
              lastName: true,
            },
          },
        },
      },
    },
  },
  _count: {
    select: {
      employees: {
        where: {
          person: { user: { isNot: null } },
        },
      },
    },
  },
};

const companyRecordWithRelations = {
  ...companySelect,
  ...companyAdminRelationSelect,
};

const toCompanyRecord = (company) => {
  const { userCompanyRoles = [], _count = {}, ...record } = company;
  const adminUser = userCompanyRoles[0]?.user;

  return {
    ...record,
    primaryAdmin: adminUser
      ? {
          id: adminUser.id,
          username: adminUser.username,
          email: adminUser.email,
          isActive: adminUser.isActive,
          name: [adminUser.person?.firstName, adminUser.person?.lastName]
            .filter(Boolean)
            .join(" "),
        }
      : null,
    userCount: _count.employees ?? 0,
  };
};

const assertUniqueCompanyName = async (tx, name, excludedCompanyId) => {
  const existing = await tx.company.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(excludedCompanyId ? { id: { not: excludedCompanyId } } : {}),
    },
    select: { id: true },
  });

  if (existing) {
    throw createError(
      "شرکتی با این نام قبلاً ثبت شده است",
      409,
      "COMPANY_ALREADY_EXISTS",
    );
  }
};

const resolveCompanyNameConflict = async (
  fastify,
  error,
  name,
  excludedCompanyId,
) => {
  if (error.code !== "P2034" || !name) {
    return error;
  }

  const existing = await fastify.prisma.company.findFirst({
    where: {
      name: { equals: name, mode: "insensitive" },
      ...(excludedCompanyId ? { id: { not: excludedCompanyId } } : {}),
    },
    select: { id: true },
  });

  return existing
    ? createError(
        "شرکتی با این نام قبلاً ثبت شده است",
        409,
        "COMPANY_ALREADY_EXISTS",
      )
    : error;
};

const recordFailedCompanyOperation = async (
  fastify,
  { action, companyId, actorUserId, ipAddress, userAgent, error },
) => {
  return writeFailedAuditEvent(
    fastify,
    {
      companyId: null,
      actorUserId,
      action,
      entityType: "COMPANY",
      entityId: companyId ?? null,
      ipAddress,
      userAgent,
    },
    error,
  );
};

const clampPercent = (value, fieldName) => {
  if (value === undefined || value === null) {
    return undefined;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw createError(
      `${fieldName} باید بین ۰ تا ۱۰۰ باشد`,
      400,
      "INVALID_HOME_ALIGNMENT_PERCENT",
    );
  }
  return Math.round(n);
};

const homeAlignmentFields = [
  "homeAlignmentPersonPercent",
  "homeAlignmentUnitPercent",
  "homeAlignmentOrganizationPercent",
];

const normalizeCompanyData = (input) => {
  const data = {};

  let homeAlignmentTouched = false;
  for (const field of homeAlignmentFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) {
      continue;
    }
    data[field] = clampPercent(input[field], field);
    homeAlignmentTouched = true;
  }
  if (homeAlignmentTouched) {
    data._markHomeManagementIndicatorsConfigured = true;
  }

  for (const field of companyTextFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) {
      continue;
    }

    const value = input[field];
    if (field === "region") {
      data[field] = value;
      continue;
    }

    const normalizedValue = requiredCompanyFields.includes(field)
      ? normalizeText(value)
      : normalizeNullableText(value);

    if (requiredCompanyFields.includes(field) && !normalizedValue) {
      throw createError(
        field === "name"
          ? "نام شرکت نمی‌تواند خالی باشد"
          : "صنعت شرکت نمی‌تواند خالی باشد",
        400,
        field === "name" ? "INVALID_COMPANY_NAME" : "INVALID_COMPANY_INDUSTRY",
      );
    }

    data[field] = normalizedValue;
  }

  return data;
};

const companySearchWhere = (search) => {
  const normalizedSearch = typeof search === "string" ? search.trim() : "";

  if (!normalizedSearch) {
    return {};
  }

  const searchFields = [
    { name: { contains: normalizedSearch, mode: "insensitive" } },
    { industry: { contains: normalizedSearch, mode: "insensitive" } },
    { subIndustry: { contains: normalizedSearch, mode: "insensitive" } },
    { country: { contains: normalizedSearch, mode: "insensitive" } },
    { province: { contains: normalizedSearch, mode: "insensitive" } },
  ];

  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(normalizedSearch)) {
    searchFields.push({ id: normalizedSearch });
  }

  searchFields.push({
    userCompanyRoles: {
      some: {
        role: {
          is: { companyId: null, code: "COMPANY_ADMIN" },
        },
        user: {
          is: {
            OR: [
              { username: { contains: normalizedSearch, mode: "insensitive" } },
              { email: { contains: normalizedSearch, mode: "insensitive" } },
              {
                person: {
                  is: {
                    firstName: {
                      contains: normalizedSearch,
                      mode: "insensitive",
                    },
                  },
                },
              },
              {
                person: {
                  is: {
                    lastName: {
                      contains: normalizedSearch,
                      mode: "insensitive",
                    },
                  },
                },
              },
            ],
          },
        },
      },
    },
  });

  return {
    OR: searchFields,
  };
};

export const createCompanyWithAdmin = async (
  fastify,
  {
    company: companyInput,
    admin: adminInput,
    createdById,
    ipAddress,
    userAgent,
  },
) => {
  let companyName;
  let industry;
  let subIndustry;
  let firstName;
  let lastName;
  let email;
  let username;
  let passwordHash;

  try {
    const companyData = normalizeCompanyData(companyInput);
    companyName = companyData.name;
    industry = companyData.industry;
    subIndustry = companyData.subIndustry;

    if (!companyName || !industry) {
      throw createError(
        "نام شرکت و صنعت الزامی هستند",
        400,
        "REQUIRED_FIELD_EMPTY",
      );
    }

    if (adminInput) {
      firstName = normalizeText(adminInput.firstName);
      lastName = normalizeText(adminInput.lastName);
      email = normalizeEmail(adminInput.email);
      username = normalizeText(adminInput.username);

      if (
        !firstName ||
        !lastName ||
        !username ||
        !email ||
        !adminInput.password
      ) {
        throw createError(
          "نام، نام خانوادگی و اطلاعات حساب ادمین الزامی هستند",
          400,
          "REQUIRED_FIELD_EMPTY",
        );
      }

      if (Buffer.byteLength(adminInput.password, "utf8") > 72) {
        throw createError(
          "رمز عبور نباید بیشتر از ۷۲ بایت باشد",
          400,
          "PASSWORD_TOO_LONG",
        );
      }

      passwordHash = await hashPassword(adminInput.password);
    }

    return await fastify.prisma.$transaction(async (tx) => {
      await assertUniqueCompanyName(tx, companyName);

      let companyAdminRole;
      if (adminInput) {
        companyAdminRole = await tx.role.findFirst({
          where: {
            companyId: null,
            code: "COMPANY_ADMIN",
          },
          select: { id: true },
        });

        if (!companyAdminRole) {
          throw createError(
            "نقش مدیر شرکت در سیستم تعریف نشده است",
            500,
            "SYSTEM_ROLE_NOT_FOUND",
          );
        }
      }

      const company = await tx.company.create({
        data: companyData,
        select: companySelect,
      });

      await ensureDefaultOrganizationalLevels(tx, company.id);

      let admin;
      if (adminInput) {
        const person = await tx.person.create({
          data: {
            firstName,
            lastName,
            phone: normalizeNullableText(adminInput.phone),
          },
          select: { id: true },
        });

        admin = await tx.user.create({
          data: {
            personId: person.id,
            username,
            email,
            passwordHash,
            isActive: true,
          },
          select: { id: true },
        });

        await tx.employee.create({
          data: {
            companyId: company.id,
            personId: person.id,
          },
        });

        await tx.userCompanyRole.create({
          data: {
            userId: admin.id,
            companyId: company.id,
            roleId: companyAdminRole.id,
          },
        });
      }

      await writeAuditEvent(tx, {
        companyId: company.id,
        actorUserId: createdById,
        action: "COMPANY_CREATED",
        entityType: "COMPANY",
        entityId: company.id,
        newValues: {
            name: company.name,
            industry,
            subIndustry,
            region: company.region,
            adminUserId: admin?.id ?? null,
        },
        ipAddress,
        userAgent,
      });

      if (admin) {
        await writeAuditEvent(tx, {
          companyId: company.id,
          actorUserId: createdById,
          action: "COMPANY_ADMIN_CREATED",
          entityType: "USER",
          entityId: admin.id,
          newValues: {
            companyId: company.id,
            roleCode: "COMPANY_ADMIN",
          },
          ipAddress,
          userAgent,
        });
      }

      return company;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const operationError = await resolveCompanyNameConflict(
      fastify,
      error,
      companyName,
    );
    await recordFailedCompanyOperation(fastify, {
      action: "COMPANY_CREATE_FAILED",
      actorUserId: createdById,
      ipAddress,
      userAgent,
      error: operationError,
    });
    mapCreateError(operationError);
  }
};

export const getCompanies = async (fastify, query) => {
  const { page, limit, skip } = getPagination(query);
  const statusFilter =
    query.status === "ALL"
      ? {}
      : { isActive: query.status !== "INACTIVE" };
  const where = {
    ...statusFilter,
    ...companySearchWhere(query.search),
  };
  const sortOrder = query.sortOrder === "asc" ? "asc" : "desc";
  const sortField =
    query.sortBy === "name"
      ? "name"
      : query.sortBy === "status"
        ? "isActive"
        : query.sortBy === "updatedAt"
          ? "updatedAt"
          : "createdAt";

  const [companies, total] = await Promise.all([
    fastify.prisma.company.findMany({
      where,
      orderBy: [{ [sortField]: sortOrder }, { id: "asc" }],
      skip,
      take: limit,
      select: companyRecordWithRelations,
    }),
    fastify.prisma.company.count({ where }),
  ]);

  return {
    data: companies.map(toCompanyRecord),
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const getCompany = async (fastify, companyId) => {
  const company = await fastify.prisma.company.findUnique({
    where: { id: companyId },
    select: companyRecordWithRelations,
  });

  if (!company) {
    throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
  }

  return toCompanyRecord(company);
};

export const updateCompany = async (
  fastify,
  {
    companyId,
    company: companyInput,
    updatedById,
    ipAddress,
    userAgent,
  },
) => {
  let companyName;
  try {
    const data = normalizeCompanyData(companyInput);
    const markHomeIndicatorsConfigured = Boolean(
      data._markHomeManagementIndicatorsConfigured,
    );
    delete data._markHomeManagementIndicatorsConfigured;
    companyName = data.name;

    return await fastify.prisma.$transaction(async (tx) => {
      const currentCompany = await tx.company.findUnique({
        where: { id: companyId },
        select: companySelect,
      });

      if (!currentCompany) {
        throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
      }

      if (data.name) {
        await assertUniqueCompanyName(tx, data.name, companyId);
      }

      const updatedCompany = await tx.company.update({
        where: { id: companyId },
        data,
        select: companySelect,
      });

      if (markHomeIndicatorsConfigured) {
        await tx.$executeRaw`
          UPDATE companies
          SET home_management_indicators_configured = true
          WHERE id = ${companyId}::uuid
        `;
      }

      await writeAuditEvent(tx, {
        companyId,
        actorUserId: updatedById,
        action: "COMPANY_UPDATED",
        entityType: "COMPANY",
        entityId: companyId,
        oldValues: Object.fromEntries(
            Object.keys(data).map((field) => [field, currentCompany[field]]),
        ),
        newValues: data,
        ipAddress,
        userAgent,
      });

      return updatedCompany;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    const operationError = await resolveCompanyNameConflict(
      fastify,
      error,
      companyName,
      companyId,
    );
    await recordFailedCompanyOperation(fastify, {
      action: "COMPANY_UPDATE_FAILED",
      companyId,
      actorUserId: updatedById,
      ipAddress,
      userAgent,
      error: operationError,
    });
    mapCreateError(operationError);
  }
};

export const setCompanyActiveStatus = async (
  fastify,
  { companyId, isActive, updatedById, ipAddress, userAgent },
) => {
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const company = await tx.company.findUnique({
        where: { id: companyId },
        select: { id: true, name: true, isActive: true },
      });

      if (!company) {
        throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
      }

      if (company.isActive === isActive) {
        return company;
      }

      const updatedCompany = await tx.company.update({
        where: { id: companyId },
        data: { isActive },
        select: { id: true, name: true, isActive: true },
      });

      await writeAuditEvent(tx, {
        companyId,
        actorUserId: updatedById,
        action: isActive ? "COMPANY_REACTIVATED" : "COMPANY_DEACTIVATED",
        entityType: "COMPANY",
        entityId: companyId,
        oldValues: { isActive: company.isActive },
        newValues: { isActive },
        ipAddress,
        userAgent,
      });

      return updatedCompany;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    await recordFailedCompanyOperation(fastify, {
      action: isActive
        ? "COMPANY_REACTIVATION_FAILED"
        : "COMPANY_DEACTIVATION_FAILED",
      companyId,
      actorUserId: updatedById,
      ipAddress,
      userAgent,
      error,
    });
    throw error;
  }
};

export const getCompanyAuditLogs = async (
  fastify,
  { companyId, page: requestedPage, limit: requestedLimit },
) => {
  const company = await fastify.prisma.company.findUnique({
    where: { id: companyId },
    select: { id: true },
  });
  if (!company) {
    throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
  }

  const { page, limit, skip } = getPagination({
    page: requestedPage,
    limit: requestedLimit,
  });
  const where = {
    action: { startsWith: "COMPANY_" },
    OR: [
      { companyId },
      { entityType: "COMPANY", entityId: companyId },
    ],
  };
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
      },
    }),
    fastify.prisma.auditLog.count({ where }),
  ]);

  return {
    data: logs,
    pagination: getPaginationMeta(total, page, limit),
  };
};
