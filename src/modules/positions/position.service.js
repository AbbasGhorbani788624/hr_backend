import { createError } from "../../errors/error.js";
import {
  effectiveCompetencyLineWhere,
  replaceAndApplyOwnerCompetenciesTx,
} from "../entity-profile/competency-profile.service.js";
import { hasOwn } from "../../utils/object.js";
import { getPagination, getPaginationMeta } from "../../utils/pagination.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import { setPrimaryManagerialParent } from "./position-relation.service.js";
import {
  normalizeNullableText,
  normalizeText,
} from "../../utils/text.js";
import { hardDeletePositionInTx } from "../shared/catalog-hard-delete.js";
import { syncPositionStructureInterval } from "../org-structure-temporal/structure-intervals.service.js";
import { seedPositionFacetIntervals } from "../org-structure-temporal/position-facet-intervals.service.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";

const positionSelect = {
  id: true,
  companyId: true,
  departmentId: true,
  positionCode: true,
  title: true,
  purpose: true,
  description: true,
  positionType: true,
  managementLevel: true,
  capacity: true,
  isManagerial: true,
  status: true,
  createdAt: true,
  updatedAt: true,

  department: {
    select: {
      id: true,
      name: true,
      code: true,
    },
  },
};

const positionWithActiveDependenciesSelect = {
  ...positionSelect,

  _count: {
    select: {
      employeeAssignments: { where: { status: "ACTIVE", deletedAt: null } },
      parentRelations: { where: { status: "ACTIVE" } },
      childRelations: { where: { status: "ACTIVE" } },
      managedDepartments: { where: { status: "ACTIVE" } },
    },
  },
};

const positionWithDependenciesSelect = {
  ...positionSelect,

  _count: {
    select: {
      employeeAssignments: true,
      parentRelations: true,
      childRelations: true,
      managedDepartments: true,
      responsibilities: true,
      authorities: true,
      conditions: true,
      competencies: true,
      userPositionScopes: true,
      positionPermissions: true,
    },
  },
};

const positionCompetencySelect = {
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

const handlePositionError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "کد پست سازمانی در این شرکت قبلاً ثبت شده است",
      409,
      "POSITION_CODE_ALREADY_EXISTS",
    );
  }

  if (error?.code === "P2003") {
    throw createError(
      "بخش انتخاب‌شده متعلق به این شرکت نیست یا پست دارای وابستگی است",
      409,
      "POSITION_REFERENCE_CONFLICT",
    );
  }

  if (error?.code === "P2004") {
    throw createError(
      "ظرفیت پست از تعداد انتساب‌های ثبت‌شده کمتر است",
      409,
      "POSITION_CAPACITY_CONFLICT",
    );
  }

  if (error?.code === "P2025") {
    throw createError("پست سازمانی پیدا نشد", 404, "POSITION_NOT_FOUND");
  }

  if (error?.code === "P2034") {
    throw createError(
      "پست هم‌زمان تغییر کرده است؛ درخواست را دوباره ارسال کنید",
      409,
      "POSITION_UPDATE_CONFLICT",
    );
  }

  throw error;
};

const findPosition = async (prisma, companyId, id, select = positionSelect) => {
  const position = await prisma.position.findFirst({
    where: {
      id,
      companyId,
    },
    select,
  });

  if (!position) {
    throw createError("پست سازمانی پیدا نشد", 404, "POSITION_NOT_FOUND");
  }

  return position;
};

export const listPositionCompetencies = async (
  fastify,
  companyId,
  positionId,
) => {
  await findPosition(fastify.prisma, companyId, positionId);

  const competencies = await fastify.prisma.positionCompetency.findMany({
    where: effectiveCompetencyLineWhere({ companyId, positionId }),
    orderBy: [{ competency: { name: "asc" } }, { id: "asc" }],
    select: positionCompetencySelect,
  });

  return competencies.map((item) => ({
    ...item,
    weight: item.weight == null ? null : Number(item.weight),
  }));
};

export const replacePositionCompetencies = async (
  fastify,
  companyId,
  positionId,
  input,
  createdById,
) => {
  const competencyIds = input.competencies.map((item) => item.competencyId);

  if (new Set(competencyIds).size !== competencyIds.length) {
    throw createError(
      "هر شایستگی برای پست فقط یک‌بار می‌تواند تعریف شود",
      409,
      "DUPLICATE_POSITION_COMPETENCY",
    );
  }

  try {
    return await fastify.prisma.$transaction(async (tx) => {
      await findPosition(tx, companyId, positionId);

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
            "INVALID_POSITION_COMPETENCY",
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
            "INVALID_POSITION_REQUIRED_LEVEL",
          );
        }
      }

      const existingWeights = await tx.positionCompetency.findMany({
        where: effectiveCompetencyLineWhere({ companyId, positionId }),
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
        scope: "POSITION",
        owner: { positionId },
        createdById: createdById ?? companyId,
        lines,
        extraLineFields: (item) => ({
          importance: item.importance,
          weight: item.weight,
          description: item.description,
        }),
        select: positionCompetencySelect,
        mapRow: (item) => ({
          ...item,
          weight: item.weight == null ? null : Number(item.weight),
        }),
      });
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "شایستگی تکراری برای این پست ثبت شده است",
        409,
        "DUPLICATE_POSITION_COMPETENCY",
      );
    }

    if (error?.code === "P2003") {
      throw createError(
        "پست، شایستگی یا سطح انتخاب‌شده معتبر نیست",
        400,
        "INVALID_POSITION_COMPETENCY_REFERENCE",
      );
    }

    handlePositionError(error);
  }
};

