import { created, success } from "../../utils/response.js";
import {
  createEmployee,
  deactivateCompanyEmployee,
  getCompanyEmployeeById,
  getCompanyEmployees,
  updateCompanyEmployee,
  updateCompanyEmployeePassword,
  updateCompanyEmployeeUsername,
} from "./employee.service.js";
import { getEmployeeOrgSummary } from "../org-structure/org-structure.service.js";

export const getOrgSummary = async (request, reply) => {
  const result = await getEmployeeOrgSummary(request.server.prisma, {
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    actorUserId: request.auth.userId,
    asOfDate: request.query.asOfDate,
  });
  return success(reply, result, "خلاصه سازمانی کارمند");
};

export const getById = async (request, reply) => {
  const result = await getCompanyEmployeeById(
    request.server,
    request.auth.userId,
    request.params.companyId,
    request.params.employeeId,
  );

  return success(reply, result, "اطلاعات کارمند دریافت شد");
};

export const list = async (request, reply) => {
  const result = await getCompanyEmployees(
    request.server,
    request.auth.userId,
    request.params.companyId,
    request.query,
  );
  return reply.code(200).send({
    success: true,
    message: "فهرست کاربران دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const create = async (request, reply) => {
  const result = await createEmployee(request.server, {
    ...request.body,
    companyId: request.params.companyId,
    createdById: request.auth.userId,
    ipAddress: request.ip,
  });

  return created(reply, result, "کارمند با موفقیت ایجاد شد");
};

export const update = async (request, reply) => {
  const result = await updateCompanyEmployee(request.server, {
    actorId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    ...request.body,
    ipAddress: request.ip,
  });

  return success(reply, result, "اطلاعات کارمند به‌روزرسانی شد");
};

export const remove = async (request, reply) => {
  const result = await deactivateCompanyEmployee(request.server, {
    actorId: request.auth.userId,
    companyId: request.params.companyId,
    employeeId: request.params.employeeId,
    ipAddress: request.ip,
  });

  return success(
    reply,
    result,
    "دسترسی کاربر غیرفعال شد و همکاری خاتمه یافت؛ سوابق حفظ می‌شوند",
  );
};

export const updateUsername = async (request, reply) => {
  const result = await updateCompanyEmployeeUsername(
    request.server,
    request.auth.userId,
    request.params.companyId,
    request.params.employeeId,
    request.body.username,
    request.ip,
  );
  return success(reply, result, "نام کاربری با موفقیت تغییر کرد");
};

export const updatePassword = async (request, reply) => {
  const result = await updateCompanyEmployeePassword(
    request.server,
    request.auth.userId,
    request.params.companyId,
    request.params.employeeId,
    request.body.password,
    request.ip,
  );
  return success(reply, result, "گذرواژه با موفقیت تغییر کرد");
};
