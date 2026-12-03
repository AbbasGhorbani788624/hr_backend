import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as controller from "./competency-effective.controller.js";

const companyPositionParams = {
  type: "object",
  required: ["companyId", "positionId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    positionId: { type: "string", format: "uuid" },
  },
};

const companyEmployeeParams = {
  type: "object",
  required: ["companyId", "employeeId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
  },
};

const asOfQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    asOfDate: { type: "string", format: "date" },
  },
};

export default async function competencyEffectiveRoutes(fastify) {
  const preHandler = [
    fastify.authenticate,
    requireGoalDefinitionTenantGate,
    requireOrganizationPermission(PERMISSIONS.COMPETENCY_EFFECTIVE_READ),
  ];

  fastify.get(
    "/positions/:positionId/effective-competencies",
    {
      schema: { params: companyPositionParams, querystring: asOfQuery },
      preHandler,
    },
    controller.positionEffective,
  );

  fastify.get(
    "/employees/:employeeId/effective-competencies",
    {
      schema: { params: companyEmployeeParams, querystring: asOfQuery },
      preHandler,
    },
    controller.employeeEffective,
  );
}