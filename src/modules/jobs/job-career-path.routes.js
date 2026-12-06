import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as controller from "./job-career-path.controller.js";

const pathTypes = ["VERTICAL", "HORIZONTAL", "TRANSITION"];
const statuses = ["ACTIVE", "INACTIVE"];

const nullableText = (maxLength) => ({
  anyOf: [{ type: "string", maxLength }, { type: "null" }],
});

const pathIdParams = {
  type: "object",
  required: ["id"],
  additionalProperties: false,
  properties: {
    id: { type: "string", format: "uuid" },
  },
};

const pathCompetenciesParams = {
  type: "object",
  required: ["pathId"],
  additionalProperties: false,
  properties: {
    pathId: { type: "string", format: "uuid" },
  },
};

const listQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    status: { type: "string", enum: statuses },
    pathType: { type: "string", enum: pathTypes },
    jobId: { type: "string", format: "uuid" },
    fromJobId: { type: "string", format: "uuid" },
    toJobId: { type: "string", format: "uuid" },
  },
};

const createBody = {
  type: "object",
  required: ["fromJobId", "toJobId", "pathType"],
  additionalProperties: false,
  properties: {
    fromJobId: { type: "string", format: "uuid" },
    toJobId: { type: "string", format: "uuid" },
    pathType: { type: "string", enum: pathTypes },
    description: nullableText(2000),
    transitionConditions: nullableText(2000),
  },
};

const patchBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    description: nullableText(2000),
    transitionConditions: nullableText(2000),
    status: { type: "string", enum: statuses },
  },
};

const competenciesBody = {
  type: "object",
  additionalProperties: false,
  required: ["competencies"],
  properties: {
    competencies: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["competencyId", "requiredLevelId"],
        properties: {
          competencyId: { type: "string", format: "uuid" },
          requiredLevelId: { type: "string", format: "uuid" },
          importance: {
            type: "string",
            enum: ["ESSENTIAL", "IMPORTANT", "PREFERRED"],
          },
          weight: {
            anyOf: [
              { type: "number", minimum: 0, maximum: 99999999.99, multipleOf: 0.01 },
              { type: "null" },
            ],
          },
          description: {
            anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
          },
        },
      },
    },
  },
};

export default async function jobCareerPathRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, resolveCompanyAdminContext];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.JOBS_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.JOBS_WRITE),
  ];

  fastify.get("/", { schema: { querystring: listQuery }, preHandler: readAuth }, controller.list);

  fastify.get(
    "/:id",
    { schema: { params: pathIdParams }, preHandler: readAuth },
    controller.get,
  );

  fastify.post(
    "/",
    { schema: { body: createBody }, preHandler: writeAuth },
    controller.create,
  );

  fastify.patch(
    "/:id",
    {
      schema: { params: pathIdParams, body: patchBody },
      preHandler: writeAuth,
    },
    controller.patch,
  );

  fastify.get(
    "/:pathId/competencies",
    { schema: { params: pathCompetenciesParams }, preHandler: readAuth },
    controller.listCompetencies,
  );

  fastify.put(
    "/:pathId/competencies",
    {
      schema: { params: pathCompetenciesParams, body: competenciesBody },
      preHandler: writeAuth,
    },
    controller.updateCompetencies,
  );
}