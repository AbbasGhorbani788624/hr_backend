import { createError } from "../../errors/error.js";
import { isCompanyAdmin } from "../rbac/rbac.service.js";

const assertCompanyAdmin = async (tx, userId, companyId) => {
  if (!(await isCompanyAdmin(tx, userId, companyId))) {
    throw createError(
      "مشاهده یا ویرایش پروفایل شرکت فقط برای مدیر شرکت مجاز است",
      403,
      "COMPANY_ADMIN_REQUIRED",
    );
  }
};

const profileSelect = {
  id: true,
  name: true,
  region: true,
  industry: true,
  subIndustry: true,
  industryStrategicGoals: true,
  industryMission: true,
  industryKpi: true,
  strategicGoals: true,
  mission: true,
  vision: true,
  kpi: true,
  description: true,
};

const editableFields = [
  "name",
  "region",
  "industry",
  "subIndustry",
  "industryStrategicGoals",
  "industryMission",
  "industryKpi",
  "strategicGoals",
  "mission",
  "vision",
  "kpi",
  "description",
];

const requiredTextFields = ["name", "industry"];

const findCompanyProfile = async (prisma, companyId) => {
  const company = await prisma.company.findUnique({
    where: { id: companyId },
    select: profileSelect,
  });

  if (!company) {
    throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
  }

  return company;
};

const normalizeProfileData = (input) => {
  const data = {};

  for (const field of editableFields) {
    if (!Object.prototype.hasOwnProperty.call(input, field)) {
      continue;
    }

    const value = input[field];

    if (typeof value === "string") {
      const normalizedValue = value.trim();

      if (requiredTextFields.includes(field) && !normalizedValue) {
        throw createError(
          field === "name"
            ? "نام شرکت نمی‌تواند خالی باشد"
            : "صنعت شرکت نمی‌تواند خالی باشد",
          400,
          field === "name"
            ? "INVALID_COMPANY_NAME"
            : "INVALID_COMPANY_INDUSTRY",
        );
      }

      data[field] = normalizedValue;
    } else {
      data[field] = value;
    }
  }

  return data;
};

const handlePrismaError = (error) => {
  if (error?.code === "P2025") {
    throw createError("شرکت پیدا نشد", 404, "COMPANY_NOT_FOUND");
  }

  if (error?.code === "P2002") {
    throw createError(
      "اطلاعات واردشده با اطلاعات موجود تداخل دارد",
      409,
      "DUPLICATE_COMPANY_DATA",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      "اطلاعات وابسته به شرکت معتبر نیست",
      409,
      "COMPANY_RELATION_CONFLICT",
    );
  }

  throw error;
};

export const getCompanyProfile = async (fastify, userId, companyId) => {
  await assertCompanyAdmin(fastify.prisma, userId, companyId);

  return findCompanyProfile(fastify.prisma, companyId);
};

export const updateCompanyProfile = async (
  fastify,
  userId,
  companyId,
  input,
) => {
  const data = normalizeProfileData(input);

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await assertCompanyAdmin(tx, userId, companyId);

      return tx.company.update({
        where: {
          id: companyId,
        },
        data,
        select: profileSelect,
      });
    });
  } catch (error) {
    handlePrismaError(error);
  }
};
