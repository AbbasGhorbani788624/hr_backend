import { created, success } from "../../../utils/response.js";
import {
  createGlobalUser,
  getGlobalUser,
  listCompanyOptions,
  listGlobalUsers,
  listUserAuditLogs,
  setGlobalSuperAdminRole,
  updateGlobalUser,
} from "./global-users.service.js";

export const list = async (request, reply) => {
  const result = await listGlobalUsers(request.server, request.query);
  return reply.code(200).send({
    success: true,
    message: "فهرست کاربران سامانه دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const companies = async (request, reply) => {
  const result = await listCompanyOptions(request.server, request.query);
  return reply.code(200).send({
    success: true,
    message: "فهرست شرکت‌ها دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const create = async (request, reply) => {
  const user = await createGlobalUser(request.server, {
    ...request.body,
    actorUserId: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
  return created(reply, user, "کاربر با موفقیت ایجاد شد");
};

export const get = async (request, reply) => {
  const user = await getGlobalUser(request.server, request.params.userId);
  return success(reply, user, "اطلاعات کاربر دریافت شد");
};

export const update = async (request, reply) => {
  const user = await updateGlobalUser(request.server, {
    ...request.body,
    userId: request.params.userId,
    actorUserId: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
  return success(reply, user, "اطلاعات حساب کاربر به‌روزرسانی شد");
};

export const updateSuperAdminRole = async (request, reply) => {
  const user = await setGlobalSuperAdminRole(request.server, {
    userId: request.params.userId,
    isSuperAdmin: request.body.isSuperAdmin,
    actorUserId: request.auth.userId,
    ipAddress: request.ip,
    userAgent: request.headers["user-agent"],
  });
  return success(reply, user, "نقش Super Admin به‌روزرسانی شد");
};

export const auditLogs = async (request, reply) => {
  const result = await listUserAuditLogs(request.server, {
    userId: request.params.userId,
    page: request.query.page,
    limit: request.query.limit,
  });
  return reply.code(200).send({
    success: true,
    message: "تاریخچه عملیات کاربر دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};
