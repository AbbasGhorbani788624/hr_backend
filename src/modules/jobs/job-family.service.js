import { createError } from "../../errors/error.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";
import { syncJobFamilyStructureInterval } from "../org-structure-temporal/structure-intervals.service.js";
import { hardDeleteJobFamilyInTx } from "../org-structure-lifecycle/hard-delete.policy.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";

export const listJobFamilies = async (prisma, companyId) =>
  prisma.jobFamily.findMany({
    where: { companyId, status: "ACTIVE" },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      code: true,
      description: true,
      parentId: true,
    },
  });

export const createJobFamily = async (
  prisma,
  companyId,
  {
    name,
    code = null,
    description = null,
    parentId = null,
    structuralEffectiveFrom = null,
  },
) => {
  const normalizedName = normalizeText(name);
  if (!normalizedName) {
    throw createError("نام خانواده شغل الزامی است", 400, "JOB_FAMILY_NAME_REQUIRED");
  }

  if (parentId) {
    const parent = await prisma.jobFamily.findFirst({
      where: { id: parentId, companyId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!parent) {
      throw createError("خانواده والد پیدا نشد", 400, "JOB_FAMILY_PARENT_NOT_FOUND");
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const resolvedCode = code
        ? normalizeText(code)
        : await allocateCompanyCode(tx, companyId, "JF");

      const created = await tx.jobFamily.create({
        data: {
          companyId,
          name: normalizedName,
          code: resolvedCode,
          description: normalizeNullableText(description),
          parentId,
          status: "ACTIVE",
        },
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          parentId: true,
          status: true,
        },
      });
      await syncJobFamilyStructureInterval(tx, {
        companyId,
        jobFamily: created,
        effectiveFrom: structuralEffectiveFrom,
      });
      return created;
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "کد خانواده شغل در این شرکت تکراری است",
        409,
        "JOB_FAMILY_CODE_DUPLICATE",
      );
    }
    throw error;
  }
};

export const updateJobFamily = async (
  prisma,
  companyId,
  id,
  { name, code, description, parentId, structuralEffectiveFrom = null },
) => {
  const current = await prisma.jobFamily.findFirst({
    where: { id, companyId, status: "ACTIVE" },
    select: { id: true },
  });
  if (!current) {
    throw createError("نوع شغل پیدا نشد", 404, "JOB_FAMILY_NOT_FOUND");
  }

  const data = {};
  if (name !== undefined) {
    const normalizedName = normalizeText(name);
    if (!normalizedName) {
      throw createError("نام خانواده شغل الزامی است", 400, "JOB_FAMILY_NAME_REQUIRED");
    }
    data.name = normalizedName;
  }
  if (code !== undefined) {
    data.code = code ? normalizeText(code) : null;
  }
  if (description !== undefined) {
    data.description = normalizeNullableText(description);
  }
  if (parentId !== undefined) {
    if (parentId) {
      if (parentId === id) {
        throw createError("نوع شغل نمی‌تواند والد خودش باشد", 400, "JOB_FAMILY_PARENT_INVALID");
      }
      const parent = await prisma.jobFamily.findFirst({
        where: { id: parentId, companyId, status: "ACTIVE" },
        select: { id: true },
      });
      if (!parent) {
        throw createError("خانواده والد پیدا نشد", 400, "JOB_FAMILY_PARENT_NOT_FOUND");
      }
    }
    data.parentId = parentId;
  }

  if (Object.keys(data).length === 0) {
    throw createError("هیچ فیلدی برای به‌روزرسانی ارسال نشده", 400, "JOB_FAMILY_NOTHING_TO_UPDATE");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.jobFamily.update({
        where: { id_companyId: { id, companyId } },
        data,
        select: {
          id: true,
          name: true,
          code: true,
          description: true,
          parentId: true,
          status: true,
        },
      });
      await syncJobFamilyStructureInterval(tx, {
        companyId,
        jobFamily: updated,
        effectiveFrom: structuralEffectiveFrom,
      });
      return updated;
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "کد خانواده شغل در این شرکت تکراری است",
        409,
        "JOB_FAMILY_CODE_DUPLICATE",
      );
    }
    throw error;
  }
};

export const deleteJobFamily = async (
  prisma,
  companyId,
  id,
  { actorUserId = null, structuralEffectiveFrom = null } = {},
) => {
  const current = await prisma.jobFamily.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      name: true,
      status: true,
      _count: { select: { jobs: true, children: true } },
    },
  });
  if (!current) {
    throw createError("نوع شغل پیدا نشد", 404, "JOB_FAMILY_NOT_FOUND");
  }

  const mustDeactivate =
    current._count.jobs > 0 || current._count.children > 0;

  if (mustDeactivate) {
    if (current.status === "INACTIVE") {
      throw createError(
        "خانواده شغل قبلاً غیرفعال شده و هنوز در سوابق شغل‌ها یا زیرمجموعه‌ها استفاده می‌شود",
        409,
        "JOB_FAMILY_ALREADY_INACTIVE",
      );
    }
    return prisma.$transaction(async (tx) => {
      const updated = await tx.jobFamily.update({
        where: { id_companyId: { id, companyId } },
        data: { status: "INACTIVE" },
        select: {
          id: true,
          name: true,
          code: true,
          parentId: true,
          status: true,
        },
      });
      await syncJobFamilyStructureInterval(tx, {
        companyId,
        jobFamily: updated,
        effectiveFrom: structuralEffectiveFrom,
      });
      if (actorUserId) {
        await auditOrgStructureLifecycle(tx, {
          companyId,
          userId: actorUserId,
          action: "JOB_FAMILY_DEACTIVATED",
          entityType: "JOB_FAMILY",
          entityId: id,
          oldValues: { status: "ACTIVE", name: current.name },
          newValues: {
            status: "INACTIVE",
            structuralEffectiveFrom: structuralEffectiveFrom ?? null,
          },
        });
      }
      return { id: updated.id, name: updated.name, lifecycle: "deactivated" };
    });
  }

  return prisma.$transaction(async (tx) => {
    const deleted = await hardDeleteJobFamilyInTx(tx, companyId, id);
    if (actorUserId) {
      await auditOrgStructureLifecycle(tx, {
        companyId,
        userId: actorUserId,
        action: "JOB_FAMILY_HARD_DELETED",
        entityType: "JOB_FAMILY",
        entityId: id,
        oldValues: { name: deleted.name },
        newValues: null,
      });
    }
    return { ...deleted, lifecycle: "hard_deleted" };
  });
};