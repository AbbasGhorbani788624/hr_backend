import { createError } from "../../errors/error.js";
import {
  effectiveCompetencyLineWhere,
  replaceAndApplyOwnerCompetenciesTx,
} from "../entity-profile/competency-profile.service.js";
import { hasOwn } from "../../utils/object.js";
import { getPagination, getPaginationMeta } from "../../utils/pagination.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import {
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";
import { hardDeleteJobInTx } from "../shared/catalog-hard-delete.js";
import { syncJobStructureInterval } from "../org-structure-temporal/structure-intervals.service.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";

const SERIALIZABLE_RETRIES = 3;

const jobSelect = {
  id: true,
  companyId: true,
  jobFamilyId: true,
  jobLevelId: true,
  parentJobId: true,
  title: true,
  code: true,
  purpose: true,
  supplementaryDescription: true,
  qualificationConditions: true,
  employmentCategory: true,
  minimumExperience: true,
  status: true,
  createdAt: true,
  updatedAt: true,

  jobFamily: {
    select: {
      id: true,
      name: true,
      code: true,
    },
  },

  jobLevel: {
    select: {
      id: true,
      name: true,
      code: true,
      rank: true,
    },
  },

  parentJob: {
    select: {
      id: true,
      title: true,
      code: true,
    },
  },
};

const jobWithActiveDependenciesSelect = {
  ...jobSelect,

  _count: {
    select: {
      employeeAssignments: { where: { status: "ACTIVE" } },
      childJobs: { where: { status: "ACTIVE" } },
      careerPathsFrom: { where: { status: "ACTIVE" } },
      careerPathsTo: { where: { status: "ACTIVE" } },
      analyses: { where: { status: { in: ["DRAFT", "UNDER_REVIEW"] } } },
    },
  },
};

const jobWithDependenciesSelect = {
  ...jobSelect,

  _count: {
    select: {
      employeeAssignments: true,
      childJobs: true,
      careerPathsFrom: true,
      careerPathsTo: true,
      analyses: true,
      competencies: true,
      entityProfiles: true,
      aiRuns: true,
    },
  },
};

const jobCompetencySelect = {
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

const mapDatabaseError = (error) => {
  if (error?.code === "P2002") {
    const target = error.meta?.target;

    const targetString = Array.isArray(target)
      ? target.join("_").toLowerCase()
      : String(target ?? "").toLowerCase();

    if (targetString.includes("code")) {
      throw createError(
        "کد شغل در این شرکت قبلاً ثبت شده است",
        409,
        "JOB_CODE_ALREADY_EXISTS",
      );
    }

    throw createError("اطلاعات تکراری است", 409, "JOB_UNIQUE_CONSTRAINT");
  }

  if (error?.code === "P2003") {
    throw createError(
      "یکی از روابط شغل معتبر نیست یا وابستگی مانع تغییر آن است",
      409,
      "JOB_REFERENCE_CONFLICT",
    );
  }

  if (error?.code === "P2025") {
    throw createError("شغل پیدا نشد", 404, "JOB_NOT_FOUND");
  }

  if (error?.code === "P2034") {
    throw createError(
      "شغل هم‌زمان تغییر کرده است؛ درخواست را دوباره ارسال کنید",
      409,
      "JOB_UPDATE_CONFLICT",
    );
  }

  if (error?.code === "P2000") {
    throw createError(
      "طول یکی از مقادیر واردشده بیش از حد مجاز است",
      400,
      "JOB_FIELD_TOO_LONG",
    );
  }

  throw error;
};

const runSerializable = async (prisma, callback) => {
  for (let attempt = 1; attempt <= SERIALIZABLE_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(callback, {
        isolationLevel: "Serializable",
      });
    } catch (error) {
      if (error?.code === "P2034" && attempt < SERIALIZABLE_RETRIES) {
        continue;
      }

      throw error;
    }
  }
};

const findJob = async (prisma, companyId, id, select = jobSelect) => {
  const job = await prisma.job.findFirst({
    where: {
      id,
      companyId,
    },
    select,
  });

  if (!job) {
    throw createError("شغل پیدا نشد", 404, "JOB_NOT_FOUND");
  }

  return job;
};

const validateCompanyRelation = async (prisma, model, companyId, id, code) => {
  if (id == null) return;

  const relation = await prisma[model].findFirst({
    where: {
      id,
      companyId,
    },
    select: {
      id: true,
    },
  });

  if (!relation) {
    throw createError(
      "رابطه انتخاب‌شده پیدا نشد یا متعلق به این شرکت نیست",
      400,
      code,
    );
  }
};

