import { Prisma } from "@prisma/client";
import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";

const levelSelect = {
  id: true,
  competencyId: true,
  level: true,
  title: true,
  description: true,
  behavioralIndicators: true,
};

const levelWithDependenciesSelect = {
  ...levelSelect,
  _count: {
    select: {
      jobCompetencies: true,
      positionCompetencies: true,
      companyCompetencies: true,
      departmentCompetencies: true,
      personCompetencies: true,
      employeeCompetencies: true,
      historyPrevious: true,
      historyNew: true,
      assessmentItemsExpected: true,
      assessmentItemsAssessed: true,
      plansCurrent: true,
      plansTarget: true,
      profileCompetencyEntries: true,
    },
  },
};

const normalizeTitle = (title) => title.trim();

const normalizeDescription = (description) => {
  if (description == null) return null;

  const normalized = description.trim();

  return normalized || null;
};

const normalizeBehavioralIndicators = (indicators) => {
  if (indicators === undefined) {
    return undefined;
  }

  if (indicators === null) {
    return Prisma.DbNull;
  }

  return indicators;
};

const competencyLevelUniqueConstraint =
  "competency_levels_competency_id_level_key";
const competencyLevelCompetencyConstraint =
  "competency_levels_competency_id_fkey";

const competencyLevelReferenceConstraints = new Set([
  "job_competencies_required_level_id_competency_id_fkey",
  "position_competencies_required_level_id_competency_id_fkey",
  "company_competencies_expected_level_id_competency_id_fkey",
  "department_competencies_expected_level_id_competency_id_fkey",
  "person_competencies_expected_level_id_competency_id_fkey",
  "employee_competencies_current_level_id_competency_id_fkey",
  "employee_competency_history_previous_level_id_competency_i_fkey",
  "employee_competency_history_new_level_id_competency_id_fkey",
  "competency_assessment_items_expected_level_id_competency_i_fkey",
  "competency_assessment_items_assessed_level_id_competency_i_fkey",
  "competency_development_plans_current_level_id_competency_i_fkey",
  "competency_development_plans_target_level_id_competency_id_fkey",
  "profile_competency_entries_self_level_id_competency_id_fkey",
]);

const isCompetencyLevelUniqueConflict = (error) => {
  const target = error.meta?.target;

  if (typeof target === "string") {
    return target === competencyLevelUniqueConstraint;
  }

  return (
    Array.isArray(target) &&
    target.length === 2 &&
    target.includes("level") &&
    (target.includes("competency_id") || target.includes("competencyId"))
  );
};

const isCompetencyLevelReferenceFailure = (error) => {
  const constraint = error.meta?.constraint;

  if (
    typeof constraint === "string" &&
    competencyLevelReferenceConstraints.has(constraint)
  ) {
    return true;
  }

  if (
    error.name !== "PrismaClientUnknownRequestError" ||
    !error.message.includes('code: "23001"')
  ) {
    return false;
  }

  return [...competencyLevelReferenceConstraints].some((name) =>
    error.message.includes(`constraint "${name}"`),
  );
};

const findCompetency = async (prisma, companyId, competencyId) => {
  const competency = await prisma.competency.findFirst({
    where: {
      id: competencyId,
      companyId,
    },
    select: {
      id: true,
    },
  });

  if (!competency) {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }
};

const findLevel = async (
  prisma,
  competencyId,
  levelId,
  select = levelSelect,
) => {
  const level = await prisma.competencyLevel.findFirst({
    where: {
      id: levelId,
      competencyId,
    },
    select,
  });

  if (!level) {
    throw createError(
      "سطح شایستگی پیدا نشد",
      404,
      "COMPETENCY_LEVEL_NOT_FOUND",
    );
  }

  return level;
};

