import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./employee-competency.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const sources = ["SELF_DECLARED", "ASSESSMENT", "EXAM", "AI"];

export default async function employeeCompetencyRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            status: { type: "string", enum: ["PENDING", "APPROVED"] },
            employeeId: { type: "string", format: "uuid" },
            page: { type: "integer", minimum: 1 },
            limit: { type: "integer", minimum: 1, maximum: 100 },
          },
        },
      },
      preHandler,
    },
    controller.list,
  );

  fastify.post(
    "/assessments",
    {
      schema: {
        params: companyParams,
        body: {
          type: "object",
          additionalProperties: false,
          required: ["employeeId", "competencyId", "currentLevelId"],
          properties: {
            employeeId: { type: "string", format: "uuid" },
            competencyId: { type: "string", format: "uuid" },
            currentLevelId: { type: "string", format: "uuid" },
            source: { type: "string", enum: sources },
            evidence: { anyOf: [{ type: "string" }, { type: "null" }] },
          },
        },
      },
      preHandler,
    },
    controller.assess,
  );

  fastify.post(
    "/:employeeCompetencyId/approve",
    {
      schema: {
        params: {
          type: "object",
          required: ["companyId", "employeeCompetencyId"],
          additionalProperties: false,
          properties: {
            companyId: { type: "string", format: "uuid" },
            employeeCompetencyId: { type: "string", format: "uuid" },
          },
        },
      },
      preHandler,
    },
    controller.approve,
  );

  fastify.post(
    "/:employeeCompetencyId/reject",
    {
      schema: {
        params: {
          type: "object",
          required: ["companyId", "employeeCompetencyId"],
          additionalProperties: false,
          properties: {
            companyId: { type: "string", format: "uuid" },
            employeeCompetencyId: { type: "string", format: "uuid" },
          },
        },
        body: {
          type: "object",
          additionalProperties: false,
          required: ["reason"],
          properties: {
            reason: { type: "string", minLength: 1, maxLength: 2000 },
          },
        },
      },
      preHandler,
    },
    controller.reject,
  );
}