import { created, success } from "../../utils/response.js";
import {
  createCompanyRole,
  listAssignablePermissions,
  listCompanyRoles,
  listPermissionCatalog,
  replaceCompanyRolePermissions,
} from "./role.service.js";

export const listPermissions = async (request, reply) => {
  return success(reply, listAssignablePermissions());
};

export const listPermissionsCatalog = async (request, reply) => {
  return success(reply, listPermissionCatalog());
};

export const listRoles = async (request, reply) => {
  const result = await listCompanyRoles(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: request.auth.userId,
  });
  return success(reply, result);
};

export const createRole = async (request, reply) => {
  const result = await createCompanyRole(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: request.auth.userId,
    ...request.body,
  });
  return created(reply, result, "نقش سفارشی ایجاد شد");
};

export const setRolePermissions = async (request, reply) => {
  const result = await replaceCompanyRolePermissions(request.server.prisma, {
    companyId: request.params.companyId,
    roleId: request.params.roleId,
    actorUserId: request.auth.userId,
    permissionCodes: request.body.permissionCodes,
  });
  return success(reply, result, "مجوزهای نقش به‌روزرسانی شد");
};