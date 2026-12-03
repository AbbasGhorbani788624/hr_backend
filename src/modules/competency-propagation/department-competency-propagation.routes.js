import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as controller from "./department-competency-propagation.controller.js";

const companyDepartmentParams = {
  type: "object",
  required: ["companyId", "departmentId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    departmentId: { type: "string", format: "uuid" },
  },
};

const propagationParams = {
  type: "object",
  required: ["companyId", "departmentId", "propagationId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    departmentId: { type: "string", format: "uuid" },
    propagationId: { type: "string", format: "uuid" },
  },
};

const scopeModes = ["DIRECT_POSITIONS", "SUBTREE_POSITIONS", "SELECTED_POSITIONS"];
const propagationStatuses = ["ACTIVE", "CANCELLED"];

export default async function departmentCompetencyPropagationRoutes(fastify) {
  const readAuth = [
    fastify.authenticate,
    requireGoalDefinitionTenantGate,
    requireOrganizationPermission(PERMISSIONS.COMPETENCY_PROPAGATION_READ),
  ];
  const writeAuth = [
    fastify.authenticate,
    requireGoalDefinitionTenantGate,
    requireOrganizationPermission(PERMISSIONS.COMPETENCY_PROPAGATION_WRITE),
  ];

  fastify.get(
    "/departments/:departmentId/competency-propagations",
    {
      schema: {
        params: companyDepartmentParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            status: { type: "string", enum: propagationStatuses },
            sourceProfileId: { type: "string", format: "uuid" },
          },
        },
      },
      preHandler: readAuth,
    },
    controller.list,
  );

  fastify.post(
    "/departments/:departmentId/competency-propagations",
    {
      schema: {
        params: companyDepartmentParams,
        body: {
          type: "object",
          required: ["sourceProfileId", "scopeMode"],
          additionalProperties: false,
          properties: {
            sourceProfileId: { type: "string", format: "uuid" },
            scopeMode: { type: "string", enum: scopeModes },
            includeFuturePositions: { type: "boolean" },
            effectiveFrom: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
            effectiveTo: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
            positionIds: {
              type: "array",
              items: { type: "string", format: "uuid" },
            },
          },
        },
      },
      preHandler: writeAuth,
    },
    controller.create,
  );

  fastify.patch(
    "/departments/:departmentId/competency-propagations/:propagationId",
    {
      schema: {
        params: propagationParams,
        body: {
          type: "object",
          minProperties: 1,
          additionalProperties: false,
          properties: {
            includeFuturePositions: { type: "boolean" },
            effectiveFrom: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
            effectiveTo: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
            positionIds: {
              type: "array",
              items: { type: "string", format: "uuid" },
            },
          },
        },
      },
      preHandler: writeAuth,
    },
    controller.patch,
  );

  fastify.post(
    "/departments/:departmentId/competency-propagations/:propagationId/cancel",
    {
      schema: {
        params: propagationParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            reason: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
          },
        },
      },
      preHandler: writeAuth,
    },
    controller.cancel,
  );

  fastify.post(
    "/departments/:departmentId/competency-propagations/preview",
    {
      schema: {
        params: companyDepartmentParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
          },
        },
        body: {
          type: "object",
          required: ["scopeMode"],
          additionalProperties: false,
          properties: {
            scopeMode: { type: "string", enum: scopeModes },
            positionIds: {
              type: "array",
              items: { type: "string", format: "uuid" },
            },
          },
        },
      },
      preHandler: readAuth,
    },
    controller.preview,
  );

  fastify.get(
    "/departments/:departmentId/competency-propagations/positions",
    {
      schema: {
        params: companyDepartmentParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
          },
        },
      },
      preHandler: readAuth,
    },
    controller.positionsIndex,
  );
}