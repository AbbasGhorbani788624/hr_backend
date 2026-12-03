import resolveCompanyAdminContext from "./companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as competencyCategoryController from "./competency-category.controller.js";

const categoryProperties = {
  name: {
    type: "string",
    minLength: 1,
    maxLength: 100,
    pattern: ".*\\S.*",
  },
  description: {
    anyOf: [{ type: "string", maxLength: 1000 }, { type: "null" }],
  },
  parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
};

const createCategorySchema = {
  body: {
    type: "object",
    required: ["name"],
    additionalProperties: false,
    properties: categoryProperties,
  },
};

const updateCategorySchema = {
  params: {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: {
      id: { type: "string", format: "uuid" },
    },
  },
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: categoryProperties,
  },
};

const listCategoriesSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      search: {
        type: "string",
        minLength: 1,
        maxLength: 100,
      },
      view: { type: "string", enum: ["tree", "flat"] },
    },
  },
};

const categoryIdSchema = {
  params: {
    type: "object",
    required: ["id"],
    additionalProperties: false,
    properties: {
      id: { type: "string", format: "uuid" },
    },
  },
};

export default async function competencyCategoryRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, resolveCompanyAdminContext];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.COMPETENCY_CATEGORIES_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.COMPETENCY_CATEGORIES_WRITE),
  ];

  fastify.get(
    "/",
    { schema: listCategoriesSchema, preHandler: readAuth },
    competencyCategoryController.list,
  );
  fastify.post(
    "/",
    { schema: createCategorySchema, preHandler: writeAuth },
    competencyCategoryController.create,
  );
  fastify.patch(
    "/:id",
    { schema: updateCategorySchema, preHandler: writeAuth },
    competencyCategoryController.update,
  );
  fastify.delete(
    "/:id",
    { schema: categoryIdSchema, preHandler: writeAuth },
    competencyCategoryController.remove,
  );
}
