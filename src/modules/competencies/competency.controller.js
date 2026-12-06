import { created, success } from "../../utils/response.js";
import {
  createCompetency,
  deleteCompetency,
  getCompetencyDeleteImpact,
  listCompetencies,
  updateCompetency,
} from "./competency.service.js";

export const list = async (request, reply) => {
  const result = await listCompetencies(request.server, {
    ...request.query,
    companyId: request.params.companyId,
  });

  return reply.code(200).send({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
};

export const create = async (request, reply) => {
  const result = await createCompetency(request.server, {
    ...request.body,
    companyId: request.params.companyId,
  });

  return created(reply, result, "شایستگی با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updateCompetency(request.server, {
    ...request.body,
    companyId: request.params.companyId,
    id: request.params.id,
  });

  return success(reply, result, "شایستگی با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deleteCompetency(request.server, {
    companyId: request.params.companyId,
    id: request.params.id,
  });

  return success(reply, result, "شایستگی به‌صورت دائمی حذف شد");
};

export const deleteImpact = async (request, reply) => {
  const result = await getCompetencyDeleteImpact(request.server, {
    companyId: request.params.companyId,
    id: request.params.id,
  });

  return reply.code(200).send({
    success: true,
    data: result,
  });
};