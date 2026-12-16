import requireSuperAdmin from "../security/access.js";
import * as userController from "./global-users.controller.js";

const userParams = {
  type: "object",
  required: ["userId"],
  additionalProperties: false,
  properties: {
    userId: { type: "string", format: "uuid" },
  },
};

const listUsersSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      search: { type: "string", maxLength: 100, default: "" },
      status: {
        type: "string",
        enum: ["ALL", "ACTIVE", "INACTIVE"],
        default: "ALL",
      },
      companyId: { type: "string", format: "uuid" },
      role: {
        type: "string",
        enum: ["SUPER_ADMIN", "COMPANY_ADMIN", "EMPLOYEE", "UNASSIGNED"],
      },
      sortBy: {
        type: "string",
        enum: ["createdAt", "lastLoginAt", "username", "email", "status"],
        default: "createdAt",
      },
      sortOrder: {
        type: "string",
        enum: ["asc", "desc"],
        default: "desc",
      },
    },
  },
};

const listCompaniesSchema = {
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      search: { type: "string", maxLength: 100, default: "" },
      status: {
        type: "string",
        enum: ["ALL", "ACTIVE", "INACTIVE"],
        default: "ALL",
      },
    },
  },
};

const personProperties = {
  firstName: { type: "string", minLength: 1, maxLength: 100 },
  lastName: { type: "string", minLength: 1, maxLength: 100 },
  phone: {
    anyOf: [
      { type: "string", pattern: "^09[0-9]{9}$" },
      { type: "null" },
    ],
  },
};

const accountProperties = {
  username: {
    type: "string",
    minLength: 3,
    maxLength: 100,
    pattern: "^[A-Za-z0-9._-]+$",
  },
  email: { type: "string", format: "email", maxLength: 255 },
  password: { type: "string", minLength: 5, maxLength: 20 },
};

const createUserSchema = {
  body: {
    type: "object",
    required: ["person", "user"],
    additionalProperties: false,
    properties: {
      person: {
        type: "object",
        required: ["firstName", "lastName"],
        additionalProperties: false,
        properties: personProperties,
      },
      user: {
        type: "object",
        required: ["username", "email", "password"],
        additionalProperties: false,
        properties: accountProperties,
      },
      companyId: { type: "string", format: "uuid" },
      roleCode: { type: "string", enum: ["EMPLOYEE", "COMPANY_ADMIN"] },
    },
  },
};

const updateUserSchema = {
  params: userParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: {
      person: {
        type: "object",
        minProperties: 1,
        additionalProperties: false,
        properties: personProperties,
      },
      user: {
        type: "object",
        minProperties: 1,
        additionalProperties: false,
        properties: {
          username: accountProperties.username,
          email: accountProperties.email,
          isActive: { type: "boolean" },
        },
      },
    },
  },
};

const updateSuperAdminRoleSchema = {
  params: userParams,
  body: {
    type: "object",
    required: ["isSuperAdmin"],
    additionalProperties: false,
    properties: {
      isSuperAdmin: { type: "boolean" },
    },
  },
};

const auditLogsSchema = {
  params: userParams,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
    },
  },
};

export default async function globalUserRoutes(fastify) {
  const protectedBySuperAdmin = [fastify.authenticate, requireSuperAdmin];

  fastify.get(
    "/companies",
    {
      schema: listCompaniesSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.companies,
  );

  fastify.get(
    "/",
    {
      schema: listUsersSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.list,
  );

  fastify.post(
    "/",
    {
      schema: createUserSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.create,
  );

  fastify.get(
    "/:userId/audit-logs",
    {
      schema: auditLogsSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.auditLogs,
  );

  fastify.patch(
    "/:userId/super-admin-role",
    {
      schema: updateSuperAdminRoleSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.updateSuperAdminRole,
  );

  fastify.get(
    "/:userId",
    {
      schema: { params: userParams },
      preHandler: protectedBySuperAdmin,
    },
    userController.get,
  );

  fastify.patch(
    "/:userId",
    {
      schema: updateUserSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.update,
  );
}