const validateDepartment = async (prisma, companyId, departmentId) => {
  if (departmentId == null) return;

  const department = await prisma.department.findFirst({
    where: {
      id: departmentId,
      companyId,
    },
    select: {
      id: true,
    },
  });

  if (!department) {
    throw createError(
      "بخش انتخاب‌شده پیدا نشد یا متعلق به این شرکت نیست",
      400,
      "INVALID_DEPARTMENT",
    );
  }
};

const POSITION_DEPENDENCY_LABELS = {
  employeeAssignments: "انتساب کارمند",
  parentRelations: "ارتباط والد پست",
  childRelations: "ارتباط فرزند پست",
  managedDepartments: "پست مدیریتی واحد",
  responsibilities: "مسئولیت‌های پست",
  authorities: "اختیارات پست",
  conditions: "شرایط پست",
  competencies: "شایستگی مرتبط با پست",
  userPositionScopes: "محدوده دسترسی کاربر",
  positionPermissions: "مجوز پست",
};

/** وابستگی‌هایی که خودکار هنگام حذف پاک نمی‌شوند */
const POSITION_HISTORICAL_DEPENDENCY_KEYS = new Set([
  "employeeAssignments",
  "managedDepartments",
  "userPositionScopes",
  "positionPermissions",
]);

const listPositionDependencyBlockers = (counts) =>
  Object.entries(counts ?? {})
    .filter(([, count]) => count > 0)
    .map(([key, count]) => ({
      key,
      count,
      label: POSITION_DEPENDENCY_LABELS[key] ?? key,
    }));

const throwIfPositionHasDependencies = (position) => {
  const blockers = listPositionDependencyBlockers(position._count);
  if (blockers.length === 0) {
    return;
  }

  const summary = blockers
    .map((item) => `${item.label} (${item.count})`)
    .join("، ");

  throw createError(
    `حذف دائمی پست به‌خاطر وابستگی ممکن نیست: ${summary}. برای خروج از ساختار فعال از وضعیت «غیرفعال» استفاده کنید.`,
    409,
    "POSITION_HAS_DEPENDENCIES",
    { blockers },
  );
};

const hasHistoricalPositionDependencies = (counts) =>
  [...POSITION_HISTORICAL_DEPENDENCY_KEYS].some((key) => (counts?.[key] ?? 0) > 0);

const hasClearableSetupDependencies = (counts) =>
  Object.entries(counts ?? {}).some(
    ([key, count]) => count > 0 && !POSITION_HISTORICAL_DEPENDENCY_KEYS.has(key),
  );

const purgePositionSetupDependencies = async (tx, companyId, positionId) => {
  await tx.positionRelation.deleteMany({
    where: {
      companyId,
      OR: [{ parentPositionId: positionId }, { childPositionId: positionId }],
    },
  });
  await tx.positionCompetency.deleteMany({
    where: { positionId, companyId },
  });
};

const validateManagementFields = (current, data) => {
  const isManagerial = hasOwn(data, "isManagerial")
    ? data.isManagerial
    : (current?.isManagerial ?? false);

  const managementLevel = hasOwn(data, "managementLevel")
    ? data.managementLevel
    : (current?.managementLevel ?? null);

  if (!isManagerial && managementLevel !== null) {
    throw createError(
      "برای پست غیرمدیریتی نباید سطح مدیریتی تعیین شود",
      400,
      "INVALID_MANAGEMENT_LEVEL",
    );
  }
};

const buildPositionData = (input) => {
  const data = {};

  for (const field of [
    "departmentId",
    "positionCode",
    "title",
    "purpose",
    "description",
    "positionType",
    "managementLevel",
    "capacity",
    "isManagerial",
    "status",
  ]) {
    if (!hasOwn(input, field)) continue;

    data[field] =
      field === "title" || field === "positionCode"
        ? normalizeText(input[field])
        : field === "description" || field === "purpose"
          ? normalizeNullableText(input[field])
          : input[field];
  }

  return data;
};

const validatePositionText = (data) => {
  if (hasOwn(data, "title") && !data.title) {
    throw createError(
      "عنوان پست نمی‌تواند خالی باشد",
      400,
      "INVALID_POSITION_TITLE",
    );
  }

  if (hasOwn(data, "positionCode") && !data.positionCode) {
    throw createError(
      "کد پست نمی‌تواند خالی باشد",
      400,
      "INVALID_POSITION_CODE",
    );
  }
};

