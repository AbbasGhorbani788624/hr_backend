import { created, success } from "../../../utils/response.js";
import {
  createCompanyWithAdmin,
  getCompanyAuditLogs,
  getCompanies,
  getCompany,
  setCompanyActiveStatus,
  updateCompany,
} from "./company.service.js";

export const create = async (request, reply) => {
  const company = await createCompanyWithAdmin(request.server, {
    ...request.body,
    createdById: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });

  return created(
    reply,
    company,
    request.body.admin
      ? "شرکت و ادمین آن با موفقیت ایجاد شدند"
      : "شرکت با موفقیت ایجاد شد",
  );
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

export const listAuditLogs = async (request, reply) => {
  const result = await getCompanyAuditLogs(request.server, {
    companyId: request.params.companyId,
    page: request.query.page,
    limit: request.query.limit,
  });
  return reply.code(200).send({
    success: true,
    message: "تاریخچه عملیات شرکت دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const update = async (request, reply) => {
  const company = await updateCompany(request.server, {
    companyId: request.params.companyId,
    company: request.body,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
  return success(reply, company, "اطلاعات شرکت با موفقیت ویرایش شد");
};

export const deactivate = async (request, reply) => {
  const company = await setCompanyActiveStatus(request.server, {
    companyId: request.params.companyId,
    isActive: false,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
  return success(reply, company, "شرکت غیرفعال شد");
};

export const updateStatus = async (request, reply) => {
  const company = await setCompanyActiveStatus(request.server, {
    companyId: request.params.companyId,
    isActive: request.body.isActive,
    updatedById: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
  return success(
    reply,
    company,
    company.isActive ? "شرکت فعال شد" : "شرکت غیرفعال شد",
  );
};
