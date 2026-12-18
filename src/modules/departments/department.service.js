import { createError } from "../../errors/error.js";
import { generateTitleCode } from "../../utils/titleCode.js";
import { hardDeleteDepartmentInTx } from "../shared/catalog-hard-delete.js";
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
import { normalizeNullableText } from "../../utils/text.js";

const departmentSelect = {
  id: true,
  companyId: true,
  parentId: true,
  organizationalLevelId: true,
  name: true,
  code: true,
  description: true,
  mission: true,
  process: true,
  supplementaryDescription: true,
  managerPositionId: true,
  isSalesUnit: true,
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

const clearOtherSalesUnits = async (tx, companyId, exceptDepartmentId) => {
  await tx.department.updateMany({
    where: {
      companyId,
      isSalesUnit: true,
      ...(exceptDepartmentId ? { id: { not: exceptDepartmentId } } : {}),
    },
    data: { isSalesUnit: false },
  });
};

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
    includeResolvedManager = false,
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

  const mapped = items.map(mapDepartment);

  if (includeResolvedManager) {
    const asOfDate = new Date();
    const enriched = await Promise.all(
      mapped.map(async (row) => {
        if (!row.managerPositionId) {
          return {
            ...row,
            resolvedManager: {
              managerEmployee: null,
              ambiguous: false,
              status: "NO_MANAGER_POSITION",
            },
          };
        }
        const resolved = await resolveDepartmentManager(prisma, {
          companyId,
          departmentId: row.id,
          managerPositionId: row.managerPositionId,
          asOfDate,
        });
        let status = "OK";
        if (resolved.ambiguous) status = "AMBIGUOUS";
        else if (!resolved.managerEmployee) status = "VACANT";
        return {
          ...row,
          resolvedManager: {
            managerEmployee: resolved.managerEmployee,
            ambiguous: Boolean(resolved.ambiguous),
            status,
          },
        };
      }),
    );
    return {
      items: enriched,
      meta: getPaginationMeta(total, page, pageSize),
    };
  }

  return {
    items: mapped,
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
  if (!data.code) {
    data.code = generateTitleCode("DEPT", data.name);
  }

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

    if (data.isSalesUnit) {
      await clearOtherSalesUnits(tx, companyId, null);
    }

    try {
      const created = await tx.department.create({
        data: {
          companyId,
          ...data,
        },
        select: departmentSelect,
      });

      if (data.managerPositionId) {
        const managerPosition = await tx.position.findFirst({
          where: {
            id: data.managerPositionId,
            companyId,
            status: "ACTIVE",
          },
          select: { id: true, departmentId: true },
        });
        if (managerPosition?.departmentId == null) {
          await tx.position.update({
            where: { id: managerPosition.id, companyId },
            data: { departmentId: created.id },
          });
        }
      }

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
      data.code = normalizeNullableText(patch.code);
    }
    if (patch.description !== undefined) {
      data.description = normalizeDepartmentInput({
        description: patch.description,
      }).description;
    }
    if (patch.mission !== undefined) {
      data.mission = normalizeNullableText(patch.mission);
    }
    if (patch.process !== undefined) {
      data.process = normalizeNullableText(patch.process);
    }
    if (patch.supplementaryDescription !== undefined) {
      data.supplementaryDescription = normalizeNullableText(
        patch.supplementaryDescription,
      );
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
    if (patch.isSalesUnit !== undefined) {
      data.isSalesUnit = patch.isSalesUnit === true;
      if (data.isSalesUnit) {
        await clearOtherSalesUnits(tx, companyId, id);
      }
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

const positionActiveDependencyCount = (position) =>
  Object.values(position._count ?? {}).reduce((total, count) => total + count, 0);

export const deactivateDepartment = async (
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
    select: { id: true },
  });

  if (!existing) {
    throw createError("واحد سازمانی پیدا نشد", 404, "DEPARTMENT_NOT_FOUND");
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const activeChildCount = await tx.department.count({
        where: { parentId: id, companyId, status: "ACTIVE" },
      });
      if (activeChildCount > 0) {
        throw createError(
          "واحد دارای زیرمجموعهٔ فعال است و حذف آن مجاز نیست",
          409,
          "DEPARTMENT_HAS_CHILDREN",
        );
      }

      const activePositions = await tx.position.findMany({
        where: { departmentId: id, companyId, status: "ACTIVE" },
        select: {
          id: true,
          title: true,
          _count: {
            select: {
              employeeAssignments: { where: { status: "ACTIVE", deletedAt: null } },
              parentRelations: { where: { status: "ACTIVE" } },
              childRelations: { where: { status: "ACTIVE" } },
              managedDepartments: { where: { status: "ACTIVE" } },
            },
          },
        },
      });

      const blockingTitles = [];
      const deactivatePositionIds = [];
      for (const position of activePositions) {
        if (positionActiveDependencyCount(position) > 0) {
          blockingTitles.push(position.title);
        } else {
          deactivatePositionIds.push(position.id);
        }
      }

      if (blockingTitles.length > 0) {
        const quoted = blockingTitles.map((title) => `«${title}»`).join("، ");
        throw createError(
          `واحد دارای پست‌های فعال با انتساب کارمند یا وابستگی سازمانی است: ${quoted}. ابتدا از گام پست‌ها آن‌ها را جدا یا غیرفعال کنید.`,
          409,
          "DEPARTMENT_HAS_POSITIONS",
          { positionTitles: blockingTitles },
        );
      }

      if (deactivatePositionIds.length > 0) {
        await tx.position.updateMany({
          where: { id: { in: deactivatePositionIds }, companyId },
          data: { status: "INACTIVE" },
        });
      }

      await tx.department.update({
        where: { id },
        data: { status: "INACTIVE" },
      });
      return { id, deactivatedPositionCount: deactivatePositionIds.length };
    });
  } catch (error) {
    if (error?.statusCode) {
      throw error;
    }
    throwDepartmentDbError(error);
  }
};

export const hardDeleteDepartment = async (
  prisma,
  { companyId, id, actorUserId },
) => {
  await assertDepartmentActor(prisma, {
    userId: actorUserId,
    companyId,
    action: DEPARTMENT_ACTIONS.WRITE,
  });

  try {
    return await prisma.$transaction(async (tx) =>
      hardDeleteDepartmentInTx(tx, companyId, id),
    );
  } catch (error) {
    if (error?.statusCode) {
      throw error;
    }
    throwDepartmentDbError(error);
  }
};

/** @deprecated از deactivateDepartment یا hardDeleteDepartment استفاده کنید. */
export const deleteDepartment = deactivateDepartment;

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