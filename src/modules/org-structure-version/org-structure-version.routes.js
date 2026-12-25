import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./org-structure-version.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const versionIdParams = {
  type: "object",
  required: ["companyId", "versionId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    versionId: { type: "string", format: "uuid" },
  },
};

const createBody = {
  type: "object",
  required: ["title"],
  additionalProperties: false,
  properties: {
    title: { type: "string", minLength: 1, maxLength: 200 },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
    captureAsOfDate: { type: "string", format: "date" },
    validFrom: { type: "string", format: "date" },
    resolutionReference: { anyOf: [{ type: "string", maxLength: 200 }, { type: "null" }] },
  },
};

export default async function orgStructureVersionRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/org-structure/versions",
    { schema: { params: companyParams }, preHandler },
    controller.list,
  );

  fastify.post(
    "/org-structure/versions/from-live",
    {
      schema: { params: companyParams, body: createBody },
      preHandler,
    },
    controller.createFromLive,
  );

  fastify.get(
    "/org-structure/versions/compare",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          required: ["leftVersionId", "rightVersionId"],
          additionalProperties: false,
          properties: {
            leftVersionId: { type: "string", format: "uuid" },
            rightVersionId: { type: "string", format: "uuid" },
          },
        },
      },
      preHandler,
    },
    controller.compare,
  );

  fastify.post(
    "/org-structure/versions/from-base/:baseVersionId",
    {
      schema: {
        params: {
          type: "object",
          required: ["companyId", "baseVersionId"],
          additionalProperties: false,
          properties: {
            companyId: { type: "string", format: "uuid" },
            baseVersionId: { type: "string", format: "uuid" },
          },
        },
        body: {
          type: "object",
          required: ["title"],
          additionalProperties: false,
          properties: createBody.properties,
        },
      },
      preHandler,
    },
    controller.createFromBase,
  );

  fastify.get(
    "/org-structure/versions/:versionId",
    { schema: { params: versionIdParams }, preHandler },
    controller.get,
  );

  fastify.get(
    "/org-structure/versions/:versionId/content",
    { schema: { params: versionIdParams }, preHandler },
    controller.getContent,
  );

  fastify.get(
    "/org-structure/versions/:versionId/status-history",
    { schema: { params: versionIdParams }, preHandler },
    controller.statusHistory,
  );

  fastify.post(
    "/org-structure/versions/:versionId/approve",
    {
      schema: {
        params: versionIdParams,
        body: {
          type: "object",
          required: ["effectiveFrom"],
          additionalProperties: false,
          properties: {
            effectiveFrom: { type: "string", format: "date" },
            resolutionReference: {
              anyOf: [{ type: "string", maxLength: 200 }, { type: "null" }],
            },
            approvalNote: {
              anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }],
            },
          },
        },
      },
      preHandler,
    },
    controller.approve,
  );

  fastify.get(
    "/org-structure/versions/:versionId/publish-preflight",
    { schema: { params: versionIdParams }, preHandler },
    controller.publishPreflight,
  );

  fastify.post(
    "/org-structure/versions/:versionId/publish",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.publish,
  );

  fastify.get(
    "/org-structure/versions/:versionId/activate-preflight",
    { schema: { params: versionIdParams }, preHandler },
    controller.activatePreflight,
  );

  fastify.post(
    "/org-structure/versions/:versionId/activate",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.activateOperational,
  );

  fastify.post(
    "/org-structure/versions/:versionId/activate/reapply",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.reapplyOperational,
  );

  fastify.get(
    "/org-structure/operational-activation-history",
    { schema: { params: companyParams }, preHandler },
    controller.operationalActivationHistory,
  );

  fastify.get(
    "/org-structure/versions/:versionId/restore-preview",
    { schema: { params: versionIdParams }, preHandler },
    controller.restorePreview,
  );
}