import { created, success } from "../../utils/response.js";
import {
  createCompanyUser,
  createCompanyWithAdmin,
  getCompanies,
  getCompany,
  listCompanyUsers,
  setCompanyActiveStatus,
  updateCompany,
  updateCompanyUser,
} from "./company.service.js";

export const create = async (request, reply) => {
  const company = await createCompanyWithAdmin(request.server, {
    ...request.body,
    createdById: request.auth.userId,
    ipAddress: request.ip,
  });

  return created(reply, company, "شرکت و ادمین آن با موفقیت ایجاد شدند");
};

export const list = async (request, reply) => {
  const result = await getCompanies(request.server, request.query);
  return reply.code(200).send({
    success: true,
    message: "فهرست شرکت‌ها دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const get = async (request, reply) => {
  const company = await getCompany(request.server, request.params.companyId);
  return success(reply, company, "اطلاعات شرکت دریافت شد");
};

export const update = async (request, reply) => {
  const company = await updateCompany(request.server, {
    companyId: request.params.companyId,
    company: request.body,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
  });
  return success(reply, company, "اطلاعات شرکت با موفقیت ویرایش شد");
};

export const createUser = async (request, reply) => {
  const user = await createCompanyUser(request.server, {
    ...request.body,
    companyId: request.params.companyId,
    createdById: request.auth.userId,
    ipAddress: request.ip,
  });
  return created(reply, user, "کاربر با موفقیت برای شرکت ایجاد شد");
};

export const listUsers = async (request, reply) => {
  const result = await listCompanyUsers(request.server, {
    companyId: request.params.companyId,
    query: request.query,
  });
  return reply.code(200).send({
    success: true,
    message: "فهرست کاربران شرکت دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const patchUser = async (request, reply) => {
  const updated = await updateCompanyUser(request.server, {
    companyId: request.params.companyId,
    userId: request.params.userId,
    person: request.body.person,
    user: request.body.user,
    roleCode: request.body.roleCode,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
  });
  return success(reply, updated, "اطلاعات کاربر به‌روزرسانی شد");
};

export const deactivate = async (request, reply) => {
  const company = await setCompanyActiveStatus(request.server, {
    companyId: request.params.companyId,
    isActive: false,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
  });
  return success(reply, company, "شرکت غیرفعال شد");
};

export const updateStatus = async (request, reply) => {
  const company = await setCompanyActiveStatus(request.server, {
    companyId: request.params.companyId,
    isActive: request.body.isActive,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
  });
  return success(
    reply,
    company,
    company.isActive ? "شرکت فعال شد" : "شرکت غیرفعال شد",
  );
};
