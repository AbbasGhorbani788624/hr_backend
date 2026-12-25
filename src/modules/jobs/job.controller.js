import { created, success } from "../../utils/response.js";
import {
  createJob,
  deleteJob,
  getJob,
  listJobs,
  listJobCompetencies,
  replaceJobCompetencies,
  updateJob,
} from "./job.service.js";

export const get = async (request, reply) => {
  const result = await getJob(
    request.server,
    request.auth.companyId,
    request.params.id,
  );

  return success(reply, result, "شغل دریافت شد");
};

export const list = async (request, reply) => {
  const result = await listJobs(
    request.server,
    request.auth.companyId,
    request.query,
  );

  return reply.code(200).send({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
};

export const create = async (request, reply) => {
  const result = await createJob(
    request.server,
    request.auth.companyId,
    request.body,
  );

  return created(reply, result, "شغل با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updateJob(
    request.server,
    request.auth.companyId,
    request.params.id,
    request.body,
    { actorUserId: request.auth.userId },
  );

  return success(reply, result, "شغل با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deleteJob(
    request.server,
    request.auth.companyId,
    request.params.id,
    { actorUserId: request.auth.userId },
  );

  return success(reply, result, "شغل به‌صورت دائمی حذف شد");
};

export const listCompetencies = async (request, reply) => {
  const result = await listJobCompetencies(
    request.server,
    request.auth.companyId,
    request.params.jobId,
  );

  return success(reply, result, "شایستگی‌های شغل دریافت شدند");
};

export const updateCompetencies = async (request, reply) => {
  const result = await replaceJobCompetencies(
    request.server,
    request.auth.companyId,
    request.params.jobId,
    request.body,
    request.auth.userId,
  );

  return success(reply, result, "شایستگی‌های شغل با موفقیت ویرایش شدند");
};