export const listPositions = async (fastify, companyId, query = {}) => {
  const { page, limit, skip } = getPagination(query);

  const search = query.search?.trim();

  const where = {
    companyId,

    ...(query.status ? { status: query.status } : {}),

    ...(query.departmentId ? { departmentId: query.departmentId } : {}),

    ...(query.positionType ? { positionType: query.positionType } : {}),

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
              positionCode: {
                contains: search,
                mode: "insensitive",
              },
            },
          ],
        }
      : {}),
  };

  const [data, total] = await Promise.all([
    fastify.prisma.position.findMany({
      where,
      skip,
      take: limit,

      orderBy: [{ title: "asc" }, { positionCode: "asc" }, { id: "asc" }],

      select: positionSelect,
    }),

    fastify.prisma.position.count({
      where,
    }),
  ]);

  return {
    data,
    pagination: getPaginationMeta(total, page, limit),
  };
};

export const createPosition = async (fastify, companyId, input) => {
  const parentPositionId = hasOwn(input, "parentPositionId")
    ? input.parentPositionId
    : undefined;
  const data = buildPositionData(input);
  data.capacity = 1;

  if (!hasOwn(data, "title")) {
    throw createError("عنوان پست الزامی است", 400, "INVALID_POSITION_TITLE");
  }

  validatePositionText(data);

  validateManagementFields(null, {
    isManagerial: false,
    ...data,
  });

  try {
    await validateDepartment(fastify.prisma, companyId, data.departmentId);

    return await fastify.prisma.$transaction(async (tx) => {
      if (!data.positionCode) {
        data.positionCode = await allocateCompanyCode(tx, companyId, "POS");
      }

      const position = await tx.position.create({
        data: {
          companyId,
          ...data,
        },
        select: positionSelect,
      });

      if (parentPositionId !== undefined && parentPositionId !== null && parentPositionId !== "") {
        await setPrimaryManagerialParent(tx, {
          companyId,
          childPositionId: position.id,
          parentPositionId,
          effectiveFrom: input.hierarchyEffectiveFrom,
        });
      }

      await syncPositionStructureInterval(tx, {
        companyId,
        position,
        effectiveFrom: input.structuralEffectiveFrom,
      });

      await seedPositionFacetIntervals(tx, {
        companyId,
        positionId: position.id,
        effectiveFrom: input.structuralEffectiveFrom,
      });

      return position;
    });
  } catch (error) {
    handlePositionError(error);
  }
};

export const updatePosition = async (fastify, companyId, id, input, { actorUserId = null } = {}) => {
  const parentPositionId = hasOwn(input, "parentPositionId")
    ? input.parentPositionId
    : undefined;
  const data = buildPositionData(input);
  delete data.capacity;

  validatePositionText(data);

  try {
    return await fastify.prisma.$transaction(
      async (tx) => {
        const current = await findPosition(
          tx,
          companyId,
          id,
          positionWithActiveDependenciesSelect,
        );

        validateManagementFields(current, data);

        if (hasOwn(data, "departmentId")) {
          await validateDepartment(tx, companyId, data.departmentId);
        }

        if (data.status === "INACTIVE" && current.status !== "INACTIVE") {
          const dependencyCount = Object.values(current._count).reduce(
            (total, count) => total + count,
            0,
          );
          if (dependencyCount > 0) {
            throw createError(
              "غیرفعال‌سازی پست دارای انتساب فعال کارمند یا وابستگی سازمانی فعال ممکن نیست",
              409,
              "POSITION_HAS_ACTIVE_DEPENDENCIES",
            );
          }
        }

        const position = await tx.position.update({
          where: {
            id,
            companyId,
          },
          data,
          select: positionSelect,
        });

        if (parentPositionId !== undefined) {
          await setPrimaryManagerialParent(tx, {
            companyId,
            childPositionId: id,
            parentPositionId: parentPositionId || null,
            effectiveFrom: input.hierarchyEffectiveFrom,
          });
        }

        if (Object.keys(data).length > 0) {
          await syncPositionStructureInterval(tx, {
            companyId,
            position,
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
            action: "POSITION_DEACTIVATED",
            entityType: "POSITION",
            entityId: id,
            oldValues: { status: current.status, title: current.title },
            newValues: {
              status: position.status,
              structuralEffectiveFrom: input.structuralEffectiveFrom ?? null,
            },
          });
        }

        return position;
      },
      {
        isolationLevel: "Serializable",
      },
    );
  } catch (error) {
    handlePositionError(error);
  }
};

export const deletePosition = async (
  fastify,
  companyId,
  id,
  { actorUserId = null } = {},
) => {
  try {
    return await fastify.prisma.$transaction(
      async (tx) => {
        const deleted = await hardDeletePositionInTx(tx, companyId, id);
        if (actorUserId) {
          await auditOrgStructureLifecycle(tx, {
            companyId,
            userId: actorUserId,
            action: "POSITION_HARD_DELETED",
            entityType: "POSITION",
            entityId: id,
            oldValues: {
              title: deleted.title,
              positionCode: deleted.positionCode,
            },
            newValues: null,
          });
        }
        return deleted;
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    handlePositionError(error);
  }
};
