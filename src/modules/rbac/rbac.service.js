import { createError } from "../../errors/error.js";
import {
  GLOBAL_SYSTEM_ROLE_CODES,
  SYSTEM_ROLE_CODES,
  isAssignablePermission,
  isAssignableToCustomRoles,
  isCatalogPermission,
} from "./permissions.catalog.js";

const companyAdminWhere = (userId, companyId) => ({
  userId,
  companyId,
  company: { is: { isActive: true } },
  role: { is: { companyId: null, code: SYSTEM_ROLE_CODES.COMPANY_ADMIN } },
});

export const isSuperAdmin = async (tx, userId) => {
  const assignment = await tx.userCompanyRole.findFirst({
    where: {
      userId,
      companyId: null,
      role: { is: { code: SYSTEM_ROLE_CODES.SUPER_ADMIN, companyId: null } },
    },
    select: { id: true },
  });
  return Boolean(assignment);
};

export const isCompanyAdmin = async (tx, userId, companyId) => {
  const assignment = await tx.userCompanyRole.findFirst({
    where: companyAdminWhere(userId, companyId),
    select: { id: true },
  });
  return Boolean(assignment);
};

export const userHasPermission = async (
  tx,
  userId,
  companyId,
  permissionCode,
) => {
  if (await isSuperAdmin(tx, userId)) {
    return true;
  }

  if (await isCompanyAdmin(tx, userId, companyId)) {
    return true;
  }

  const grant = await tx.rolePermission.findFirst({
    where: {
      permission: { code: permissionCode },
      role: {
        userRoles: {
          some: {
            userId,
            companyId,
            company: { is: { isActive: true } },
          },
        },
        OR: [{ companyId }, { companyId: null, isSystem: true }],
      },
    },
    select: { id: true },
  });

  return Boolean(grant);
};

export const assertPermission = async (
  tx,
  { userId, companyId, permissionCode, message, code = "FORBIDDEN" },
) => {
  const allowed = await userHasPermission(
    tx,
    userId,
    companyId,
    permissionCode,
  );
  if (!allowed) {
    throw createError(message ?? "دسترسی به این عملیات مجاز نیست", 403, code);
  }
};

export const assertCompanyAdmin = async (tx, userId, companyId) => {
  if (await isSuperAdmin(tx, userId)) {
    return;
  }
  if (!(await isCompanyAdmin(tx, userId, companyId))) {
    throw createError("شما مدیر این شرکت نیستید", 403, "FORBIDDEN");
  }
};

export const validateCustomRolePermissionCodes = (permissionCodes) => {
  for (const code of permissionCodes) {
    if (!isCatalogPermission(code)) {
      throw createError(
        "یکی از مجوزهای انتخاب‌شده برای نقش سفارشی مجاز نیست",
        400,
        "PERMISSION_NOT_ASSIGNABLE",
      );
    }
    if (!isAssignableToCustomRoles(code) || !isAssignablePermission(code)) {
      throw createError(
        "مجوز حساس سیستمی به نقش سفارشی قابل انتساب نیست",
        400,
        "PERMISSION_NOT_ASSIGNABLE",
      );
    }
  }
};

export const assertCustomRoleShape = (role) => {
  if (!role) {
    throw createError("نقش پیدا نشد", 404, "ROLE_NOT_FOUND");
  }
  if (role.companyId == null) {
    throw createError(
      "نقش‌های سیستمی از این مسیر قابل ویرایش نیستند",
      403,
      "SYSTEM_ROLE_IMMUTABLE",
    );
  }
  if (GLOBAL_SYSTEM_ROLE_CODES.includes(role.code)) {
    throw createError(
      "کد نقش با نقش‌های سیستمی رزرو شده است",
      400,
      "RESERVED_ROLE_CODE",
    );
  }
};