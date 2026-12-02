import { created, success } from "../../utils/response.js";
import {
  createEmployee,
  getCompanyEmployees,
  updateCompanyEmployeePassword,
  updateCompanyEmployeeUsername,
} from "./employee.service.js";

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
