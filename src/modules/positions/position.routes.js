import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as positionController from "./position.controller.js";

const positionTypes = [
  "MANAGERIAL",
  "SUPERVISORY",
  "EXPERT",
  "OPERATIONAL",
  "ADMINISTRATIVE",
  "SUPPORT",
  "TRAINEE",
];

const managementLevels = ["TOP", "MIDDLE", "FIRST_LINE"];
const statuses = ["ACTIVE", "INACTIVE"];

const nonEmptyString = {
  type: "string",
  minLength: 1,
  maxLength: 150,
  pattern: "\\S",
};

const positionProperties = {
  departmentId: {
    anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
  },

  positionCode: {
    type: "string",
    minLength: 1,
    maxLength: 50,
    pattern: "\\S",
  },

  title: nonEmptyString,

  purpose: {
    anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }],
  },

  description: {
    anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }],
  },


  positionType: {
    anyOf: [{ type: "string", enum: positionTypes }, { type: "null" }],
  },

  managementLevel: {
    anyOf: [{ type: "string", enum: managementLevels }, { type: "null" }],
  },

  capacity: {
    type: "integer",
    minimum: 1,
  },

  isManagerial: {
    type: "boolean",
  },

  status: {
    type: "string",
    enum: statuses,
  },

  parentPositionId: {
    anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
  },

  hierarchyEffectiveFrom: {
    type: "string",
    format: "date",
  },

  structuralEffectiveFrom: {
    type: "string",
    format: "date",
  },
};

const createPositionSchema = {
  body: {
    type: "object",
    required: ["title"],
    additionalProperties: false,
    properties: positionProperties,
  },
};

const updatePositionSchema = {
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

  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: positionProperties,
  },
};

const listPositionsSchema = {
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

      departmentId: {
        type: "string",
        format: "uuid",
      },

      positionType: {
        type: "string",
        enum: positionTypes,
      },
    },
  },
};

const positionIdSchema = {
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

const facetEffectiveFrom = {
  facetEffectiveFrom: { type: "string", format: "date" },
};

const responsibilityBody = {
  type: "object",
  required: ["title"],
  additionalProperties: false,
  properties: {
    title: nonEmptyString,
    description: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
    importance: { type: "string", enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] },
    expectedResult: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
    measurementMethod: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
    weight: { anyOf: [{ type: "number" }, { type: "null" }] },
    status: { type: "string", enum: statuses },
    ...facetEffectiveFrom,
  },
};

const authorityBody = {
  type: "object",
  required: ["title", "authorityType"],
  additionalProperties: false,
  properties: {
    title: nonEmptyString,
    description: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
    authorityType: {
      type: "string",
      enum: ["FINANCIAL", "MANAGERIAL", "TECHNICAL", "ADMINISTRATIVE"],
    },
    limitValue: { anyOf: [{ type: "number" }, { type: "null" }] },
    status: { type: "string", enum: statuses },
    ...facetEffectiveFrom,
  },
};

const conditionBody = {
  type: "object",
  required: ["title", "conditionType"],
  additionalProperties: false,
  properties: {
    title: nonEmptyString,
    conditionType: {
      type: "string",
      enum: ["EDUCATION", "EXPERIENCE", "SKILL", "CERTIFICATE"],
    },
    description: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
    minimumValue: { anyOf: [{ type: "string", maxLength: 500 }, { type: "null" }] },
    isMandatory: { type: "boolean" },
    priority: { anyOf: [{ type: "integer" }, { type: "null" }] },
    ...facetEffectiveFrom,
  },
};

