import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as goalDefinitionController from "./goal-definition.controller.js";

const companyIdParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const profileIdParams = {
  type: "object",
  required: ["companyId", "profileId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    profileId: { type: "string", format: "uuid" },
  },
};

const definitionIdParams = {
  type: "object",
  required: ["companyId", "id"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    id: { type: "string", format: "uuid" },
  },
};

const alignmentIdParams = {
  type: "object",
  required: ["companyId", "id"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    id: { type: "string", format: "uuid" },
  },
};

const contentSources = ["ADMIN", "AI", "EMPLOYEE_INPUT"];
const alignmentTypes = ["VERTICAL", "HORIZONTAL"];

const definitionBodyProperties = {
  title: { type: "string", minLength: 1, maxLength: 300 },
  description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  measurementMethod: {
    anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }],
  },
  targetValue: {
    anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
  },
  unit: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
  weight: {
    anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
  },
  priority: { anyOf: [{ type: "integer" }, { type: "null" }] },
  sortOrder: { type: "integer", minimum: 0 },
  source: { type: "string", enum: contentSources },
};

const createDefinitionSchema = {
  params: profileIdParams,
  body: {
    type: "object",
    required: ["title", "source"],
    additionalProperties: false,
    properties: definitionBodyProperties,
  },
};

const patchDefinitionSchema = {
  params: definitionIdParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: definitionBodyProperties,
  },
};

const createAlignmentSchema = {
  params: companyIdParams,
  body: {
    type: "object",
    required: ["fromDefinitionId", "toDefinitionId", "alignmentType"],
    additionalProperties: false,
    properties: {
      fromDefinitionId: { type: "string", format: "uuid" },
      toDefinitionId: { type: "string", format: "uuid" },
      alignmentType: { type: "string", enum: alignmentTypes },
    },
  },
};

const linkOperationalGoalSchema = {
  params: definitionIdParams,
  body: {
    type: "object",
    additionalProperties: false,
    properties: {
      goalDefinitionId: {
        anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
      },
    },
  },
};

export default async function goalDefinitionRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/entity-profiles/:profileId/goal-definitions",
    { schema: { params: profileIdParams }, preHandler },
    goalDefinitionController.listByProfile,
  );

  fastify.post(
    "/entity-profiles/:profileId/goal-definitions",
    { schema: createDefinitionSchema, preHandler },
    goalDefinitionController.create,
  );

  fastify.get(
    "/goal-definitions/:id",
    { schema: { params: definitionIdParams }, preHandler },
    goalDefinitionController.get,
  );

  fastify.patch(
    "/goal-definitions/:id",
    { schema: patchDefinitionSchema, preHandler },
    goalDefinitionController.patch,
  );

  fastify.delete(
    "/goal-definitions/:id",
    { schema: { params: definitionIdParams }, preHandler },
    goalDefinitionController.remove,
  );

  fastify.post(
    "/goal-definitions/:id/approve",
    { schema: { params: definitionIdParams }, preHandler },
    goalDefinitionController.approve,
  );

  fastify.get(
    "/goal-definitions/:id/alignments",
    { schema: { params: definitionIdParams }, preHandler },
    goalDefinitionController.listAlignments,
  );

  fastify.post(
    "/goal-alignments",
    { schema: createAlignmentSchema, preHandler },
    goalDefinitionController.createAlignment,
  );

  fastify.delete(
    "/goal-alignments/:id",
    { schema: { params: alignmentIdParams }, preHandler },
    goalDefinitionController.removeAlignment,
  );

  fastify.patch(
    "/performance-goals/:id",
    { schema: linkOperationalGoalSchema, preHandler },
    goalDefinitionController.linkOperationalGoal,
  );
}