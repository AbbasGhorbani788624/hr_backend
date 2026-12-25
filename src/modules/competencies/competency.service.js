import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import { getPaginationMeta } from "../../utils/pagination.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import {
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";
import {
  BLOCKING_COMPETENCY_EXPECTATION_STATUSES,
  buildCompetencyInUsePayload,
  collectCompetencyDependencies,
  competencyHasBlockingReferences,
  purgeExpectationJunctionRowsForCompetencyDelete,
} from "./competencyDependencies.js";

const blockingExpectationCount = {
  where: { status: { in: BLOCKING_COMPETENCY_EXPECTATION_STATUSES } },
};

const competencySelect = {
  id: true,
  companyId: true,
  categoryId: true,
  code: true,
  name: true,
  description: true,
  competencyType: true,
  measurementMethod: true,
  status: true,
  _count: {
    select: {
      levels: true,
    },
  },
};

const competencyWithDependenciesSelect = {
  ...competencySelect,
  _count: {
    select: {
      levels: true,
      jobCompetencies: blockingExpectationCount,
      jobCareerPathCompetencies: true,
      positionCompetencies: blockingExpectationCount,
      companyCompetencies: blockingExpectationCount,
      departmentCompetencies: blockingExpectationCount,
      personCompetencies: true,
      employeeCompetencies: true,
      developmentPlans: true,
      profileCompetencyEntries: true,
    },
  },
};

const throwDatabaseError = (error, operation) => {
  if (error?.code === "P2002") {
    throw createError(
      "کد شایستگی در این شرکت قبلاً ثبت شده است",
      409,
      "COMPETENCY_CODE_ALREADY_EXISTS",
    );
  }

  const message = error?.message ?? "";
  if (
    operation === "delete" &&
    (error?.code === "P2003" ||
      message.includes("violates foreign key") ||
      message.includes("23001"))
  ) {
    throw createError(
      "شایستگی دارای سوابق یا وابستگی است و حذف آن مجاز نیست",
      409,
      "COMPETENCY_IN_USE",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      "دسته‌بندی انتخاب‌شده متعلق به این شرکت نیست یا معتبر نیست",
      400,
      "INVALID_CATEGORY",
    );
  }

  if (error?.code === "P2025") {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }

  throw error;
};

const validateCategory = async (prisma, companyId, categoryId) => {
  if (categoryId == null) return;

  const category = await prisma.competencyCategory.findFirst({
    where: { id: categoryId, companyId },
    select: { id: true },
  });

  if (!category) {
    throw createError(
      "دسته‌بندی انتخاب‌شده متعلق به این شرکت نیست یا معتبر نیست",
      400,
      "INVALID_CATEGORY",
    );
  }
};

const findCompetency = async (prisma, companyId, id) => {
  const competency = await prisma.competency.findFirst({
    where: { id, companyId },
    select: competencySelect,
  });

  if (!competency) {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }

  return competency;
};

export const listCompetencies = async (
  fastify,
  { companyId, status, search, page = 1, limit = 10 },
) => {
  const skip = (page - 1) * limit;
  const where = {
    companyId,
    ...(status ? { status } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { code: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [data, total] = await Promise.all([
    fastify.prisma.competency.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: competencySelect,
    }),
    fastify.prisma.competency.count({ where }),
  ]);

  return {
    data,
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const createCompetency = async (fastify, input) => {
  const { companyId } = input;

  const name = normalizeText(input.name);

  const code = normalizeNullableText(input.code);

  if (!name) {
    throw createError("نام شایستگی الزامی است", 400, "INVALID_NAME");
  }

  await validateCategory(fastify.prisma, companyId, input.categoryId);

  const data = {
    companyId,
    name,

    ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),

    ...(input.code !== undefined ? { code } : {}),

    ...(input.description !== undefined
      ? { description: normalizeNullableText(input.description) }
      : {}),

    ...(input.competencyType !== undefined
      ? { competencyType: input.competencyType }
      : {}),

    ...(input.measurementMethod !== undefined
      ? { measurementMethod: input.measurementMethod }
      : {}),

    ...(input.status !== undefined ? { status: input.status } : {}),
  };
  try {
    return await fastify.prisma.$transaction(async (tx) => {
      if (!data.code) {
        data.code = await allocateCompanyCode(tx, companyId, "COMP");
      }
      return tx.competency.create({
        data,
        select: competencySelect,
      });
    });
  } catch (error) {
    throwDatabaseError(error);
  }
};

export const updateCompetency = async (fastify, input) => {
  const { companyId, id } = input;

  const current = await findCompetency(fastify.prisma, companyId, id);

  const data = {};

  for (const field of [
    "categoryId",
    "code",
    "name",
    "description",
    "competencyType",
    "measurementMethod",
    "status",
  ]) {
    if (!hasOwn(input, field)) continue;

    if (field === "name") {
      data[field] = normalizeText(input[field]);
    } else if (field === "code" || field === "description") {
      data[field] = normalizeNullableText(input[field]);
    } else {
      data[field] = input[field];
    }
  }

  if (hasOwn(data, "name") && (typeof data.name !== "string" || !data.name)) {
    throw createError("نام شایستگی معتبر نیست", 400, "INVALID_NAME");
  }

  if (hasOwn(data, "categoryId") && data.categoryId !== null) {
    await validateCategory(fastify.prisma, companyId, data.categoryId);
  }

  if (Object.keys(data).length === 0) return current;

  try {
    return await fastify.prisma.competency.update({
      where: { id, companyId },
      data,
      select: competencySelect,
    });
  } catch (error) {
    throwDatabaseError(error);
  }
};

export const getCompetencyDeleteImpact = async (fastify, { companyId, id }) =>
  collectCompetencyDependencies(fastify.prisma, { companyId, competencyId: id });

export const deleteCompetency = async (fastify, { companyId, id }) => {
  try {
    return await fastify.prisma.$transaction(
      async (tx) => {
        const competency = await tx.competency.findFirst({
          where: { id, companyId },
          select: competencyWithDependenciesSelect,
        });

        if (!competency) {
          throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
        }

        if (competencyHasBlockingReferences(competency._count)) {
          const impact = await collectCompetencyDependencies(tx, {
            companyId,
            competencyId: id,
          });
          if (impact.canDelete) {
            throw createError(
              "این شایستگی هم‌اکنون توسط بخش دیگری سیستم استفاده می‌شود؛ لطفاً دوباره بررسی کنید.",
              409,
              "COMPETENCY_IN_USE",
              {
                canDelete: false,
                dependencies: [],
                categorySummary: impact.categorySummary,
              },
            );
          }
          throw createError(
            "این شایستگی در بخش‌های دیگری استفاده شده است.",
            409,
            "COMPETENCY_IN_USE",
            buildCompetencyInUsePayload(impact),
          );
        }

        await purgeExpectationJunctionRowsForCompetencyDelete(tx, {
          companyId,
          competencyId: id,
        });

        return tx.competency.delete({
          where: { id, companyId },
          select: { id: true, companyId: true, name: true, code: true },
        });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    throwDatabaseError(error, "delete");
  }
};
