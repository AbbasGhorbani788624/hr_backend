import resolveCompanyAdminContext from "./companyContext.js";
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
  const preHandler = [fastify.authenticate, resolveCompanyAdminContext];

  fastify.get(
    "/",
    { schema: listCategoriesSchema, preHandler },
    competencyCategoryController.list,
  );
  fastify.post(
    "/",
    { schema: createCategorySchema, preHandler },
    competencyCategoryController.create,
  );
  fastify.patch(
    "/:id",
    { schema: updateCategorySchema, preHandler },
    competencyCategoryController.update,
  );
  fastify.delete(
    "/:id",
    { schema: categoryIdSchema, preHandler },
    competencyCategoryController.remove,
  );
}
