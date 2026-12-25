import { created, success } from "../../utils/response.js";
import {
  createDepartment,
  deactivateDepartment,
  getDepartment,
  getResolvedDepartmentManager,
  hardDeleteDepartment,
  listDepartments,
  setDepartmentManager,
  updateDepartment,
} from "./department.service.js";
import {
  createOrganizationalLevel,
  deleteOrganizationalLevel,
  listOrganizationalLevels,
  updateOrganizationalLevel,
} from "./organizational-level.service.js";

const actorUserId = (request) => request.auth.userId;

export const list = async (request, reply) => {
  const result = await listDepartments(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    ...request.query,
  });
  return success(reply, result);
};

export const get = async (request, reply) => {
  const result = await getDepartment(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
  });
  return success(reply, result);
};

export const create = async (request, reply) => {
  const result = await createDepartment(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return created(reply, result, "واحد سازمانی ایجاد شد");
};

export const patch = async (request, reply) => {
  const result = await updateDepartment(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
    patch: request.body,
  });
  return success(reply, result, "واحد سازمانی به‌روزرسانی شد");
};

export const deactivate = async (request, reply) => {
  const result = await deactivateDepartment(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
    structuralEffectiveFrom: request.body?.structuralEffectiveFrom ?? null,
  });
  return success(reply, result, "واحد سازمانی غیرفعال شد");
};

export const remove = async (request, reply) => {
  const result = await hardDeleteDepartment(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "واحد سازمانی به‌صورت دائمی حذف شد");
};

export const setManager = async (request, reply) => {
  const result = await setDepartmentManager(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    managerPositionId: request.body.managerPositionId ?? null,
    actorUserId: actorUserId(request),
    structuralEffectiveFrom: request.body.structuralEffectiveFrom ?? null,
  });
  return success(reply, result, "پست مدیریتی واحد به‌روزرسانی شد");
};

export const getManager = async (request, reply) => {
  const result = await getResolvedDepartmentManager(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.id,
    actorUserId: actorUserId(request),
    asOfDate: request.query.asOfDate,
  });
  return success(reply, result);
};

export const listLevels = async (request, reply) => {
  const result = await listOrganizationalLevels(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    includeInactive: request.query.includeInactive === true,
  });
  return success(reply, result);
};

export const createLevel = async (request, reply) => {
  const result = await createOrganizationalLevel(request.server.prisma, {
    companyId: request.params.companyId,
    actorUserId: actorUserId(request),
    ...request.body,
  });
  return created(reply, result, "رده سازمانی ایجاد شد");
};

export const patchLevel = async (request, reply) => {
  const result = await updateOrganizationalLevel(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.levelId,
    actorUserId: actorUserId(request),
    patch: request.body,
  });
  return success(reply, result, "رده سازمانی به‌روزرسانی شد");
};

export const removeLevel = async (request, reply) => {
  const result = await deleteOrganizationalLevel(request.server.prisma, {
    companyId: request.params.companyId,
    id: request.params.levelId,
    actorUserId: actorUserId(request),
  });
  return success(reply, result, "رده سازمانی حذف شد");
};