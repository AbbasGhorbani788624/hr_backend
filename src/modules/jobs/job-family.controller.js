import { created, success } from "../../utils/response.js";
import {
  createJobFamily,
  deleteJobFamily,
  listJobFamilies,
  updateJobFamily,
} from "./job-family.service.js";

export const list = async (request, reply) => {
  const result = await listJobFamilies(request.server.prisma, request.auth.companyId);
  return success(reply, result);
};

export const create = async (request, reply) => {
  const result = await createJobFamily(
    request.server.prisma,
    request.auth.companyId,
    request.body,
  );
  return created(reply, result, "خانواده شغل ثبت شد");
};

export const patch = async (request, reply) => {
  const result = await updateJobFamily(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
    request.body,
  );
  return success(reply, result, "نوع شغل به‌روزرسانی شد");
};

export const remove = async (request, reply) => {
  const result = await deleteJobFamily(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
    { actorUserId: request.auth.userId },
  );
  const message =
    result.lifecycle === "deactivated"
      ? "خانواده شغل غیرفعال شد (سوابق حفظ شد)"
      : "خانواده شغل به‌صورت دائمی حذف شد";
  return success(reply, result, message);
};