const throwDatabaseError = (error, operation) => {
  if (
    error?.code === "P2002" &&
    isCompetencyLevelUniqueConflict(error)
  ) {
    throw createError(
      "این شماره سطح برای شایستگی موردنظر قبلاً ثبت شده است",
      409,
      "COMPETENCY_LEVEL_ALREADY_EXISTS",
    );
  }

  if (
    operation === "delete" &&
    (error?.code === "P2003" ||
      error?.name === "PrismaClientUnknownRequestError") &&
    isCompetencyLevelReferenceFailure(error)
  ) {
    throw createError(
      "این سطح در بخش‌های دیگر سیستم استفاده شده و قابل حذف نیست",
      409,
      "COMPETENCY_LEVEL_IN_USE",
    );
  }

  if (
    error?.code === "P2003" &&
    operation === "create" &&
    error.meta?.constraint === competencyLevelCompetencyConstraint
  ) {
    throw createError("شایستگی پیدا نشد", 404, "COMPETENCY_NOT_FOUND");
  }

  if (error?.code === "P2025") {
    throw createError(
      "سطح شایستگی پیدا نشد",
      404,
      "COMPETENCY_LEVEL_NOT_FOUND",
    );
  }

  throw error;
};

export const listCompetencyLevels = async (
  fastify,
  companyId,
  competencyId,
) => {
  await findCompetency(fastify.prisma, companyId, competencyId);

  return fastify.prisma.competencyLevel.findMany({
    where: {
      competencyId,
    },
    orderBy: {
      level: "asc",
    },
    select: levelSelect,
  });
};

export const createCompetencyLevel = async (
  fastify,
  companyId,
  competencyId,
  input,
) => {
  await findCompetency(fastify.prisma, companyId, competencyId);

  const title = normalizeTitle(input.title);

  if (!title) {
    throw createError("عنوان سطح الزامی است", 400, "INVALID_LEVEL_TITLE");
  }

  try {
    return await fastify.prisma.competencyLevel.create({
      data: {
        competencyId,
        level: input.level,
        title,
        description: normalizeDescription(input.description),
        behavioralIndicators: normalizeBehavioralIndicators(
          input.behavioralIndicators,
        ),
      },
      select: levelSelect,
    });
  } catch (error) {
    throwDatabaseError(error, "create");
  }
};

export const updateCompetencyLevel = async (
  fastify,
  companyId,
  competencyId,
  levelId,
  input,
) => {
  await findCompetency(fastify.prisma, companyId, competencyId);

  await findLevel(fastify.prisma, competencyId, levelId);

  const data = {};

  if (hasOwn(input, "level")) {
    data.level = input.level;
  }

  if (hasOwn(input, "title")) {
    const title = normalizeTitle(input.title);

    if (!title) {
      throw createError(
        "عنوان سطح نمی‌تواند خالی باشد",
        400,
        "INVALID_LEVEL_TITLE",
      );
    }

    data.title = title;
  }

  if (hasOwn(input, "description")) {
    data.description = normalizeDescription(input.description);
  }

  if (hasOwn(input, "behavioralIndicators")) {
    data.behavioralIndicators = normalizeBehavioralIndicators(
      input.behavioralIndicators,
    );
  }

  try {
    return await fastify.prisma.competencyLevel.update({
      where: {
        id: levelId,
        competencyId,
      },
      data,
      select: levelSelect,
    });
  } catch (error) {
    throwDatabaseError(error, "update");
  }
};

export const deleteCompetencyLevel = async (
  fastify,
  companyId,
  competencyId,
  levelId,
) => {
  await findCompetency(fastify.prisma, companyId, competencyId);

  const level = await findLevel(
    fastify.prisma,
    competencyId,
    levelId,
    levelWithDependenciesSelect,
  );

  const hasDependencies = Object.values(level._count).some(
    (count) => count > 0,
  );

  if (hasDependencies) {
    throw createError(
      "این سطح در بخش‌های دیگر سیستم استفاده شده و قابل حذف نیست",
      409,
      "COMPETENCY_LEVEL_IN_USE",
    );
  }

  try {
    return await fastify.prisma.competencyLevel.delete({
      where: {
        id: levelId,
        competencyId,
      },
      select: {
        id: true,
        competencyId: true,
      },
    });
  } catch (error) {
    throwDatabaseError(error, "delete");
  }
};
