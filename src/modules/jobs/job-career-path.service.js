import { createError } from "../../errors/error.js";
import { hasOwn } from "../../utils/object.js";
import { normalizeNullableText } from "../../utils/text.js";
import {
  assertDistinctJobs,
  wouldCreateCareerPathCycle,
} from "./job-career-path.validation.js";

const pathSelect = {
  id: true,
  companyId: true,
  fromJobId: true,
  toJobId: true,
  pathType: true,
  description: true,
  transitionConditions: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  fromJob: {
    select: { id: true, title: true, code: true, status: true },
  },
  toJob: {
    select: { id: true, title: true, code: true, status: true },
  },
};

const pathCompetencySelect = {
  id: true,
  competencyId: true,
  requiredLevelId: true,
  importance: true,
  weight: true,
  description: true,
  competency: {
    select: {
      id: true,
      name: true,
      description: true,
      competencyType: true,
      status: true,
    },
  },
  requiredLevel: {
    select: {
      id: true,
      level: true,
      title: true,
      description: true,
    },
  },
};

const mapPathCompetencyWeight = (item) => ({
  ...item,
  weight: item.weight == null ? null : Number(item.weight),
});

const findPath = async (prisma, companyId, id) => {
  const path = await prisma.jobCareerPath.findFirst({
    where: { id, companyId },
    select: pathSelect,
  });

  if (!path) {
    throw createError("مسیر شغلی پیدا نشد", 404, "JOB_CAREER_PATH_NOT_FOUND");
  }

  return path;
};

const assertActiveJob = async (prisma, companyId, jobId, code) => {
  const job = await prisma.job.findFirst({
    where: { id: jobId, companyId },
    select: { id: true, status: true, title: true },
  });

  if (!job) {
    throw createError(
      "شغل پیدا نشد یا متعلق به این شرکت نیست",
      400,
      code,
    );
  }

  if (job.status !== "ACTIVE") {
    throw createError(
      "انتخاب شغل غیرفعال برای مسیر شغلی مجاز نیست",
      400,
      "INACTIVE_JOB_FOR_CAREER_PATH",
    );
  }

  return job;
};

const mapDatabaseError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "این مسیر شغلی قبلاً ثبت شده است",
      409,
      "JOB_CAREER_PATH_DUPLICATE",
    );
  }
  if (error?.statusCode) {
    throw error;
  }
  throw error;
};

export const listJobCareerPaths = async (prisma, companyId, query = {}) => {
  const where = {
    companyId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.pathType ? { pathType: query.pathType } : {}),
    ...(query.jobId
      ? {
          OR: [{ fromJobId: query.jobId }, { toJobId: query.jobId }],
        }
      : {}),
    ...(query.fromJobId ? { fromJobId: query.fromJobId } : {}),
    ...(query.toJobId ? { toJobId: query.toJobId } : {}),
  };

  return prisma.jobCareerPath.findMany({
    where,
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    select: pathSelect,
  });
};

export const getJobCareerPath = async (prisma, companyId, id) => {
  return findPath(prisma, companyId, id);
};

export const listPathsGroupedForJob = async (prisma, companyId, jobId) => {
  const job = await prisma.job.findFirst({
    where: { id: jobId, companyId },
    select: { id: true },
  });

  if (!job) {
    throw createError("شغل پیدا نشد", 404, "JOB_NOT_FOUND");
  }

  const paths = await listJobCareerPaths(prisma, companyId, { jobId });

  return {
    jobId,
    outgoing: paths.filter((path) => path.fromJobId === jobId),
    incoming: paths.filter((path) => path.toJobId === jobId),
  };
};

