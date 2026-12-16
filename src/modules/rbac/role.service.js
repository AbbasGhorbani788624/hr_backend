import { createError } from "../../errors/error.js";
import { normalizeNullableText, normalizeText } from "../../utils/text.js";
import {
  GLOBAL_SYSTEM_ROLE_CODES,
  PERMISSION_CATALOG,
  isAssignablePermission,
  isAssignableToCustomRoles,
} from "./permissions.catalog.js";
import {
  assertCompanyAdmin,
  assertCustomRoleShape,
  validateCustomRolePermissionCodes,
} from "./rbac.service.js";

const roleSelect = {
  id: true,
  companyId: true,
  name: true,
  code: true,
  description: true,
  isSystem: true,
  permissions: {
    select: {
      scope: true,
      permission: { select: { code: true, module: true, action: true } },
    },
  },
};

const mapRole = (role) => ({
  id: role.id,
  companyId: role.companyId,
  name: role.name,
  code: role.code,
  description: role.description,
  isSystem: role.isSystem,
  permissions: role.permissions.map((item) => ({
    code: item.permission.code,
    module: item.permission.module,
    action: item.permission.action,
    scope: item.scope,
  })),
});

const mapCatalogItem = (item) => ({
  code: item.code,
  module: item.module,
  action: item.action,
  description: item.description,
  assignableToCustomRoles: isAssignableToCustomRoles(item.code),
  systemManaged: item.systemManaged === true,
});

export const listAssignablePermissions = () =>
  PERMISSION_CATALOG.filter((item) => isAssignableToCustomRoles(item.code)).map(
    mapCatalogItem,
  );

/** Full catalog for role management UI (includes system-managed, non-selectable entries). */
export const listPermissionCatalog = () =>
  PERMISSION_CATALOG.map(mapCatalogItem);

export const listCompanyRoles = async (prisma, { companyId, actorUserId }) => {
  await assertCompanyAdmin(prisma, actorUserId, companyId);

  const roles = await prisma.role.findMany({
    where: { companyId },
    orderBy: [{ companyId: "asc" }, { name: "asc" }],
    select: roleSelect,
  });

  return roles.map(mapRole);
};

export const createCompanyRole = async (
  prisma,
  { companyId, actorUserId, name, code, description, permissionCodes = [] },
) => {
  await assertCompanyAdmin(prisma, actorUserId, companyId);

  const normalizedCode = normalizeText(code);
  if (GLOBAL_SYSTEM_ROLE_CODES.includes(normalizedCode)) {
    throw createError(
      "کد نقش با نقش‌های سیستمی رزرو شده است",
      400,
      "RESERVED_ROLE_CODE",
    );
  }

  validateCustomRolePermissionCodes(permissionCodes);

  try {
    return await prisma.$transaction(async (tx) => {
      const role = await tx.role.create({
        data: {
          companyId,
          name: normalizeText(name),
          code: normalizedCode,
          description: normalizeNullableText(description),
          isSystem: false,
        },
        select: { id: true },
      });

      if (permissionCodes.length > 0) {
        const permissions = await tx.permission.findMany({
          where: { code: { in: permissionCodes } },
          select: { id: true, code: true },
        });
        if (permissions.length !== permissionCodes.length) {
          throw createError("یکی از مجوزها پیدا نشد", 400, "PERMISSION_NOT_FOUND");
        }
        await tx.rolePermission.createMany({
          data: permissions.map((permission) => ({
            roleId: role.id,
            permissionId: permission.id,
            scope: "COMPANY",
          })),
        });
      }

      const loaded = await tx.role.findUnique({
        where: { id: role.id },
        select: roleSelect,
      });
      return mapRole(loaded);
    });
  } catch (error) {
    if (error?.code === "P2002") {
      throw createError("کد نقش در این شرکت تکراری است", 409, "ROLE_CODE_DUPLICATE");
    }
    throw error;
  }
};

export const replaceCompanyRolePermissions = async (
  prisma,
  { companyId, roleId, actorUserId, permissionCodes },
) => {
  await assertCompanyAdmin(prisma, actorUserId, companyId);

  const uniqueCodes = [...new Set(permissionCodes)];
  validateCustomRolePermissionCodes(uniqueCodes);

  const role = await prisma.role.findFirst({
    where: { id: roleId, companyId },
    select: { id: true, companyId: true, code: true, isSystem: true },
  });
  assertCustomRoleShape(role);

  return prisma.$transaction(async (tx) => {
    const permissions = await tx.permission.findMany({
      where: { code: { in: uniqueCodes } },
      select: { id: true, code: true },
    });
    if (permissions.length !== uniqueCodes.length) {
      throw createError("یکی از مجوزها پیدا نشد", 400, "PERMISSION_NOT_FOUND");
    }

    for (const code of uniqueCodes) {
      if (!isAssignableToCustomRoles(code) || !isAssignablePermission(code)) {
        throw createError(
          "مجوز حساس سیستمی به نقش سفارشی قابل انتساب نیست",
          400,
          "PERMISSION_NOT_ASSIGNABLE",
        );
      }
    }

    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (permissions.length > 0) {
      await tx.rolePermission.createMany({
        data: permissions.map((permission) => ({
          roleId,
          permissionId: permission.id,
          scope: "COMPANY",
        })),
      });
    }

    const loaded = await tx.role.findUnique({
      where: { id: roleId },
      select: roleSelect,
    });
    return mapRole(loaded);
  });
};