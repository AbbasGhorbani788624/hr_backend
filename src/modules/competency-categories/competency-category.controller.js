import { created, success } from "../../utils/response.js";
import {
  createCompetencyCategory,
  deleteCompetencyCategory,
  listCompetencyCategories,
  updateCompetencyCategory,
} from "./competency-category.service.js";

export const list = async (request, reply) => {
  const result = await listCompetencyCategories(
    request.server,
    request.auth.companyId,
    request.query,
  );

  return success(reply, result, "دسته‌بندی‌های شایستگی دریافت شدند");
};

export const create = async (request, reply) => {
  const result = await createCompetencyCategory(
    request.server,
    request.auth.companyId,
    request.body,
  );

  return created(reply, result, "دسته‌بندی شایستگی با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updateCompetencyCategory(
    request.server,
    request.auth.companyId,
    request.params.id,
    request.body,
  );

  return success(reply, result, "دسته‌بندی شایستگی با موفقیت ویرایش شد");
};

export const remove = async (request, reply) => {
  const result = await deleteCompetencyCategory(
    request.server,
    request.auth.companyId,
    request.params.id,
  );

  return success(reply, result, "دسته‌بندی شایستگی با موفقیت حذف شد");
};
