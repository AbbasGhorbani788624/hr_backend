import { success, created } from "../../utils/response.js";
import {
  createJobCareerPath,
  getJobCareerPath,
  listJobCareerPathCompetencies,
  listJobCareerPaths,
  listPathsGroupedForJob,
  replaceJobCareerPathCompetencies,
  updateJobCareerPath,
} from "./job-career-path.service.js";

export const list = async (request, reply) => {
  const result = await listJobCareerPaths(
    request.server.prisma,
    request.auth.companyId,
    request.query,
  );

  return success(reply, result, "مسیرهای شغلی دریافت شدند");
};

export const listForJob = async (request, reply) => {
  const result = await listPathsGroupedForJob(
    request.server.prisma,
    request.auth.companyId,
    request.params.jobId,
  );

  return success(reply, result, "مسیرهای شغل دریافت شدند");
};

export const get = async (request, reply) => {
  const result = await getJobCareerPath(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
  );

  return success(reply, result, "مسیر شغلی دریافت شد");
};

export const create = async (request, reply) => {
  const result = await createJobCareerPath(request.server.prisma, {
    companyId: request.auth.companyId,
    createdById: request.auth.userId,
    ...request.body,
  });

  return created(reply, result, "مسیر شغلی ثبت شد");
};

export const patch = async (request, reply) => {
  const result = await updateJobCareerPath(
    request.server.prisma,
    request.auth.companyId,
    request.params.id,
    request.body,
  );

  return success(reply, result, "مسیر شغلی به‌روزرسانی شد");
};

export const listCompetencies = async (request, reply) => {
  const result = await listJobCareerPathCompetencies(
    request.server.prisma,
    request.auth.companyId,
    request.params.pathId,
  );

  return success(reply, result, "شایستگی‌های مسیر دریافت شدند");
};

export const updateCompetencies = async (request, reply) => {
  const result = await replaceJobCareerPathCompetencies(
    request.server.prisma,
    request.auth.companyId,
    request.params.pathId,
    request.body,
  );

  return success(reply, result, "شایستگی‌های مسیر ذخیره شدند");
};