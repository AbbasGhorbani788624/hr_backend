import { created, success } from "../../utils/response.js";
import {
  createPosition,
  deletePosition,
  listPositions,
  listPositionCompetencies,
  replacePositionCompetencies,
  updatePosition,
} from "./position.service.js";
import { listActiveManagerialRelations } from "./position-relation.service.js";

export const listRelations = async (request, reply) => {
  const result = await listActiveManagerialRelations(
    request.server.prisma,
    request.auth.companyId,
  );
  return success(reply, result);
};

export const list = async (request, reply) => {
  const result = await listPositions(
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
  const result = await createPosition(
    request.server,
    request.auth.companyId,
    request.body,
  );

  return created(reply, result, "پست سازمانی با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updatePosition(
    request.server,
    request.auth.companyId,
    request.params.id,
    request.body,
  );

  return success(reply, result, "پست سازمانی با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deletePosition(
    request.server,
    request.auth.companyId,
    request.params.id,
  );

  return success(reply, result, "پست سازمانی به‌صورت دائمی حذف شد");
};

export const listCompetencies = async (request, reply) => {
  const result = await listPositionCompetencies(
    request.server,
    request.auth.companyId,
    request.params.id,
  );

  return success(reply, result, "شایستگی‌های پست دریافت شد");
};

export const updateCompetencies = async (request, reply) => {
  const result = await replacePositionCompetencies(
    request.server,
    request.auth.companyId,
    request.params.id,
    request.body,
    request.auth.userId,
  );

  return success(reply, result, "شایستگی‌های پست با موفقیت ویرایش شد");
};
