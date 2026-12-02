import { created, success } from "../../utils/response.js";

import {
  createCompetencyLevel,
  deleteCompetencyLevel,
  listCompetencyLevels,
  updateCompetencyLevel,
} from "./competencyLevel.service.js";

export const list = async (request, reply) => {
  const result = await listCompetencyLevels(
    request.server,
    request.competencyCompanyId,
    request.params.id,
  );

  return success(reply, result, "سطوح شایستگی دریافت شدند");
};

export const create = async (request, reply) => {
  const result = await createCompetencyLevel(
    request.server,
    request.competencyCompanyId,
    request.params.id,
    request.body,
  );

  return created(reply, result, "سطح شایستگی با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updateCompetencyLevel(
    request.server,
    request.competencyCompanyId,
    request.params.id,
    request.params.levelId,
    request.body,
  );

  return success(reply, result, "سطح شایستگی با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deleteCompetencyLevel(
    request.server,
    request.competencyCompanyId,
    request.params.id,
    request.params.levelId,
  );

  return success(reply, result, "سطح شایستگی با موفقیت حذف شد");
};
