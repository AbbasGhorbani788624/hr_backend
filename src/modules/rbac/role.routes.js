import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import { assertCompanyAdmin } from "./rbac.service.js";
import * as roleController from "./role.controller.js";

const companyIdParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const roleIdParams = {
  type: "object",
  required: ["companyId", "roleId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    roleId: { type: "string", format: "uuid" },
  },
};

const requireCompanyAdminGate = async (request, reply) => {
  try {
    await assertCompanyAdmin(
      request.server.prisma,
      request.auth.userId,
      request.params.companyId,
    );
  } catch (error) {
    if (error.statusCode) {
      return reply.code(error.statusCode).send({
        success: false,
        message: error.message,
        code: error.code,
      });
    }
    throw error;
  }
};

export default async function roleRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, requireGoalDefinitionTenantGate];
  const companyAdminAuth = [...tenantAuth, requireCompanyAdminGate];

  fastify.get(
    "/permissions",
    { schema: { params: companyIdParams }, preHandler: companyAdminAuth },
    roleController.listPermissions,
  );

  fastify.get(
    "/permissions/catalog",
    { schema: { params: companyIdParams }, preHandler: companyAdminAuth },
    roleController.listPermissionsCatalog,
  );

  fastify.get(
    "/roles",
    { schema: { params: companyIdParams }, preHandler: companyAdminAuth },
    roleController.listRoles,
  );

  fastify.post(
    "/roles",
    {
      schema: {
        params: companyIdParams,
        body: {
          type: "object",
          required: ["name", "code"],
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 150 },
            code: { type: "string", minLength: 1, maxLength: 50 },
            description: {
              anyOf: [{ type: "string", maxLength: 2000 }, { type: "null" }],
            },
            permissionCodes: {
              type: "array",
              items: { type: "string", minLength: 3, maxLength: 80 },
            },
          },
        },
      },
      preHandler: companyAdminAuth,
    },
    roleController.createRole,
  );

  fastify.put(
    "/roles/:roleId/permissions",
    {
      schema: {
        params: roleIdParams,
        body: {
          type: "object",
          required: ["permissionCodes"],
          additionalProperties: false,
          properties: {
            permissionCodes: {
              type: "array",
              items: { type: "string", minLength: 3, maxLength: 80 },
            },
          },
        },
      },
      preHandler: companyAdminAuth,
    },
    roleController.setRolePermissions,
  );
}