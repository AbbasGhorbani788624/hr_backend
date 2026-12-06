import { createError } from "../../errors/error.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";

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
  { name, code = null, rank, description = null },
) => {
  const normalizedName = normalizeText(name);
  if (!normalizedName) {
    throw createError("نام سطح شغل الزامی است", 400, "JOB_LEVEL_NAME_REQUIRED");
  }
  if (!Number.isInteger(rank)) {
    throw createError("رتبه سطح باید عدد صحیح باشد", 400, "JOB_LEVEL_RANK_INVALID");
  }

  try {
    return await prisma.jobLevel.create({
      data: {
        companyId,
        name: normalizedName,
        code: code ? normalizeText(code) : null,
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
  { name, code, rank, description },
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
    return await prisma.jobLevel.update({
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

export const deleteJobLevel = async (prisma, companyId, id) => {
  const current = await prisma.jobLevel.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      _count: { select: { jobs: true } },
    },
  });
  if (!current) {
    throw createError("سطح شغل پیدا نشد", 404, "JOB_LEVEL_NOT_FOUND");
  }

  if (current._count.jobs > 0) {
    throw createError(
      `${current._count.jobs} شغل به این سطح وابسته است؛ تا زمانی که شغل‌ها را ویرایش نکرده‌اید حذف ممکن نیست.`,
      409,
      "JOB_LEVEL_IN_USE",
    );
  }

  return prisma.jobLevel.delete({
    where: { id_companyId: { id, companyId } },
    select: { id: true, name: true },
  });
};