const validateReferences = async (prisma, companyId, input) => {
  await Promise.all([
    validateCompanyRelation(
      prisma,
      "jobFamily",
      companyId,
      input.jobFamilyId,
      "INVALID_JOB_FAMILY",
    ),

    validateCompanyRelation(
      prisma,
      "jobLevel",
      companyId,
      input.jobLevelId,
      "INVALID_JOB_LEVEL",
    ),
  ]);
};

const assertNoDependencies = (job) => {
  const hasDependencies = Object.values(job._count).some((count) => count > 0);

  if (hasDependencies) {
    throw createError(
      "حذف شغل دارای سابقه یا وابستگی ممکن نیست؛ تاریخچهٔ مرتبط باید حفظ شود",
      409,
      "JOB_HAS_DEPENDENCIES",
    );
  }
};

/**
 * اعتبارسنجی زنجیره والدها
 *
 * id:
 *   شناسه شغل در حال ویرایش
 *   برای ایجاد شغل جدید null است.
 *
 * parentJobId:
 *   شناسه والد انتخاب‌شده
 */
const validateParentChain = async (tx, companyId, id, parentJobId) => {
  if (parentJobId == null) return;

  if (id && parentJobId === id) {
    throw createError(
      "یک شغل نمی‌تواند والد خودش باشد",
      400,
      "JOB_HIERARCHY_CYCLE",
    );
  }

  const jobs = await tx.job.findMany({
    where: {
      companyId,
    },
    select: {
      id: true,
      parentJobId: true,
      status: true,
    },
  });

  const jobsById = new Map(jobs.map((job) => [job.id, job]));

  const visited = new Set(id ? [id] : []);

  let ancestorId = parentJobId;

  while (ancestorId) {
    if (visited.has(ancestorId)) {
      throw createError(
        "تغییر والد باعث ایجاد چرخه در ساختار مشاغل می‌شود",
        400,
        "JOB_HIERARCHY_CYCLE",
      );
    }

    visited.add(ancestorId);

    const ancestor = jobsById.get(ancestorId);

    if (!ancestor) {
      throw createError(
        "شغل والد پیدا نشد یا متعلق به این شرکت نیست",
        400,
        "INVALID_PARENT_JOB",
      );
    }

    if (ancestor.status !== "ACTIVE") {
      throw createError(
        "انتخاب شغل غیرفعال در زنجیره والدها مجاز نیست",
        400,
        "INACTIVE_PARENT_JOB",
      );
    }

    ancestorId = ancestor.parentJobId;
  }
};

const normalizeJobData = (input) => {
  const data = {};

  for (const field of [
    "jobFamilyId",
    "jobLevelId",
    "parentJobId",
    "title",
    "code",
    "purpose",
    "supplementaryDescription",
    "qualificationConditions",
    "status",
  ]) {
    if (!hasOwn(input, field)) continue;

    if (field === "title") {
      data[field] = normalizeText(input[field]);
      continue;
    }

    if (
      [
        "code",
        "purpose",
        "supplementaryDescription",
        "qualificationConditions",
      ].includes(field)
    ) {
      data[field] = normalizeNullableText(input[field]);
      continue;
    }

    data[field] = input[field];
  }

  if (hasOwn(data, "title") && !data.title) {
    throw createError(
      "عنوان شغل نمی‌تواند خالی باشد",
      400,
      "INVALID_JOB_TITLE",
    );
  }

  return data;
};

export const getJob = async (fastify, companyId, id) => {
  return findJob(fastify.prisma, companyId, id, jobSelect);
};

/**
 * دریافت لیست مشاغل
 */
export const listJobs = async (fastify, companyId, query = {}) => {
  const { page, limit, skip } = getPagination(query);

  const search = normalizeText(query.search ?? "");

  const where = {
    companyId,

    ...(query.status
      ? {
          status: query.status,
        }
      : {}),

    ...(query.jobFamilyId ? { jobFamilyId: query.jobFamilyId } : {}),

    ...(query.parentJobId ? { parentJobId: query.parentJobId } : {}),

    ...(search
      ? {
          OR: [
            {
              title: {
                contains: search,
                mode: "insensitive",
              },
            },
            {
              code: {
                contains: search,
                mode: "insensitive",
              },
            },
          ],
        }
      : {}),
  };

  const [data, total] = await Promise.all([
    fastify.prisma.job.findMany({
      where,
      skip,
      take: limit,

      orderBy: [{ title: "asc" }, { id: "asc" }],

      select: jobSelect,
    }),

    fastify.prisma.job.count({
      where,
    }),
  ]);

  return {
    data,
    pagination: getPaginationMeta(total, page, limit),
  };
};

