import { success } from "../../../utils/response.js";
import {
  getSuperAdminAuditLog,
  listSuperAdminAuditLogs,
} from "./audit-log.service.js";

export const list = async (request, reply) => {
  const result = await listSuperAdminAuditLogs(
    request.server,
    request.query,
  );
  return reply.code(200).send({
    success: true,
    message: "گزارش عملیات مدیریتی دریافت شد",
    data: result.data,
    pagination: result.pagination,
  });
};

export const get = async (request, reply) => {
  const result = await getSuperAdminAuditLog(
    request.server,
    request.params.auditLogId,
  );
  return success(reply, result, "جزئیات رویداد Audit دریافت شد");
};
