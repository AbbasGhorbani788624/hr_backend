import { createError } from "../../errors/error.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";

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
  { name, code = null, description = null, parentId = null },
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
    return await prisma.jobFamily.create({
      data: {
        companyId,
        name: normalizedName,
        code: code ? normalizeText(code) : null,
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
      },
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
  { name, code, description, parentId },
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
    return await prisma.jobFamily.update({
      where: { id_companyId: { id, companyId } },
      data,
      select: {
        id: true,
        name: true,
        code: true,
        description: true,
        parentId: true,
      },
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

export const deleteJobFamily = async (prisma, companyId, id) => {
  const current = await prisma.jobFamily.findFirst({
    where: { id, companyId, status: "ACTIVE" },
    select: {
      id: true,
      _count: { select: { jobs: true } },
    },
  });
  if (!current) {
    throw createError("نوع شغل پیدا نشد", 404, "JOB_FAMILY_NOT_FOUND");
  }

  const activeChildCount = await prisma.jobFamily.count({
    where: { parentId: id, companyId, status: "ACTIVE" },
  });

  if (activeChildCount > 0) {
    throw createError(
      "این نوع شغل زیرمجموعه دارد؛ ابتدا زیرمجموعه‌ها را حذف یا ویرایش کنید.",
      409,
      "JOB_FAMILY_HAS_CHILDREN",
    );
  }

  if (current._count.jobs > 0) {
    return prisma.jobFamily.update({
      where: { id_companyId: { id, companyId } },
      data: { status: "INACTIVE" },
      select: { id: true, name: true },
    });
  }

  return prisma.jobFamily.delete({
    where: { id_companyId: { id, companyId } },
    select: { id: true, name: true },
  });
};