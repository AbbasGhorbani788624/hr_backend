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

const contentSources = ["MANAGER"];
const alignmentTypes = ["VERTICAL", "HORIZONTAL"];

const measurementTypes = ["NUMERIC", "PERCENTAGE", "SCORE", "QUALITATIVE"];
const measurementDirections = ["INCREASE", "DECREASE", "MAINTAIN"];
const dataSourceTypes = ["INTERNAL", "MANAGEMENT", "SURVEY", "MANUAL", "OTHER"];
const measurementFrequencies = [
  "MONTHLY",
  "QUARTERLY",
  "HALF_YEARLY",
  "YEARLY",
  "END_OF_PERIOD",
];
const qualitativeLevels = [
  "NOT_ACHIEVED",
  "PARTIALLY_ACHIEVED",
  "ACHIEVED",
  "EXCEEDED",
];
const initialStatuses = ["DRAFT", "ACTIVE"];

const definitionBodyProperties = {
  title: { type: "string", minLength: 1, maxLength: 300 },
  description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  kpi: { anyOf: [{ type: "string", maxLength: 300 }, { type: "null" }] },
  measurementMethod: {
    anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }],
  },
  measurementType: { type: "string", enum: measurementTypes },
  baselineValue: {
    anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
  },
  targetValue: {
    anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
  },
  measurementDirection: { type: "string", enum: measurementDirections },
  unit: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
  weight: {
    anyOf: [{ type: "string" }, { type: "number" }, { type: "null" }],
  },
  priority: { anyOf: [{ type: "integer" }, { type: "null" }] },
  sortOrder: { type: "integer", minimum: 0 },
  dataSource: { type: "string", enum: dataSourceTypes },
  dataSourceOther: { anyOf: [{ type: "string", maxLength: 500 }, { type: "null" }] },
  validFrom: { type: "string", format: "date" },
  validTo: { type: "string", format: "date" },
  measurementFrequency: { type: "string", enum: measurementFrequencies },
  initialStatus: { type: "string", enum: initialStatuses },
  status: { type: "string", enum: initialStatuses },
  qualitativeCriteria: {
    type: "array",
    items: {
      type: "object",
      required: ["title", "achievementLevel"],
      additionalProperties: false,
      properties: {
        title: { type: "string", minLength: 1, maxLength: 300 },
        description: { anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }] },
        achievementLevel: { type: "string", enum: qualitativeLevels },
        sortOrder: { type: "integer", minimum: 0 },
      },
    },
  },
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

const aiContextQuerySchema = {
  params: companyIdParams,
  querystring: {
    type: "object",
    required: ["scope", "ownerId"],
    additionalProperties: false,
    properties: {
      scope: { type: "string", enum: ["POSITION", "JOB"] },
      ownerId: { type: "string", format: "uuid" },
      goalCount: { type: "integer", minimum: 2, maximum: 8 },
    },
  },
};

const generateAiPreviewSchema = {
  params: companyIdParams,
  body: {
    type: "object",
    required: ["scope", "ownerId"],
    additionalProperties: false,
    properties: {
      scope: { type: "string", enum: ["POSITION", "JOB"] },
      ownerId: { type: "string", format: "uuid" },
      userPrompt: { type: "string", maxLength: 2000 },
      goalCount: { type: "integer", minimum: 2, maximum: 8 },
    },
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

export default async function goalDefinitionRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/goal-definitions/ai-context",
    { schema: aiContextQuerySchema, preHandler },
    goalDefinitionController.getAiContext,
  );

  fastify.post(
    "/goal-definitions/ai-preview",
    {
      schema: generateAiPreviewSchema,
      preHandler,
      config: {
        rateLimit: {
          max: 10,
          timeWindow: "1 minute",
        },
      },
    },
    goalDefinitionController.generateAiPreview,
  );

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
}