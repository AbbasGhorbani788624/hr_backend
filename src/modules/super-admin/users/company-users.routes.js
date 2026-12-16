import requireSuperAdmin from "../security/access.js";
import * as userController from "./company-users.controller.js";

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const companyUserParams = {
  type: "object",
  required: ["companyId", "userId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    userId: { type: "string", format: "uuid" },
  },
};

const listCompanyUsersSchema = {
  params: companyParams,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
      search: { type: "string", maxLength: 100, default: "" },
    },
  },
};

const updateCompanyUserSchema = {
  params: companyUserParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: {
      roleCode: { type: "string", enum: ["EMPLOYEE", "COMPANY_ADMIN"] },
      person: {
        type: "object",
        minProperties: 1,
        additionalProperties: false,
        properties: {
          firstName: { type: "string", minLength: 1, maxLength: 100 },
          lastName: { type: "string", minLength: 1, maxLength: 100 },
          phone: {
            anyOf: [
              { type: "string", pattern: "^09[0-9]{9}$" },
              { type: "null" },
            ],
          },
        },
      },
      user: {
        type: "object",
        minProperties: 1,
        additionalProperties: false,
        properties: {
          username: {
            type: "string",
            minLength: 3,
            maxLength: 100,
            pattern: "^[A-Za-z0-9._-]+$",
          },
          email: { type: "string", format: "email", maxLength: 255 },
          isActive: { type: "boolean" },
          password: { type: "string", minLength: 5, maxLength: 20 },
        },
      },
    },
  },
};

const createCompanyUserSchema = {
  params: companyParams,
  body: {
    type: "object",
    required: ["person", "user", "roleCode"],
    additionalProperties: false,
    properties: {
      person: {
        type: "object",
        required: ["firstName", "lastName"],
        additionalProperties: false,
        properties: {
          firstName: { type: "string", minLength: 1, maxLength: 100 },
          lastName: { type: "string", minLength: 1, maxLength: 100 },
          phone: { type: "string", pattern: "^09[0-9]{9}$" },
        },
      },
      user: {
        type: "object",
        required: ["username", "email", "password"],
        additionalProperties: false,
        properties: {
          username: {
            type: "string",
            minLength: 3,
            maxLength: 100,
            pattern: "^[A-Za-z0-9._-]+$",
          },
          email: { type: "string", format: "email", maxLength: 255 },
          password: { type: "string", minLength: 5, maxLength: 20 },
        },
      },
      roleCode: { type: "string", enum: ["EMPLOYEE", "COMPANY_ADMIN"] },
    },
  },
};

export default async function companyUserRoutes(fastify) {
  const protectedBySuperAdmin = [fastify.authenticate, requireSuperAdmin];

  fastify.get(
    "/:companyId/users",
    {
      schema: listCompanyUsersSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.list,
  );

  fastify.post(
    "/:companyId/users",
    {
      schema: createCompanyUserSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.create,
  );

  fastify.patch(
    "/:companyId/users/:userId",
    {
      schema: updateCompanyUserSchema,
      preHandler: protectedBySuperAdmin,
    },
    userController.update,
  );
}