const positionCompetenciesSchema = {
  params: positionIdSchema.params,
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
              anyOf: [{ type: "number" }, { type: "null" }],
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

export default async function positionRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, resolveCompanyAdminContext];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.POSITIONS_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.POSITIONS_WRITE),
  ];

  const facetIdParams = (facetKey) => ({
    type: "object",
    required: ["id", facetKey],
    additionalProperties: false,
    properties: {
      id: { type: "string", format: "uuid" },
      [facetKey]: { type: "string", format: "uuid" },
    },
  });

  fastify.get(
    "/:id/responsibilities",
    { schema: { params: positionIdSchema.params }, preHandler: readAuth },
    positionController.listResponsibilities,
  );
  fastify.post(
    "/:id/responsibilities",
    {
      schema: { params: positionIdSchema.params, body: responsibilityBody },
      preHandler: writeAuth,
    },
    positionController.createResponsibility,
  );
  fastify.patch(
    "/:id/responsibilities/:responsibilityId",
    {
      schema: {
        params: facetIdParams("responsibilityId"),
        body: { ...responsibilityBody, required: [] },
      },
      preHandler: writeAuth,
    },
    positionController.patchResponsibility,
  );

  fastify.get(
    "/:id/authorities",
    { schema: { params: positionIdSchema.params }, preHandler: readAuth },
    positionController.listAuthorities,
  );
  fastify.post(
    "/:id/authorities",
    {
      schema: { params: positionIdSchema.params, body: authorityBody },
      preHandler: writeAuth,
    },
    positionController.createAuthority,
  );
  fastify.patch(
    "/:id/authorities/:authorityId",
    {
      schema: {
        params: facetIdParams("authorityId"),
        body: { ...authorityBody, required: [] },
      },
      preHandler: writeAuth,
    },
    positionController.patchAuthority,
  );

  fastify.get(
    "/:id/conditions",
    { schema: { params: positionIdSchema.params }, preHandler: readAuth },
    positionController.listConditions,
  );
  fastify.post(
    "/:id/conditions",
    {
      schema: { params: positionIdSchema.params, body: conditionBody },
      preHandler: writeAuth,
    },
    positionController.createCondition,
  );
  fastify.patch(
    "/:id/conditions/:conditionId",
    {
      schema: {
        params: facetIdParams("conditionId"),
        body: { ...conditionBody, required: [] },
      },
      preHandler: writeAuth,
    },
    positionController.patchCondition,
  );
  fastify.delete(
    "/:id/conditions/:conditionId",
    {
      schema: {
        params: facetIdParams("conditionId"),
        body: {
          type: "object",
          additionalProperties: false,
          properties: { ...facetEffectiveFrom },
        },
      },
      preHandler: writeAuth,
    },
    positionController.removeCondition,
  );

  fastify.get(
    "/:id/competencies",
    {
      schema: positionIdSchema,
      preHandler: readAuth,
    },
    positionController.listCompetencies,
  );

  fastify.put(
    "/:id/competencies",
    {
      schema: positionCompetenciesSchema,
      preHandler: writeAuth,
    },
    positionController.updateCompetencies,
  );

  fastify.get(
    "/relations",
    {
      schema: {
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            childPositionId: { type: "string", format: "uuid" },
            asOfDate: { type: "string", format: "date" },
            includeHistory: { type: "boolean" },
          },
        },
      },
      preHandler: readAuth,
    },
    positionController.listRelations,
  );

  fastify.patch(
    "/relations/:relationId",
    {
      schema: {
        params: {
          type: "object",
          required: ["relationId"],
          additionalProperties: false,
          properties: {
            relationId: { type: "string", format: "uuid" },
          },
        },
        body: {
          type: "object",
          minProperties: 1,
          additionalProperties: false,
          properties: {
            startDate: { type: "string", format: "date" },
            endDate: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
            status: { type: "string", enum: statuses },
          },
        },
      },
      preHandler: writeAuth,
    },
    positionController.patchRelation,
  );

  fastify.get(
    "/:id/hierarchy-relations",
    {
      schema: positionIdSchema,
      preHandler: readAuth,
    },
    positionController.relationHistoryForPosition,
  );

  fastify.get(
    "/",
    {
      schema: listPositionsSchema,
      preHandler: readAuth,
    },
    positionController.list,
  );

  fastify.post(
    "/",
    {
      schema: createPositionSchema,
      preHandler: writeAuth,
    },
    positionController.create,
  );

  fastify.patch(
    "/:id",
    {
      schema: updatePositionSchema,
      preHandler: writeAuth,
    },
    positionController.update,
  );

  fastify.delete(
    "/:id",
    {
      schema: positionIdSchema,
      preHandler: writeAuth,
    },
    positionController.remove,
  );
}