export const createJobCareerPath = async (
  prisma,
  {
    companyId,
    fromJobId,
    toJobId,
    pathType,
    description,
    transitionConditions,
    createdById,
  },
) => {
  assertDistinctJobs(fromJobId, toJobId);

  await Promise.all([
    assertActiveJob(prisma, companyId, fromJobId, "INVALID_FROM_JOB"),
    assertActiveJob(prisma, companyId, toJobId, "INVALID_TO_JOB"),
  ]);

  const edges = await prisma.jobCareerPath.findMany({
    where: { companyId, status: "ACTIVE" },
    select: { fromJobId: true, toJobId: true },
  });

  if (wouldCreateCareerPathCycle(edges, fromJobId, toJobId)) {
    throw createError(
      "این مسیر باعث ایجاد حلقه بین مشاغل می‌شود",
      400,
      "JOB_CAREER_PATH_CYCLE",
    );
  }

  try {
    return await prisma.jobCareerPath.create({
      data: {
        companyId,
        fromJobId,
        toJobId,
        pathType,
        description: normalizeNullableText(description),
        transitionConditions: normalizeNullableText(transitionConditions),
        createdById,
      },
      select: pathSelect,
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};

export const updateJobCareerPath = async (prisma, companyId, id, input) => {
  const current = await prisma.jobCareerPath.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      fromJobId: true,
      toJobId: true,
      status: true,
    },
  });

  if (!current) {
    throw createError("مسیر شغلی پیدا نشد", 404, "JOB_CAREER_PATH_NOT_FOUND");
  }

  const data = {};

  if (hasOwn(input, "description")) {
    data.description = normalizeNullableText(input.description);
  }
  if (hasOwn(input, "transitionConditions")) {
    data.transitionConditions = normalizeNullableText(input.transitionConditions);
  }
  if (hasOwn(input, "status")) {
    data.status = input.status;
  }

  if (Object.keys(data).length === 0) {
    throw createError("هیچ فیلدی برای به‌روزرسانی ارسال نشده", 400, "EMPTY_PATCH");
  }

  const reactivating =
    hasOwn(input, "status") &&
    input.status === "ACTIVE" &&
    current.status === "INACTIVE";

  if (reactivating) {
    await Promise.all([
      assertActiveJob(prisma, companyId, current.fromJobId, "INVALID_FROM_JOB"),
      assertActiveJob(prisma, companyId, current.toJobId, "INVALID_TO_JOB"),
    ]);

    const edges = await prisma.jobCareerPath.findMany({
      where: { companyId, status: "ACTIVE" },
      select: { fromJobId: true, toJobId: true },
    });

    if (
      wouldCreateCareerPathCycle(
        edges,
        current.fromJobId,
        current.toJobId,
      )
    ) {
      throw createError(
        "فعال‌سازی این مسیر باعث ایجاد حلقه بین مشاغل می‌شود",
        400,
        "JOB_CAREER_PATH_CYCLE",
      );
    }
  }

  try {
    return await prisma.jobCareerPath.update({
      where: { id, companyId },
      data,
      select: pathSelect,
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};

export const listJobCareerPathCompetencies = async (prisma, companyId, pathId) => {
  await findPath(prisma, companyId, pathId);

  const rows = await prisma.jobCareerPathCompetency.findMany({
    where: { companyId, careerPathId: pathId },
    orderBy: [{ competency: { name: "asc" } }, { id: "asc" }],
    select: pathCompetencySelect,
  });

  return rows.map(mapPathCompetencyWeight);
};

export const replaceJobCareerPathCompetencies = async (
  prisma,
  companyId,
  pathId,
  input,
) => {
  const competencyIds = input.competencies.map((item) => item.competencyId);

  if (new Set(competencyIds).size !== competencyIds.length) {
    throw createError(
      "هر شایستگی برای مسیر فقط یک‌بار می‌تواند تعریف شود",
      409,
      "DUPLICATE_CAREER_PATH_COMPETENCY",
    );
  }

  await findPath(prisma, companyId, pathId);

  const competencies = await prisma.competency.findMany({
    where: {
      companyId,
      id: { in: competencyIds },
      status: "ACTIVE",
    },
    select: { id: true },
  });

  const allowed = new Set(competencies.map((item) => item.id));
  for (const competencyId of competencyIds) {
    if (!allowed.has(competencyId)) {
      throw createError(
        "شایستگی انتخاب‌شده پیدا نشد، فعال نیست یا متعلق به این شرکت نیست",
        400,
        "INVALID_CAREER_PATH_COMPETENCY",
      );
    }
  }

  const levels = await prisma.competencyLevel.findMany({
    where: {
      id: { in: input.competencies.map((item) => item.requiredLevelId) },
      competencyId: { in: competencyIds },
    },
    select: { id: true, competencyId: true },
  });
  const competencyByLevelId = new Map(
    levels.map((level) => [level.id, level.competencyId]),
  );

  for (const item of input.competencies) {
    if (competencyByLevelId.get(item.requiredLevelId) !== item.competencyId) {
      throw createError(
        "سطح موردنیاز متعلق به شایستگی انتخاب‌شده نیست",
        400,
        "INVALID_CAREER_PATH_REQUIRED_LEVEL",
      );
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.jobCareerPathCompetency.deleteMany({
        where: { companyId, careerPathId: pathId },
      });

      if (input.competencies.length === 0) {
        return [];
      }

      await tx.jobCareerPathCompetency.createMany({
        data: input.competencies.map((item) => ({
          companyId,
          careerPathId: pathId,
          competencyId: item.competencyId,
          requiredLevelId: item.requiredLevelId,
          importance: item.importance ?? "IMPORTANT",
          weight: item.weight ?? null,
          description: normalizeNullableText(item.description),
        })),
      });

      const rows = await tx.jobCareerPathCompetency.findMany({
        where: { companyId, careerPathId: pathId },
        orderBy: [{ competency: { name: "asc" } }, { id: "asc" }],
        select: pathCompetencySelect,
      });

      return rows.map(mapPathCompetencyWeight);
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};