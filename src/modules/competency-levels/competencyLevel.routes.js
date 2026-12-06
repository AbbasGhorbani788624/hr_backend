import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import resolveCompetencyTenant from "./resolveCompetencyTenant.js";
import * as competencyLevelController from "./competencyLevel.controller.js";

const levelProperties = {
  level: {
    type: "integer",
    minimum: 1,
  },

  title: {
    type: "string",
    minLength: 1,
    maxLength: 255,
  },

  description: {
    anyOf: [{ type: "string" }, { type: "null" }],
  },

  behavioralIndicators: {},
};

const competencyParams = {
  type: "object",
  required: ["id"],
  additionalProperties: false,
  properties: {
    id: {
      type: "string",
      format: "uuid",
    },
  },
};

const levelIdParams = {
  type: "object",
  required: ["id", "levelId"],
  additionalProperties: false,
  properties: {
    id: {
      type: "string",
      format: "uuid",
    },
    levelId: {
      type: "string",
      format: "uuid",
    },
  },
};

const createLevelSchema = {
  params: competencyParams,
  body: {
    type: "object",
    required: ["level", "title"],
    additionalProperties: false,
    properties: levelProperties,
  },
};

const updateLevelSchema = {
  params: levelIdParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: levelProperties,
  },
};

const deleteLevelSchema = {
  params: levelIdParams,
};

export default async function competencyLevelRoutes(fastify) {
  if (!fastify.hasRequestDecorator("competencyCompanyId")) {
    fastify.decorateRequest("competencyCompanyId", null);
  }

  const tenantHandler = [fastify.authenticate, resolveCompetencyTenant];

  fastify.get(
    "/",
    {
      schema: {
        params: competencyParams,
      },
      preHandler: [
        ...tenantHandler,
        requireOrganizationPermission(PERMISSIONS.COMPETENCIES_READ),
      ],
    },
    competencyLevelController.list,
  );

  fastify.post(
    "/",
    {
      schema: createLevelSchema,
      preHandler: [
        ...tenantHandler,
        requireOrganizationPermission(PERMISSIONS.COMPETENCIES_WRITE),
      ],
    },
    competencyLevelController.create,
  );

  fastify.patch(
    "/:levelId",
    {
      schema: updateLevelSchema,
      preHandler: [
        ...tenantHandler,
        requireOrganizationPermission(PERMISSIONS.COMPETENCIES_WRITE),
      ],
    },
    competencyLevelController.update,
  );

  fastify.delete(
    "/:levelId",
    {
      schema: deleteLevelSchema,
      preHandler: [
        ...tenantHandler,
        requireOrganizationPermission(PERMISSIONS.COMPETENCIES_WRITE),
      ],
    },
    competencyLevelController.remove,
  );
}
