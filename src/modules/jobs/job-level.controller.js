import { created, success } from "../../utils/response.js";
import {
  createJobLevel,
  deleteJobLevel,
  listJobLevels,
  updateJobLevel,
} from "./job-level.service.js";

export const list = async (request, reply) => {
  const result = await listJobLevels(request.server.prisma, request.auth.companyId);
  return success(reply, result);
};

export const create = async (request, reply) => {
  const result = await createJobLevel(
    request.server.prisma,
    request.auth.companyId,
    request.body,
  );
  return created(reply, result, "سطح شغل ثبت شد");
};

export const patch = async (request, reply) => {
  const result = await updateJobLevel(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
    request.body,
  );
  return success(reply, result, "سطح به‌روزرسانی شد");
};

export const remove = async (request, reply) => {
  const result = await deleteJobLevel(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
    { actorUserId: request.auth.userId },
  );
  return success(reply, result, "سطح حذف شد");
};