import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as controller from "./employee-person-collections.controller.js";

const employeeParams = {
  type: "object",
  required: ["companyId", "employeeId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
  },
};

const nullableString = (maxLength) => ({
  type: ["string", "null"],
  maxLength,
});

const nullableDate = {
  anyOf: [{ type: "string", format: "date" }, { type: "null" }],
};

const education = {
  type: "object",
  additionalProperties: false,
  required: ["degree"],
  properties: {
    degree: {
      type: "string",
      enum: [
        "BELOW_DIPLOMA",
        "DIPLOMA",
        "ASSOCIATE",
        "BACHELOR",
        "MASTER",
        "PROFESSIONAL_DOCTORATE",
        "DOCTORATE",
        "POST_DOCTORATE",
      ],
    },
    fieldOfStudy: nullableString(150),
    institution: nullableString(255),
    country: nullableString(100),
    startDate: nullableDate,
    endDate: nullableDate,
    grade: nullableString(50),
    description: nullableString(10000),
  },
};

const experience = {
  type: "object",
  additionalProperties: false,
  required: ["experienceType", "jobTitle"],
  properties: {
    experienceType: {
      type: "string",
      enum: ["EMPLOYMENT", "FREELANCE"],
    },
    companyName: nullableString(255),
    jobTitle: {
      type: "string",
      minLength: 1,
      maxLength: 255,
      pattern: ".*\\S.*",
    },
    startDate: nullableDate,
    endDate: nullableDate,
    responsibilities: nullableString(10000),
    achievements: nullableString(10000),
    isCurrent: { type: "boolean" },
  },
};

const training = {
  type: "object",
  additionalProperties: false,
  required: ["title"],
  properties: {
    title: {
      type: "string",
      minLength: 1,
      maxLength: 255,
      pattern: ".*\\S.*",
    },
    level: nullableString(255),
    duration: {
      anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }],
    },
    certificateType: {
      type: "string",
      enum: ["NONE", "INTERNAL", "INTERNATIONAL"],
    },
    date: nullableDate,
  },
};

const patchBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    educations: { type: "array", items: education },
    experiences: { type: "array", items: experience },
    trainings: { type: "array", items: training },
  },
};

export default async function employeePersonCollectionsRoutes(fastify) {
  const readPreHandler = [
    fastify.authenticate,
    requireGoalDefinitionTenantGate,
    requireOrganizationPermission(PERMISSIONS.EMPLOYEES_READ),
  ];

  const writePreHandler = [
    fastify.authenticate,
    requireGoalDefinitionTenantGate,
    requireOrganizationPermission(PERMISSIONS.EMPLOYEES_WRITE),
  ];

  fastify.get(
    "/employees/:employeeId/person-collections",
    { schema: { params: employeeParams }, preHandler: readPreHandler },
    controller.getPersonCollections,
  );

  fastify.patch(
    "/employees/:employeeId/person-collections",
    {
      schema: { params: employeeParams, body: patchBody },
      preHandler: writePreHandler,
    },
    controller.patchPersonCollections,
  );

  fastify.get(
    "/employees/:employeeId/person-collections/resume/download",
    { schema: { params: employeeParams }, preHandler: readPreHandler },
    controller.downloadPersonResume,
  );

  fastify.post(
    "/employees/:employeeId/person-collections/resume",
    { schema: { params: employeeParams }, preHandler: writePreHandler },
    controller.uploadPersonResume,
  );

  fastify.delete(
    "/employees/:employeeId/person-collections/resume",
    { schema: { params: employeeParams }, preHandler: writePreHandler },
    controller.deletePersonResume,
  );
}