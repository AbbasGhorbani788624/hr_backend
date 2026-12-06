import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./org-structure.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

export default async function orgStructureRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/org-structure/overview",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    controller.overview,
  );
}