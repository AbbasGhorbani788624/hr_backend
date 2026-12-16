import { created, success } from "../../../utils/response.js";
import {
  createCompanyUser,
  listCompanyUsers,
  updateCompanyUser,
} from "./company-users.service.js";
import { writeFailedAuditEvent } from "../audit-logs/audit-log.service.js";

export const create = async (request, reply) => {
  let user;
  try {
    user = await createCompanyUser(request.server, {
      ...request.body,
      companyId: request.params.companyId,
      createdById: request.auth.userId,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
  } catch (error) {
    await writeFailedAuditEvent(
      request.server,
      {
        companyId: null,
        actorUserId: request.auth.userId,
        action: "COMPANY_USER_CREATE_FAILED",
        entityType: "USER",
        newValues: { companyId: request.params.companyId },
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      },
      error,
    );
    throw error;
  }
  return created(reply, user, "کاربر با موفقیت برای شرکت ایجاد شد");
};

export const list = async (request, reply) => {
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

export const update = async (request, reply) => {
  let updated;
  try {
    updated = await updateCompanyUser(request.server, {
      companyId: request.params.companyId,
      userId: request.params.userId,
      person: request.body.person,
      user: request.body.user,
      roleCode: request.body.roleCode,
      updatedById: request.auth.userId,
      ipAddress: request.ip,
      userAgent: request.headers["user-agent"],
    });
  } catch (error) {
    await writeFailedAuditEvent(
      request.server,
      {
        companyId: null,
        actorUserId: request.auth.userId,
        action: "COMPANY_USER_UPDATE_FAILED",
        entityType: "USER",
        entityId: request.params.userId,
        newValues: { companyId: request.params.companyId },
        ipAddress: request.ip,
        userAgent: request.headers["user-agent"],
      },
      error,
    );
    throw error;
  }
  return success(reply, updated, "اطلاعات کاربر به‌روزرسانی شد");
};
