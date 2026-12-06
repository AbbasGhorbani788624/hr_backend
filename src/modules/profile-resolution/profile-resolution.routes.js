import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./profile-resolution.controller.js";

const companyEmployeeParams = {
  type: "object",
  required: ["companyId", "employeeId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
  },
};

export default async function profileResolutionRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/employees/:employeeId/profile-resolution",
    {
      schema: {
        params: companyEmployeeParams,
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
    controller.resolveForEmployee,
  );

  fastify.get(
    "/employees/:employeeId/profile-org-alignment",
    {
      schema: {
        params: companyEmployeeParams,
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
    controller.compareOrgAlignment,
  );

  fastify.get(
    "/employees/:employeeId/org-placement",
    {
      schema: {
        params: companyEmployeeParams,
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
    controller.orgPlacementForEmployee,
  );

  fastify.get(
    "/employees/:employeeId/competency-unified",
    {
      schema: {
        params: companyEmployeeParams,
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
    controller.unifiedCompetencyAssessmentForEmployee,
  );
}