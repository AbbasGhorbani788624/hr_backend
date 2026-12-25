import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as jobController from "./job.controller.js";
import * as jobCareerPathController from "./job-career-path.controller.js";

const statuses = ["ACTIVE", "INACTIVE"];

const nullableUuid = {
  anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
};

const nullableText = (maxLength) => ({
  anyOf: [{ type: "string", maxLength }, { type: "null" }],
});

const jobProperties = {
  jobFamilyId: nullableUuid,

  jobLevelId: nullableUuid,

  parentJobId: nullableUuid,

  title: {
    type: "string",
    minLength: 1,
    maxLength: 150,
  },

  code: {
    anyOf: [
      {
        type: "string",
        minLength: 1,
        maxLength: 50,
      },
      { type: "null" },
    ],
  },

  purpose: nullableText(5000),
  supplementaryDescription: nullableText(10000),
  qualificationConditions: nullableText(10000),

  status: {
    type: "string",
    enum: statuses,
  },

  structuralEffectiveFrom: {
    type: "string",
    format: "date",
  },
};

const createJobSchema = {
  body: {
    type: "object",
    required: ["title"],
    additionalProperties: false,
    properties: jobProperties,
  },
};

const jobIdSchema = {
  params: {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: {
      id: {
        type: "string",
        format: "uuid",
      },
    },
  },
};

const updateJobSchema = {
  params: jobIdSchema.params,

  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: jobProperties,
  },
};

const listJobsSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      status: {
        type: "string",
        enum: statuses,
      },

      search: {
        type: "string",
        minLength: 1,
        maxLength: 100,
      },

      page: {
        type: "integer",
        minimum: 1,
      },

      limit: {
        type: "integer",
        minimum: 1,
        maximum: 100,
      },

      jobFamilyId: {
        type: "string",
        format: "uuid",
      },

      parentJobId: {
        type: "string",
        format: "uuid",
      },
    },
  },
};

const jobCompetenciesParamsSchema = {
  type: "object",
  required: ["jobId"],
  additionalProperties: false,
  properties: {
    jobId: {
      type: "string",
      format: "uuid",
    },
  },
};

const jobCompetenciesSchema = {
  params: jobCompetenciesParamsSchema,
  body: {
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
            competencyId: {
              type: "string",
              format: "uuid",
            },
            requiredLevelId: {
              type: "string",
              format: "uuid",
            },
            importance: {
              type: "string",
              enum: ["ESSENTIAL", "IMPORTANT", "PREFERRED"],
            },
            weight: {
              anyOf: [
                {
                  type: "number",
                  minimum: 0,
                  maximum: 99999999.99,
                  multipleOf: 0.01,
                },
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
  },
};

export default async function jobRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, resolveCompanyAdminContext];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.JOBS_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.JOBS_WRITE),
  ];

  fastify.get(
    "/:jobId/career-paths",
    {
      schema: {
        params: jobCompetenciesParamsSchema,
      },
      preHandler: readAuth,
    },
    jobCareerPathController.listForJob,
  );

  fastify.get(
    "/:id",
    {
      schema: jobIdSchema,
      preHandler: readAuth,
    },
    jobController.get,
  );

  fastify.get(
    "/:jobId/competencies",
    {
      schema: {
        params: jobCompetenciesParamsSchema,
      },
      preHandler: readAuth,
    },
    jobController.listCompetencies,
  );

  fastify.put(
    "/:jobId/competencies",
    {
      schema: jobCompetenciesSchema,
      preHandler: writeAuth,
    },
    jobController.updateCompetencies,
  );

  fastify.get(
    "/",
    {
      schema: listJobsSchema,
      preHandler: readAuth,
    },
    jobController.list,
  );

  fastify.post(
    "/",
    {
      schema: createJobSchema,
      preHandler: writeAuth,
    },
    jobController.create,
  );

  fastify.patch(
    "/:id",
    {
      schema: updateJobSchema,
      preHandler: writeAuth,
    },
    jobController.update,
  );

  fastify.delete(
    "/:id",
    {
      schema: jobIdSchema,
      preHandler: writeAuth,
    },
    jobController.remove,
  );
}
