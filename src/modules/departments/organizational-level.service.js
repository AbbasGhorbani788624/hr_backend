import { createError } from "../../errors/error.js";
import {
  DEPARTMENT_ACTIONS,
  assertDepartmentActor,
} from "./department.authorization.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import { normalizeLevelInput } from "./department.validation.js";
import { DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS } from "./department-organizational-level.defaults.js";
import { syncOrgLevelStructureInterval } from "../org-structure-temporal/structure-intervals.service.js";
import { assessEntityStructuralHistory } from "../org-structure-lifecycle/structural-history.util.js";
import { hardDeleteOrgLevelInTx } from "../org-structure-lifecycle/hard-delete.policy.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";

const findAvailableRank = async (client, companyId, preferredRank) => {
  let rank = preferredRank;
  while (
    await client.departmentOrganizationalLevel.findFirst({
      where: { companyId, rank },
      select: { id: true },
    })
  ) {
    rank += 1;
  }
  return rank;
};

export const ensureDefaultOrganizationalLevels = async (client, companyId) => {
  for (const spec of DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS) {
    const existing = await client.departmentOrganizationalLevel.findFirst({
      where: { companyId, code: spec.code },
      select: { id: true },
    });
    if (existing) {
      continue;
    }

    const rank = await findAvailableRank(client, companyId, spec.rank);
    const row = await client.departmentOrganizationalLevel.create({
      data: {
        companyId,
        code: spec.code,
        name: spec.name,
        rank,
        isActive: true,
        description: `سطح سازمانی ${spec.name}`,
      },
      select: levelSelect,
    });
    await syncOrgLevelStructureInterval(client, {
      companyId,
      level: row,
      effectiveFrom: null,
    });
  }
};

const levelSelect = {
  id: true,
  companyId: true,
  name: true,
  code: true,
  rank: true,
  description: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
};

const mapLevel = (row) => ({
  ...row,
  createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,
  updatedAt: row.updatedAt?.toISOString?.() ?? row.updatedAt,
});

const throwLevelDbError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "کد یا رتبه رده سازمانی در این شرکت تکراری است",
      409,
      "ORGANIZATIONAL_LEVEL_DUPLICATE",
    );
  }
  throw error;
};

export const listOrganizationalLevels = async (
  prisma,
  { companyId, actorUserId, includeInactive = false },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.READ,
  });

  await ensureDefaultOrganizationalLevels(prisma, companyId);

  const rows = await prisma.departmentOrganizationalLevel.findMany({
    where: {
      companyId,
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ rank: "asc" }, { name: "asc" }],
    select: levelSelect,
  });

  return rows.map(mapLevel);
};

export const createOrganizationalLevel = async (
  prisma,
  { companyId, actorUserId, ...input },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  const data = normalizeLevelInput(input);
  if (!data.name) {
    throw createError("نام رده سازمانی الزامی است", 400, "INVALID_LEVEL_NAME");
  }
  if (!Number.isInteger(data.rank) || data.rank < 1) {
    throw createError("رتبه رده سازمانی باید عدد صحیح مثبت باشد", 400, "INVALID_LEVEL_RANK");
  }
  try {
    const created = await prisma.$transaction(async (tx) => {
      if (!data.code) {
        data.code = await allocateCompanyCode(tx, companyId, "OL");
      }
      const row = await tx.departmentOrganizationalLevel.create({
        data: { companyId, ...data },
        select: levelSelect,
      });
      await syncOrgLevelStructureInterval(tx, {
        companyId,
        level: row,
        effectiveFrom: input.structuralEffectiveFrom,
      });
      return row;
    });
    return mapLevel(created);
  } catch (error) {
    throwLevelDbError(error);
  }
};

