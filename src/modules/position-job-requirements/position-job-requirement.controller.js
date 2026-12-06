import { created, success } from "../../utils/response.js";
import {
  createPositionJobRequirement,
  deletePositionJobRequirement,
  endPositionJobRequirement,
  hardDeletePositionJobRequirement,
  listPositionJobRequirements,
  reactivatePositionJobRequirement,
  updatePositionJobRequirement,
} from "./position-job-requirement.service.js";

export const list = async (request, reply) => {
  const result = await listPositionJobRequirements(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    positionId: request.query.positionId,
    jobId: request.query.jobId,
    asOfDate: request.query.asOfDate,
    includeHistory: request.query.includeHistory === true,
  });
  return success(reply, result);
};

export const create = async (request, reply) => {
  const result = await createPositionJobRequirement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    positionId: request.body.positionId,
    jobId: request.body.jobId,
    data: request.body,
  });
  return created(reply, result, "ارتباط پست و شغل ثبت شد");
};

export const patch = async (request, reply) => {
  const result = await updatePositionJobRequirement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    linkId: request.params.linkId,
    patch: request.body,
  });
  return success(reply, result, "ارتباط پست و شغل به‌روزرسانی شد");
};

export const end = async (request, reply) => {
  const result = await endPositionJobRequirement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    linkId: request.params.linkId,
    validTo: request.body?.validTo,
  });
  return success(reply, result, "ارتباط پست و شغل پایان یافت");
};

export const deactivate = async (request, reply) => {
  const result = await deletePositionJobRequirement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    linkId: request.params.linkId,
    validTo: request.body?.validTo,
  });
  return success(reply, result, "اعتبار ارتباط پست و شغل پایان یافت");
};

export const reactivate = async (request, reply) => {
  const result = await reactivatePositionJobRequirement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    linkId: request.params.linkId,
    ipAddress: request.ip,
  });
  return success(reply, result, "ارتباط پست و شغل دوباره فعال شد");
};

export const remove = async (request, reply) => {
  const result = await hardDeletePositionJobRequirement(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    linkId: request.params.linkId,
    ipAddress: request.ip,
  });
  return success(reply, result, "ارتباط پست و شغل به‌صورت دائمی حذف شد");
};