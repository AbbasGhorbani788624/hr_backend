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

  fastify.get(
    "/org-structure/position-job-links",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
            includeAllHistory: { type: "boolean" },
          },
        },
      },
      preHandler,
    },
    controller.derivedPositionJobLinks,
  );

  fastify.get(
    "/org-structure/as-of/catalog",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
            includeInactive: { type: "boolean" },
          },
        },
      },
      preHandler,
    },
    controller.structuralAsOfCatalog,
  );

  fastify.get(
    "/org-structure/as-of/:entityType/:entityId",
    {
      schema: {
        params: {
          type: "object",
          required: ["companyId", "entityType", "entityId"],
          additionalProperties: false,
          properties: {
            companyId: { type: "string", format: "uuid" },
            entityType: { type: "string", enum: ["department", "position", "job"] },
            entityId: { type: "string", format: "uuid" },
          },
        },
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
    controller.structuralAsOfEntity,
  );
}