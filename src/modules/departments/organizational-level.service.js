import { createError } from "../../errors/error.js";
import {
  DEPARTMENT_ACTIONS,
  assertDepartmentActor,
} from "./department.authorization.js";
import { generateTitleCode } from "../../utils/titleCode.js";
import { normalizeLevelInput } from "./department.validation.js";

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
  if (!data.code) {
    data.code = generateTitleCode("LVL", data.name);
  }

  try {
    const created = await prisma.departmentOrganizationalLevel.create({
      data: { companyId, ...data },
      select: levelSelect,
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
    return mapLevel(updated);
  } catch (error) {
    throwLevelDbError(error);
  }
};

export const deleteOrganizationalLevel = async (
  prisma,
  { companyId, id, actorUserId },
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

  const inUse = await prisma.department.count({
    where: { companyId, organizationalLevelId: id },
  });
  if (inUse > 0) {
    throw createError(
      "رده سازمانی دارای واحد سازمانی است و حذف آن مجاز نیست",
      409,
      "ORGANIZATIONAL_LEVEL_IN_USE",
    );
  }

  try {
    await prisma.departmentOrganizationalLevel.delete({ where: { id } });
    return { id };
  } catch (error) {
    throwLevelDbError(error);
  }
};