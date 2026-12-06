import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./audit-log.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: { companyId: { type: "string", format: "uuid" } },
};

export default async function auditLogRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/audit-logs",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            entityType: { type: "string", maxLength: 120 },
            entityId: { type: "string", format: "uuid" },
            actorUserId: { type: "string", format: "uuid" },
            action: { type: "string", maxLength: 120 },
            fromDate: { type: "string", format: "date" },
            toDate: { type: "string", format: "date" },
            limit: { type: "integer", minimum: 1, maximum: 200 },
            cursor: { type: "string", format: "uuid" },
          },
        },
      },
      preHandler,
    },
    controller.list,
  );
}