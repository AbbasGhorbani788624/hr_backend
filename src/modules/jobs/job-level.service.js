import { createError } from "../../errors/error.js";
import { allocateCompanyCode } from "../../services/company-code-sequence.service.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";
import { syncJobLevelStructureInterval } from "../org-structure-temporal/structure-intervals.service.js";
import { hardDeleteJobLevelInTx } from "../org-structure-lifecycle/hard-delete.policy.js";
import { auditOrgStructureLifecycle } from "../org-structure-lifecycle/org-structure-audit.js";

export const listJobLevels = async (prisma, companyId) =>
  prisma.jobLevel.findMany({
    where: { companyId },
    orderBy: [{ rank: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      code: true,
      rank: true,
      description: true,
    },
  });

export const createJobLevel = async (
  prisma,
  companyId,
  { name, code = null, rank, description = null, structuralEffectiveFrom = null },
) => {
  const normalizedName = normalizeText(name);
  if (!normalizedName) {
    throw createError("نام سطح شغل الزامی است", 400, "JOB_LEVEL_NAME_REQUIRED");
  }
  if (!Number.isInteger(rank)) {
    throw createError("رتبه سطح باید عدد صحیح باشد", 400, "JOB_LEVEL_RANK_INVALID");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const resolvedCode = code
        ? normalizeText(code)
        : await allocateCompanyCode(tx, companyId, "JL");

      const created = await tx.jobLevel.create({
        data: {
          companyId,
          name: normalizedName,
          code: resolvedCode,
          rank,
          description: normalizeNullableText(description),
        },
        select: {
          id: true,
          name: true,
          code: true,
          rank: true,
          description: true,
        },
      });
      await syncJobLevelStructureInterval(tx, {
        companyId,
        jobLevel: created,
        effectiveFrom: structuralEffectiveFrom,
      });
      return created;
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "کد سطح شغل در این شرکت تکراری است",
        409,
        "JOB_LEVEL_CODE_DUPLICATE",
      );
    }
    throw error;
  }
};

export const updateJobLevel = async (
  prisma,
  companyId,
  id,
  { name, code, rank, description, structuralEffectiveFrom = null },
) => {
  const current = await prisma.jobLevel.findFirst({
    where: { id, companyId },
    select: { id: true },
  });
  if (!current) {
    throw createError("سطح شغل پیدا نشد", 404, "JOB_LEVEL_NOT_FOUND");
  }

  const data = {};
  if (name !== undefined) {
    const normalizedName = normalizeText(name);
    if (!normalizedName) {
      throw createError("نام سطح شغل الزامی است", 400, "JOB_LEVEL_NAME_REQUIRED");
    }
    data.name = normalizedName;
  }
  if (code !== undefined) {
    data.code = code ? normalizeText(code) : null;
  }
  if (rank !== undefined) {
    if (!Number.isInteger(rank)) {
      throw createError("رتبه سطح باید عدد صحیح باشد", 400, "JOB_LEVEL_RANK_INVALID");
    }
    data.rank = rank;
  }
  if (description !== undefined) {
    data.description = normalizeNullableText(description);
  }

  if (Object.keys(data).length === 0) {
    throw createError("هیچ فیلدی برای به‌روزرسانی ارسال نشده", 400, "JOB_LEVEL_NOTHING_TO_UPDATE");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.jobLevel.update({
        where: { id_companyId: { id, companyId } },
        data,
        select: {
          id: true,
          name: true,
          code: true,
          rank: true,
          description: true,
        },
      });
      await syncJobLevelStructureInterval(tx, {
        companyId,
        jobLevel: updated,
        effectiveFrom: structuralEffectiveFrom,
      });
      return updated;
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError(
        "کد سطح شغل در این شرکت تکراری است",
        409,
        "JOB_LEVEL_CODE_DUPLICATE",
      );
    }
    throw error;
  }
};

export const deleteJobLevel = async (prisma, companyId, id, { actorUserId = null } = {}) => {
  const current = await prisma.jobLevel.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      name: true,
      _count: { select: { jobs: true } },
    },
  });
  if (!current) {
    throw createError("سطح شغل پیدا نشد", 404, "JOB_LEVEL_NOT_FOUND");
  }

  if (current._count.jobs > 0) {
    throw createError(
      `${current._count.jobs} شغل به این سطح وابسته است؛ شغل‌ها را ویرایش کنید یا از غیرفعال‌سازی سطح در صورت وجود امکان استفاده نکنید — حذف دائمی مجاز نیست.`,
      409,
      "JOB_LEVEL_IN_USE",
    );
  }

  return prisma.$transaction(async (tx) => {
    const deleted = await hardDeleteJobLevelInTx(tx, companyId, id);
    if (actorUserId) {
      await auditOrgStructureLifecycle(tx, {
        companyId,
        userId: actorUserId,
        action: "JOB_LEVEL_HARD_DELETED",
        entityType: "JOB_LEVEL",
        entityId: id,
        oldValues: { name: current.name },
        newValues: null,
      });
    }
    return deleted;
  });
};