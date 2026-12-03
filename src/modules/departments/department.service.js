import { createError } from "../../errors/error.js";
import { getPagination, getPaginationMeta } from "../../utils/pagination.js";
import {
  DEPARTMENT_ACTIONS,
  assertDepartmentActor,
} from "./department.authorization.js";
import { resolveDepartmentManager } from "./department-manager.resolver.js";
import {
  assertValidManagerPosition,
  assertValidOrganizationalLevel,
  assertValidParentDepartment,
  normalizeDepartmentInput,
} from "./department.validation.js";

const departmentSelect = {
  id: true,
  companyId: true,
  parentId: true,
  organizationalLevelId: true,
  name: true,
  code: true,
  description: true,
  managerPositionId: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  organizationalLevel: {
    select: {
      id: true,
      name: true,
      code: true,
      rank: true,
    },
  },
  parent: {
    select: { id: true, name: true, code: true },
  },
  managerPosition: {
    select: { id: true, title: true, positionCode: true },
  },
};

const mapDepartment = (row) => ({
  ...row,
  createdAt: row.createdAt?.toISOString?.() ?? row.createdAt,
  updatedAt: row.updatedAt?.toISOString?.() ?? row.updatedAt,
});

const throwDepartmentDbError = (error) => {
  if (error?.code === "P2002") {
    throw createError(
      "کد واحد سازمانی در این شرکت تکراری است",
      409,
      "DEPARTMENT_CODE_DUPLICATE",
    );
  }
  if (error?.code === "P2010" || error?.message?.includes("cycle")) {
    throw createError(
      "سلسله‌مراتب واحد سازمانی نمی‌تواند حلقه داشته باشد",
      409,
      "DEPARTMENT_HIERARCHY_CYCLE",
    );
  }
  throw error;
};

export const listDepartments = async (
  prisma,
  {
    companyId,
    actorUserId,
    page = 1,
    pageSize = 20,
    status,
    parentId,
    search,
  },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.READ,
  });

  const { skip, take } = getPagination(page, pageSize);

  const where = {
    companyId,
    ...(status ? { status } : {}),
    ...(parentId !== undefined ? { parentId } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: "insensitive" } },
            { code: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.department.findMany({
      where,
      skip,
      take,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: departmentSelect,
    }),
    prisma.department.count({ where }),
  ]);

  return {
    items: items.map(mapDepartment),
    meta: getPaginationMeta(total, page, pageSize),
  };
};

export const getDepartment = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  const department = await prisma.department.findFirst({
    where: { id, companyId },
    select: departmentSelect,
  });

  if (!department) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId: id,
    action: DEPARTMENT_ACTIONS.READ,
  });

  return mapDepartment(department);
};

export const createDepartment = async (
  prisma,
  { companyId, actorUserId, ...input },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  const data = normalizeDepartmentInput(input);

  return prisma.$transaction(async (tx) => {
    await assertValidParentDepartment(tx, companyId, null, data.parentId);
    await assertValidOrganizationalLevel(
      tx,
      companyId,
      data.organizationalLevelId,
    );
    await assertValidManagerPosition(
      tx,
      companyId,
      null,
      data.managerPositionId,
      { parentId: data.parentId },
    );

    try {
      const created = await tx.department.create({
        data: {
          companyId,
          ...data,
        },
        select: departmentSelect,
      });
      return mapDepartment(created);
    } catch (error) {
      throwDepartmentDbError(error);
    }
  });
};

export const updateDepartment = async (
  prisma,
  { companyId, id, actorUserId, patch },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  const existing = await prisma.department.findFirst({
    where: { id, companyId },
    select: { id: true, parentId: true, managerPositionId: true },
  });
  if (!existing) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  return prisma.$transaction(async (tx) => {
    const data = {};
    if (patch.name != null) {
      data.name = normalizeDepartmentInput({ name: patch.name }).name;
    }
    if (patch.code !== undefined) {
      data.code = normalizeDepartmentInput({ code: patch.code }).code;
    }
    if (patch.description !== undefined) {
      data.description = normalizeDepartmentInput({
        description: patch.description,
      }).description;
    }
    if (patch.status != null) {
      data.status = patch.status;
    }
    if (patch.parentId !== undefined) {
      data.parentId = patch.parentId;
      await assertValidParentDepartment(tx, companyId, id, patch.parentId);
    }
    if (patch.organizationalLevelId !== undefined) {
      data.organizationalLevelId = patch.organizationalLevelId;
      await assertValidOrganizationalLevel(
        tx,
        companyId,
        patch.organizationalLevelId,
      );
    }

    const nextParentId =
      patch.parentId !== undefined ? patch.parentId : existing.parentId;

    if (patch.managerPositionId !== undefined) {
      data.managerPositionId = patch.managerPositionId;
      await assertValidManagerPosition(
        tx,
        companyId,
        id,
        patch.managerPositionId,
        { parentId: nextParentId },
      );
    }

    try {
      const updated = await tx.department.update({
        where: { id },
        data,
        select: departmentSelect,
      });
      return mapDepartment(updated);
    } catch (error) {
      throwDepartmentDbError(error);
    }
  });
};

export const deleteDepartment = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  const existing = await prisma.department.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      _count: {
        select: {
          children: true,
          positions: true,
          departmentCompetencies: true,
        },
      },
    },
  });

  if (!existing) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  if (existing._count.children > 0) {
    throw createError(
      "واحد دارای زیرمجموعه است و حذف آن مجاز نیست",
      409,
      "DEPARTMENT_HAS_CHILDREN",
    );
  }

  if (existing._count.positions > 0) {
    throw createError(
      "واحد دارای پست سازمانی است و حذف آن مجاز نیست",
      409,
      "DEPARTMENT_HAS_POSITIONS",
    );
  }

  try {
    await prisma.department.update({
      where: { id },
      data: { status: "INACTIVE" },
    });
    return { id };
  } catch (error) {
    throwDepartmentDbError(error);
  }
};

export const setDepartmentManager = async (
  prisma,
  { companyId, id, managerPositionId, actorUserId },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.MANAGER_WRITE,
  });

  const existing = await prisma.department.findFirst({
    where: { id, companyId, status: "ACTIVE" },
    select: { id: true, parentId: true },
  });
  if (!existing) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  return prisma.$transaction(async (tx) => {
    await assertValidManagerPosition(
      tx,
      companyId,
      id,
      managerPositionId ?? null,
      { parentId: existing.parentId },
    );

    const updated = await tx.department.update({
      where: { id },
      data: { managerPositionId: managerPositionId ?? null },
      select: departmentSelect,
    });

    return mapDepartment(updated);
  });
};

export const getResolvedDepartmentManager = async (
  prisma,
  { companyId, id, actorUserId, asOfDate },
) => {
  const department = await prisma.department.findFirst({
    where: { id, companyId },
    select: {
      id: true,
      managerPositionId: true,
    },
  });

  if (!department) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    departmentId: id,
    action: DEPARTMENT_ACTIONS.READ,
  });

  const resolved = await resolveDepartmentManager(prisma, {
    companyId,
    departmentId: id,
    managerPositionId: department.managerPositionId,
    asOfDate,
  });

  if (resolved.ambiguous) {
    throw createError(
      "چند انتساب فعال برای پست مدیریتی وجود دارد و مدیر واحد قابل تعیین نیست",
      409,
      "DEPARTMENT_MANAGER_AMBIGUOUS",
    );
  }

  return resolved;
};