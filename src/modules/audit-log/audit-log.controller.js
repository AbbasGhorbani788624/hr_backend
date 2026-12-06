import { success } from "../../utils/response.js";
import { listOrganizationAuditLogs } from "./audit-log.service.js";

export const list = async (request, reply) => {
  const result = await listOrganizationAuditLogs(request.server.prisma, {
    userId: request.auth.userId,
    companyId: request.params.companyId,
    entityType: request.query.entityType,
    entityId: request.query.entityId,
    actorUserId: request.query.actorUserId,
    action: request.query.action,
    fromDate: request.query.fromDate,
    toDate: request.query.toDate,
    limit: request.query.limit,
    cursor: request.query.cursor,
  });
  return success(reply, result);
};