export const updateOrganizationalLevel = async (
  prisma,
  { companyId, id, actorUserId, patch },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  const existing = await prisma.departmentOrganizationalLevel.findFirst({
    where: { id, companyId },
    select: { id: true },
  });
  if (!existing) {
    throw createError("رده سازمانی پیدا نشد", 404, "ORGANIZATIONAL_LEVEL_NOT_FOUND");
  }

  const data = {};
  if (patch.name != null) {
    data.name = normalizeLevelInput({ name: patch.name }).name;
  }
  if (patch.code != null) {
    data.code = normalizeLevelInput({ code: patch.code }).code;
  }
  if (patch.rank != null) {
    const rank = Number(patch.rank);
    if (!Number.isInteger(rank) || rank < 1) {
      throw createError("رتبه رده سازمانی باید عدد صحیح مثبت باشد", 400, "INVALID_LEVEL_RANK");
    }
    data.rank = rank;
  }
  if (patch.description !== undefined) {
    data.description = normalizeLevelInput({ description: patch.description }).description;
  }
  if (patch.isActive != null) {
    data.isActive = Boolean(patch.isActive);
  }

  if (data.isActive === false) {
    const inUse = await prisma.department.count({
      where: { companyId, organizationalLevelId: id, status: "ACTIVE" },
    });
    if (inUse > 0) {
      throw createError(
        "رده سازمانی توسط واحدهای فعال استفاده می‌شود",
        409,
        "ORGANIZATIONAL_LEVEL_IN_USE",
      );
    }
  }

  try {
    const updated = await prisma.departmentOrganizationalLevel.update({
      where: { id },
      data,
      select: levelSelect,
    });
    if (Object.keys(data).length > 0) {
      await syncOrgLevelStructureInterval(prisma, {
        companyId,
        level: updated,
        effectiveFrom: patch.structuralEffectiveFrom,
      });
    }
    return mapLevel(updated);
  } catch (error) {
    throwLevelDbError(error);
  }
};

export const deleteOrganizationalLevel = async (
  prisma,
  { companyId, id, actorUserId, structuralEffectiveFrom = null },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  const existing = await prisma.departmentOrganizationalLevel.findFirst({
    where: { id, companyId },
    select: { id: true, name: true, isActive: true },
  });
  if (!existing) {
    throw createError("رده سازمانی پیدا نشد", 404, "ORGANIZATIONAL_LEVEL_NOT_FOUND");
  }

  const inUse = await prisma.department.count({
    where: { companyId, organizationalLevelId: id },
  });
  if (inUse > 0) {
    throw createError(
      "رده سازمانی در واحدهای فعلی استفاده می‌شود. ابتدا واحدها را به‌روزرسانی کنید یا رده را غیرفعال کنید.",
      409,
      "ORGANIZATIONAL_LEVEL_IN_USE",
    );
  }

  const history = await assessEntityStructuralHistory(prisma, "orgLevel", companyId, id);

  if (history.hasStructuralHistory) {
    if (!existing.isActive) {
      throw createError(
        "رده سازمانی قبلاً غیرفعال شده و در تاریخچه ساختار ثبت شده است",
        409,
        "ORGANIZATIONAL_LEVEL_ALREADY_INACTIVE",
      );
    }
    try {
      return await prisma.$transaction(async (tx) => {
        const updated = await tx.departmentOrganizationalLevel.update({
          where: { id },
          data: { isActive: false },
          select: levelSelect,
        });
        await syncOrgLevelStructureInterval(tx, {
          companyId,
          level: updated,
          effectiveFrom: structuralEffectiveFrom,
        });
        await auditOrgStructureLifecycle(tx, {
          companyId,
          userId: actorUserId,
          action: "ORGANIZATIONAL_LEVEL_DEACTIVATED",
          entityType: "DEPARTMENT_ORGANIZATIONAL_LEVEL",
          entityId: id,
          oldValues: { isActive: true, name: existing.name },
          newValues: {
            isActive: false,
            structuralEffectiveFrom: structuralEffectiveFrom ?? null,
          },
        });
        return { id, lifecycle: "deactivated" };
      });
    } catch (error) {
      throwLevelDbError(error);
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const result = await hardDeleteOrgLevelInTx(tx, companyId, id);
      await auditOrgStructureLifecycle(tx, {
        companyId,
        userId: actorUserId,
        action: "ORGANIZATIONAL_LEVEL_HARD_DELETED",
        entityType: "DEPARTMENT_ORGANIZATIONAL_LEVEL",
        entityId: id,
        oldValues: { name: existing.name },
        newValues: null,
      });
      return { ...result, lifecycle: "hard_deleted" };
    });
  } catch (error) {
    if (error?.statusCode) {
      throw error;
    }
    throwLevelDbError(error);
  }
};