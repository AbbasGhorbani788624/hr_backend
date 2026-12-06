import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as competencyController from "./competency.controller.js";

const competencyTypes = [
  "GENERAL",
  "SPECIALIZED",
  "MANAGERIAL",
  "BEHAVIORAL",
];

const measurementMethods = ["EXAM", "OBSERVATION", "INTERVIEW", "ASSESSMENT"];
const statuses = ["ACTIVE", "INACTIVE"];

const competencyProperties = {
  categoryId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
  code: {
    anyOf: [{ type: "string", minLength: 1 }, { type: "null" }],
  },
  name: { type: "string", minLength: 1 },
  description: { anyOf: [{ type: "string" }, { type: "null" }] },
  competencyType: {
    anyOf: [{ type: "string", enum: competencyTypes }, { type: "null" }],
  },
  measurementMethod: {
    anyOf: [{ type: "string", enum: measurementMethods }, { type: "null" }],
  },
  status: { type: "string", enum: statuses },
};

const paramsSchema = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const createCompetencySchema = {
  params: paramsSchema,
  body: {
    type: "object",
    required: ["name"],
    additionalProperties: false,
    properties: competencyProperties,
  },
};

const updateCompetencySchema = {
  params: {
    type: "object",
    required: ["companyId", "id"],
    additionalProperties: false,
    properties: {
      companyId: { type: "string", format: "uuid" },
      id: { type: "string", format: "uuid" },
    },
  },
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: competencyProperties,
  },
};

const listCompetenciesSchema = {
  params: paramsSchema,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      status: { type: "string", enum: statuses },
      search: { type: "string", minLength: 1 },
      page: { type: "integer", minimum: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
  },
};

const competencyIdParamsSchema = {
  type: "object",
  required: ["companyId", "id"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    id: { type: "string", format: "uuid" },
  },
};

const deleteCompetencySchema = {
  params: competencyIdParamsSchema,
};

const competencyDeleteImpactSchema = {
  params: competencyIdParamsSchema,
};

export default async function competencyRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, requireGoalDefinitionTenantGate];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.COMPETENCIES_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.COMPETENCIES_WRITE),
  ];

  fastify.get(
    "/",
    { schema: listCompetenciesSchema, preHandler: readAuth },
    competencyController.list,
  );
  fastify.post(
    "/",
    { schema: createCompetencySchema, preHandler: writeAuth },
    competencyController.create,
  );
  fastify.patch(
    "/:id",
    { schema: updateCompetencySchema, preHandler: writeAuth },
    competencyController.update,
  );
  fastify.get(
    "/:id/delete-impact",
    { schema: competencyDeleteImpactSchema, preHandler: readAuth },
    competencyController.deleteImpact,
  );
  fastify.delete(
    "/:id",
    { schema: deleteCompetencySchema, preHandler: writeAuth },
    competencyController.remove,
  );
}