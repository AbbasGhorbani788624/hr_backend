import { created, success } from "../../utils/response.js";
import {
  cancelDepartmentCompetencyPropagation,
  createDepartmentCompetencyPropagation,
  listDepartmentCompetencyPropagations,
  listPositionsWithPropagations,
  patchDepartmentCompetencyPropagation,
  previewPropagationPositions,
} from "./department-competency-propagation.service.js";

export const list = async (request, reply) => {
  const { companyId, departmentId } = request.params;
  const { status, sourceProfileId } = request.query ?? {};
  const data = await listDepartmentCompetencyPropagations(request.server.prisma, {
    companyId,
    departmentId,
    actorUserId: request.auth.userId,
    status,
    sourceProfileId,
  });
  return success(reply, data);
};

export const create = async (request, reply) => {
  const { companyId, departmentId } = request.params;
  const result = await createDepartmentCompetencyPropagation(request.server.prisma, {
    companyId,
    departmentId,
    actorUserId: request.auth.userId,
    ...request.body,
  });
  return created(reply, result);
};

export const cancel = async (request, reply) => {
  const { companyId, departmentId, propagationId } = request.params;
  const data = await cancelDepartmentCompetencyPropagation(request.server.prisma, {
    companyId,
    departmentId,
    propagationId,
    actorUserId: request.auth.userId,
    reason: request.body?.reason ?? null,
  });
  return success(reply, data, "تخصیص لغو شد");
};

export const patch = async (request, reply) => {
  const { companyId, departmentId, propagationId } = request.params;
  const data = await patchDepartmentCompetencyPropagation(request.server.prisma, {
    companyId,
    departmentId,
    propagationId,
    actorUserId: request.auth.userId,
    ...request.body,
  });
  return success(reply, data, "تخصیص به‌روزرسانی شد");
};

export const preview = async (request, reply) => {
  const { companyId, departmentId } = request.params;
  const data = await previewPropagationPositions(request.server.prisma, {
    companyId,
    departmentId,
    actorUserId: request.auth.userId,
    scopeMode: request.body.scopeMode,
    positionIds: request.body.positionIds ?? [],
    asOfDate: request.query?.asOfDate ?? null,
  });
  return success(reply, data);
};

export const positionsIndex = async (request, reply) => {
  const { companyId, departmentId } = request.params;
  const data = await listPositionsWithPropagations(request.server.prisma, {
    companyId,
    departmentId,
    actorUserId: request.auth.userId,
    asOfDate: request.query?.asOfDate ?? null,
  });
  return success(reply, data);
};