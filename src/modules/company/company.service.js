import { hashPassword } from "../../utils/auth.js";
import { createError } from "../../errors/error.js";
import { getPagination, getPaginationMeta } from "../../utils/pagination.js";
import {
  normalizeEmail,
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";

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

const normalizeCompanyData = (input) => {
  const data = {};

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

  return {
    OR: [
      { name: { contains: normalizedSearch, mode: "insensitive" } },
      { industry: { contains: normalizedSearch, mode: "insensitive" } },
      { subIndustry: { contains: normalizedSearch, mode: "insensitive" } },
      { country: { contains: normalizedSearch, mode: "insensitive" } },
      { province: { contains: normalizedSearch, mode: "insensitive" } },
    ],
  };
};

const mapCreateError = (error) => {
  if (error.code === "P2002") {
    const target = error.meta?.target;
    const fields = Array.isArray(target)
      ? target
      : typeof target === "string"
        ? [target]
        : [];

    if (fields.some((field) => field.includes("username"))) {
      throw createError(
        "نام کاربری قبلاً ثبت شده است",
        409,
        "USERNAME_ALREADY_EXISTS",
      );
    }

    if (fields.some((field) => field.includes("email"))) {
      throw createError("ایمیل قبلاً ثبت شده است", 409, "EMAIL_ALREADY_EXISTS");
    }

    throw createError("اطلاعات تکراری است", 409, "DUPLICATE_RECORD");
  }

  if (error.code === "P2003") {
    throw createError(
      "اطلاعات ارجاعی انتخاب‌شده معتبر نیست",
      400,
      "INVALID_REFERENCE",
    );
  }

  throw error;
};

export const createCompanyWithAdmin = async (
  fastify,
  { company: companyInput, admin: adminInput, createdById, ipAddress },
) => {
  const companyData = normalizeCompanyData(companyInput);
  const companyName = companyData.name;
  const industry = companyData.industry;
  const subIndustry = companyData.subIndustry;
  const firstName = adminInput.firstName.trim();
  const lastName = adminInput.lastName.trim();
  const email = normalizeEmail(adminInput.email);
  const username = normalizeText(adminInput.username);

  if (
    !companyName ||
    !industry ||
    !firstName ||
    !lastName ||
    !username ||
    !email
  ) {
    throw createError(
      "نام شرکت، صنعت و مشخصات ادمین نمی‌توانند خالی باشند",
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

  const companyAdminRole = await fastify.prisma.role.findFirst({
    where: {
      companyId: null,
      code: "COMPANY_ADMIN",
    },
    select: {
      id: true,
    },
  });

  if (!companyAdminRole) {
    throw createError(
      "نقش مدیر شرکت در سیستم تعریف نشده است",
      500,
      "SYSTEM_ROLE_NOT_FOUND",
    );
  }

  // Hash password outside transaction
  const passwordHash = await hashPassword(adminInput.password);

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      // Create company
      const company = await tx.company.create({
        data: companyData,
        select: companySelect,
      });

      // Create person
      const person = await tx.person.create({
        data: {
          firstName,
          lastName,
          phone: adminInput.phone?.trim() || null,
        },
        select: {
          id: true,
        },
      });

      // Create admin user
      const admin = await tx.user.create({
        data: {
          personId: person.id,
          username,
          email,
          passwordHash,
          isActive: true,
        },
        select: {
          id: true,
        },
      });

      await tx.employee.create({
        data: {
          companyId: company.id,
          personId: person.id,
        },
      });

      // Assign COMPANY_ADMIN role
      await tx.userCompanyRole.create({
        data: {
          userId: admin.id,
          companyId: company.id,
          roleId: companyAdminRole.id,
        },
      });

      // Create audit log
      await tx.auditLog.create({
        data: {
          companyId: company.id,
          userId: createdById,
          action: "COMPANY_CREATED",
          entityType: "COMPANY",
          entityId: company.id,
          newValues: {
            name: company.name,
            industry,
            subIndustry,
            region: company.region,
            adminUserId: admin.id,
          },
          ipAddress,
        },
      });

      return company;
    });
  } catch (error) {
    mapCreateError(error);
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

  const [companies, total] = await Promise.all([
    fastify.prisma.company.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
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

export const getCompany = async (fastify, companyId) => {
  const company = await fastify.prisma.company.findUnique({
    where: { id: companyId },
    select: companySelect,
  });

  if (!company) {
    throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
  }

  return company;
};

export const updateCompany = async (
  fastify,
  { companyId, company: companyInput, updatedById, ipAddress },
) => {
  const data = normalizeCompanyData(companyInput);

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      const currentCompany = await tx.company.findUnique({
        where: { id: companyId },
        select: companySelect,
      });

      if (!currentCompany) {
        throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
      }

      const updatedCompany = await tx.company.update({
        where: { id: companyId },
        data,
        select: companySelect,
      });

      await tx.auditLog.create({
        data: {
          companyId,
          userId: updatedById,
          action: "COMPANY_UPDATED",
          entityType: "COMPANY",
          entityId: companyId,
          oldValues: Object.fromEntries(
            Object.keys(data).map((field) => [field, currentCompany[field]]),
          ),
          newValues: data,
          ipAddress,
        },
      });

      return updatedCompany;
    });
  } catch (error) {
    mapCreateError(error);
  }
};

export const setCompanyActiveStatus = async (
  fastify,
  { companyId, isActive, updatedById, ipAddress },
) => {
  return fastify.prisma.$transaction(async (tx) => {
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

    await tx.auditLog.create({
      data: {
        companyId,
        userId: updatedById,
        action: isActive ? "COMPANY_REACTIVATED" : "COMPANY_DEACTIVATED",
        entityType: "COMPANY",
        entityId: companyId,
        oldValues: { isActive: company.isActive },
        newValues: { isActive },
        ipAddress,
      },
    });

    return updatedCompany;
  });
};

export const createCompanyUser = async (
  fastify,
  {
    companyId,
    person: personInput,
    user: userInput,
    roleCode,
    createdById,
    ipAddress,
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

      await tx.auditLog.create({
        data: {
          companyId,
          userId: createdById,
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
        },
      });

      return { employee, user, person, roleCode };
    });
  } catch (error) {
    mapCreateError(error);
  }
};
