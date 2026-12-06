import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as entityProfileController from "./entity-profile.controller.js";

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

const scopes = ["COMPANY", "DEPARTMENT", "POSITION", "JOB", "EMPLOYEE"];
const contentSources = ["MANAGER", "AI"];

const createProfileSchema = {
  params: companyIdParams,
  body: {
    type: "object",
    required: ["scope"],
    additionalProperties: false,
    properties: {
      scope: { type: "string", enum: scopes },
      departmentId: { type: "string", format: "uuid" },
      positionId: { type: "string", format: "uuid" },
      jobId: { type: "string", format: "uuid" },
      employeeId: { type: "string", format: "uuid" },
      version: { type: "integer", minimum: 1 },
      effectiveFrom: { type: "string", format: "date" },
      effectiveTo: { type: "string", format: "date" },
    },
  },
};

const listProfilesSchema = {
  params: companyIdParams,
  querystring: {
    type: "object",
    required: ["scope"],
    additionalProperties: false,
    properties: {
      scope: { type: "string", enum: scopes },
      departmentId: { type: "string", format: "uuid" },
      positionId: { type: "string", format: "uuid" },
      jobId: { type: "string", format: "uuid" },
      employeeId: { type: "string", format: "uuid" },
      contentSource: { type: "string", enum: contentSources },
    },
  },
};

const competencyLineBody = {
  type: "object",
  required: ["competencies"],
  additionalProperties: false,
  properties: {
    competencies: {
      type: "array",
      items: {
        type: "object",
        required: ["competencyId"],
        additionalProperties: false,
        properties: {
          competencyId: { type: "string", format: "uuid" },
          requiredLevelId: { type: "string", format: "uuid" },
          expectedLevelId: { type: "string", format: "uuid" },
          importance: {
            type: "string",
            enum: ["ESSENTIAL", "IMPORTANT", "PREFERRED"],
          },
          weight: { anyOf: [{ type: "number" }, { type: "string" }, { type: "null" }] },
          description: { anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }] },
          assessmentMethod: {
            anyOf: [
              {
                type: "string",
                enum: ["EXAM", "OBSERVATION", "INTERVIEW", "ASSESSMENT"],
              },
              { type: "null" },
            ],
          },
        },
      },
    },
  },
};

const applyBodySchema = {
  params: profileIdParams,
  body: {
    type: "object",
    additionalProperties: false,
    properties: {
      aiRunId: { type: "string", format: "uuid" },
    },
  },
};

const compareQuerySchema = {
  params: companyIdParams,
  querystring: {
    type: "object",
    required: ["left", "right"],
    additionalProperties: false,
    properties: {
      left: { type: "string", format: "uuid" },
      right: { type: "string", format: "uuid" },
    },
  },
};

export default async function entityProfileRoutes(fastify) {
  const preHandler = [
    fastify.authenticate,
    requireGoalDefinitionTenantGate,
  ];

  fastify.post(
    "/entity-profiles",
    { schema: createProfileSchema, preHandler },
    entityProfileController.createProfile,
  );

  fastify.get(
    "/entity-profiles",
    { schema: listProfilesSchema, preHandler },
    entityProfileController.listProfiles,
  );

  fastify.get(
    "/entity-profiles/compare",
    { schema: compareQuerySchema, preHandler },
    entityProfileController.compareProfiles,
  );

  fastify.get(
    "/entity-profiles/:profileId/competency-lines",
    { schema: { params: profileIdParams }, preHandler },
    entityProfileController.listCompetencyLines,
  );

  fastify.put(
    "/entity-profiles/:profileId/competency-lines",
    { schema: { params: profileIdParams, body: competencyLineBody }, preHandler },
    entityProfileController.replaceCompetencyLines,
  );

  fastify.post(
    "/entity-profiles/:profileId/competency-section/submit",
    { schema: { params: profileIdParams }, preHandler },
    entityProfileController.submitCompetency,
  );

  fastify.post(
    "/entity-profiles/:profileId/competency-section/reject",
    { schema: { params: profileIdParams }, preHandler },
    entityProfileController.rejectCompetency,
  );

  fastify.post(
    "/entity-profiles/:profileId/apply",
    { schema: applyBodySchema, preHandler },
    entityProfileController.applyProfile,
  );
}