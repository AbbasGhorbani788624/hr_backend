import requireSuperAdmin from "../security/access.js";
import { SUPER_ADMIN_AUDIT_ACTIONS } from "./audit-log.service.js";
import * as auditLogController from "./audit-log.controller.js";

const listSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      actor: { type: "string", maxLength: 100 },
      action: { type: "string", enum: SUPER_ADMIN_AUDIT_ACTIONS },
      entityType: { type: "string", enum: ["COMPANY", "USER"] },
      outcome: { type: "string", enum: ["SUCCESS", "FAILURE"] },
      fromDate: { type: "string", format: "date-time" },
      toDate: { type: "string", format: "date-time" },
    },
  },
};

const paramsSchema = {
  type: "object",
  required: ["auditLogId"],
  additionalProperties: false,
  properties: {
    auditLogId: { type: "string", format: "uuid" },
  },
};

export default async function superAdminAuditLogRoutes(fastify) {
  const protectedBySuperAdmin = [fastify.authenticate, requireSuperAdmin];

  fastify.get(
    "/",
    {
      schema: listSchema,
      preHandler: protectedBySuperAdmin,
    },
    auditLogController.list,
  );

  fastify.get(
    "/:auditLogId",
    {
      schema: { params: paramsSchema },
      preHandler: protectedBySuperAdmin,
    },
    auditLogController.get,
  );
}
