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
      preHandler: readAuth,
    },
    positionController.listRelations,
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