const mapJobCompetencyWeight = (item) => ({
  ...item,
  weight: item.weight == null ? null : Number(item.weight),
});

export const listJobCompetencies = async (fastify, companyId, jobId) => {
  await findJob(fastify.prisma, companyId, jobId, { id: true });

  const competencies = await fastify.prisma.jobCompetency.findMany({
    where: effectiveCompetencyLineWhere({ companyId, jobId }),
    orderBy: [{ competency: { name: "asc" } }, { id: "asc" }],
    select: jobCompetencySelect,
  });

  return competencies.map(mapJobCompetencyWeight);
};

export const replaceJobCompetencies = async (
  fastify,
  companyId,
  jobId,
  input,
  createdById,
) => {
  const competencyIds = input.competencies.map((item) => item.competencyId);

  if (new Set(competencyIds).size !== competencyIds.length) {
    throw createError(
      "هر شایستگی برای شغل فقط یک‌بار می‌تواند تعریف شود",
      409,
      "DUPLICATE_JOB_COMPETENCY",
    );
  }

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await findJob(tx, companyId, jobId, { id: true });

      const competencies = await tx.competency.findMany({
        where: {
          companyId,
          id: {
            in: competencyIds,
          },
          status: "ACTIVE",
        },
        select: {
          id: true,
        },
      });

      const allowedCompetencyIds = new Set(
        competencies.map((item) => item.id),
      );

      for (const competencyId of competencyIds) {
        if (!allowedCompetencyIds.has(competencyId)) {
          throw createError(
            "شایستگی انتخاب‌شده پیدا نشد، فعال نیست یا متعلق به این شرکت نیست",
            400,
            "INVALID_JOB_COMPETENCY",
          );
        }
      }

      const levels = await tx.competencyLevel.findMany({
        where: {
          id: {
            in: input.competencies.map((item) => item.requiredLevelId),
          },
          competencyId: {
            in: competencyIds,
          },
        },
        select: {
          id: true,
          competencyId: true,
        },
      });
      const competencyByLevelId = new Map(
        levels.map((level) => [level.id, level.competencyId]),
      );

      for (const item of input.competencies) {
        if (
          competencyByLevelId.get(item.requiredLevelId) !== item.competencyId
        ) {
          throw createError(
            "سطح موردنیاز متعلق به شایستگی انتخاب‌شده نیست",
            400,
            "INVALID_JOB_REQUIRED_LEVEL",
          );
        }
      }

      const existingWeights = await tx.jobCompetency.findMany({
        where: effectiveCompetencyLineWhere({ companyId, jobId }),
        select: { competencyId: true, weight: true },
      });
      const weightsByCompetencyId = new Map(
        existingWeights.map((item) => [item.competencyId, item.weight]),
      );

      const lines = input.competencies.map((item) => ({
        competencyId: item.competencyId,
        requiredLevelId: item.requiredLevelId,
        importance: item.importance ?? "IMPORTANT",
        weight: hasOwn(item, "weight")
          ? item.weight ?? null
          : (weightsByCompetencyId.get(item.competencyId) ?? null),
        description: normalizeNullableText(item.description),
      }));

      return replaceAndApplyOwnerCompetenciesTx(tx, {
        companyId,
        scope: "JOB",
        owner: { jobId },
        createdById: createdById ?? companyId,
        lines,
        extraLineFields: (item) => ({
          importance: item.importance,
          weight: item.weight,
          description: item.description,
        }),
        select: jobCompetencySelect,
        mapRow: mapJobCompetencyWeight,
      });
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "شایستگی تکراری برای این شغل ثبت شده است",
        409,
        "DUPLICATE_JOB_COMPETENCY",
      );
    }

    if (error?.code === "P2003") {
      throw createError(
        "شغل، شایستگی یا سطح انتخاب‌شده معتبر نیست",
        400,
        "INVALID_JOB_COMPETENCY_REFERENCE",
      );
    }

    if (error?.code === "P2034") {
      throw createError(
        "شایستگی‌های شغل هم‌زمان تغییر کرده‌اند؛ درخواست را دوباره ارسال کنید",
        409,
        "JOB_COMPETENCIES_UPDATE_CONFLICT",
      );
    }

    mapDatabaseError(error);
  }
};

/**
 * ایجاد شغل
 */
