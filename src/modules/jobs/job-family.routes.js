import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as controller from "./job-family.controller.js";

const createBody = {
  type: "object",
  required: ["name"],
  additionalProperties: false,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 150 },
    code: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
    description: { anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }] },
    parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
    structuralEffectiveFrom: { type: "string", format: "date" },
  },
};

const pathIdParams = {
  type: "object",
  required: ["id"],
  properties: {
    id: { type: "string", format: "uuid" },
  },
};

const patchBody = {
  type: "object",
  additionalProperties: false,
  minProperties: 1,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 150 },
    code: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
    description: { anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }] },
    parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
    structuralEffectiveFrom: { type: "string", format: "date" },
  },
};

export default async function jobFamilyRoutes(fastify) {
  const readAuth = [
    fastify.authenticate,
    resolveCompanyAdminContext,
    requireOrganizationPermission(PERMISSIONS.JOBS_READ),
  ];
  const writeAuth = [
    fastify.authenticate,
    resolveCompanyAdminContext,
    requireOrganizationPermission(PERMISSIONS.JOBS_WRITE),
  ];

  fastify.get("/", { preHandler: readAuth }, controller.list);
  fastify.post("/", { schema: { body: createBody }, preHandler: writeAuth }, controller.create);
  fastify.patch(
    "/:id",
    {
      schema: { params: pathIdParams, body: patchBody },
      preHandler: writeAuth,
    },
    controller.patch,
  );
  fastify.delete(
    "/:id",
    { schema: { params: pathIdParams }, preHandler: writeAuth },
    controller.remove,
  );
}