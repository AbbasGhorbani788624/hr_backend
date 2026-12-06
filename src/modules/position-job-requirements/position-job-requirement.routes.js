import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./position-job-requirement.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: { companyId: { type: "string", format: "uuid" } },
};

const linkParams = {
  type: "object",
  required: ["companyId", "linkId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    linkId: { type: "string", format: "uuid" },
  },
};

const createBody = {
  type: "object",
  additionalProperties: false,
  required: ["positionId", "jobId"],
  properties: {
    positionId: { type: "string", format: "uuid" },
    jobId: { type: "string", format: "uuid" },
    isPrimary: { type: "boolean" },
    validFrom: { type: "string", format: "date" },
    validTo: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
    requiredExperience: { anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }] },
    allocationPercentage: {
      anyOf: [{ type: "number", minimum: 0, maximum: 100 }, { type: "null" }],
    },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  },
};

const patchBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    isPrimary: { type: "boolean" },
    requiredExperience: { anyOf: [{ type: "integer", minimum: 0 }, { type: "null" }] },
    allocationPercentage: {
      anyOf: [{ type: "number", minimum: 0, maximum: 100 }, { type: "null" }],
    },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
    validFrom: { type: "string", format: "date" },
    validTo: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
  },
};

const endBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    validTo: { type: "string", format: "date" },
  },
};

export default async function positionJobRequirementRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/position-job-requirements",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            positionId: { type: "string", format: "uuid" },
            jobId: { type: "string", format: "uuid" },
            asOfDate: { type: "string", format: "date" },
            includeHistory: { type: "boolean" },
          },
        },
      },
      preHandler,
    },
    controller.list,
  );

  fastify.post(
    "/position-job-requirements",
    { schema: { params: companyParams, body: createBody }, preHandler },
    controller.create,
  );

  fastify.patch(
    "/position-job-requirements/:linkId",
    { schema: { params: linkParams, body: patchBody }, preHandler },
    controller.patch,
  );

  fastify.post(
    "/position-job-requirements/:linkId/end",
    { schema: { params: linkParams, body: endBody }, preHandler },
    controller.end,
  );

  fastify.post(
    "/position-job-requirements/:linkId/deactivate",
    {
      schema: { params: linkParams, body: endBody },
      preHandler,
    },
    controller.deactivate,
  );

  fastify.post(
    "/position-job-requirements/:linkId/reactivate",
    {
      schema: { params: linkParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.reactivate,
  );

  fastify.delete(
    "/position-job-requirements/:linkId",
    { schema: { params: linkParams }, preHandler },
    controller.remove,
  );
}