export const createJob = async (fastify, companyId, input) => {
  const data = normalizeJobData(input);

  if (!data.title) {
    throw createError("عنوان شغل الزامی است", 400, "INVALID_JOB_TITLE");
  }

  try {
    return await runSerializable(fastify.prisma, async (tx) => {
      await validateReferences(tx, companyId, data);

      await validateParentChain(tx, companyId, null, data.parentJobId);
      if (!data.code) {
        data.code = await allocateCompanyCode(tx, companyId, "JOB");
      }

      const created = await tx.job.create({
        data: {
          companyId,

          title: data.title,
          minimumExperience: null,
          employmentCategory: null,

          ...(hasOwn(data, "jobFamilyId")
            ? { jobFamilyId: data.jobFamilyId }
            : {}),

          ...(hasOwn(data, "jobLevelId")
            ? { jobLevelId: data.jobLevelId }
            : {}),

          ...(hasOwn(data, "parentJobId")
            ? { parentJobId: data.parentJobId }
            : {}),

          ...(hasOwn(data, "code") ? { code: data.code } : {}),

          ...(hasOwn(data, "purpose") ? { purpose: data.purpose } : {}),

          ...(hasOwn(data, "supplementaryDescription")
            ? { supplementaryDescription: data.supplementaryDescription }
            : {}),

          ...(hasOwn(data, "qualificationConditions")
            ? { qualificationConditions: data.qualificationConditions }
            : {}),

          ...(hasOwn(data, "status") ? { status: data.status } : {}),
        },

        select: jobSelect,
      });

      await syncJobStructureInterval(tx, {
        companyId,
        job: created,
        effectiveFrom: input.structuralEffectiveFrom,
      });

      return created;
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};

/**
 * ویرایش شغل
 */
export const updateJob = async (fastify, companyId, id, input, { actorUserId = null } = {}) => {
  const data = normalizeJobData(input);

  try {
    return await runSerializable(fastify.prisma, async (tx) => {
      const shouldCheckDependencies = data.status === "INACTIVE";

      const current = await findJob(
        tx,
        companyId,
        id,
        shouldCheckDependencies ? jobWithActiveDependenciesSelect : jobSelect,
      );

      await validateReferences(tx, companyId, data);

      const nextParentJobId = hasOwn(data, "parentJobId")
        ? data.parentJobId
        : current.parentJobId;

      // هنگام تغییر والد یا فعال‌سازی،
      // زنجیره والدها باید معتبر و فعال باشد.
      if (hasOwn(data, "parentJobId") || data.status === "ACTIVE") {
        await validateParentChain(tx, companyId, id, nextParentJobId);
      }

      if (shouldCheckDependencies && current.status !== "INACTIVE") {
        const hasActiveDependencies = Object.values(current._count).some(
          (count) => count > 0,
        );
        if (hasActiveDependencies) {
          throw createError(
            "غیرفعال‌سازی شغل دارای انتساب یا وابستگی فعال ممکن نیست",
            409,
            "JOB_HAS_ACTIVE_DEPENDENCIES",
          );
        }
      }

      const updated = await tx.job.update({
        where: {
          id,
          companyId,
        },

        data: {
          ...data,
          minimumExperience: null,
          employmentCategory: null,
        },

        select: jobSelect,
      });

      if (Object.keys(data).length > 0) {
        await syncJobStructureInterval(tx, {
          companyId,
          job: updated,
          effectiveFrom: input.structuralEffectiveFrom,
        });
      }

      if (
        actorUserId &&
        data.status === "INACTIVE" &&
        current.status !== "INACTIVE"
      ) {
        await auditOrgStructureLifecycle(tx, {
          companyId,
          userId: actorUserId,
          action: "JOB_DEACTIVATED",
          entityType: "JOB",
          entityId: id,
          oldValues: { status: current.status, title: current.title },
          newValues: {
            status: updated.status,
            structuralEffectiveFrom: input.structuralEffectiveFrom ?? null,
          },
        });
      }

      return updated;
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};

/**
 * حذف دائمی شغل (فقط وقتی وابستگی تاریخی ندارد)
 */
export const deleteJob = async (fastify, companyId, id, { actorUserId = null } = {}) => {
  try {
    return await runSerializable(fastify.prisma, async (tx) => {
      const deleted = await hardDeleteJobInTx(tx, companyId, id);
      if (actorUserId) {
        await auditOrgStructureLifecycle(tx, {
          companyId,
          userId: actorUserId,
          action: "JOB_HARD_DELETED",
          entityType: "JOB",
          entityId: id,
          oldValues: { title: deleted.title, code: deleted.code },
          newValues: null,
        });
      }
      return deleted;
    });
  } catch (error) {
    mapDatabaseError(error);
  }
};
