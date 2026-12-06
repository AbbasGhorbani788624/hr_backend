import requireSuperAdmin from "../../middleware/superAdmin.js";
import * as companyController from "./company.controller.js";

const companyProperties = {
  name: { type: "string", minLength: 1, maxLength: 150 },
  region: { type: "string", enum: ["IRAN", "INTERNATIONAL"] },
  industry: { type: "string", minLength: 1, maxLength: 150 },
  subIndustry: { type: ["string", "null"], maxLength: 150 },
  country: { type: ["string", "null"], maxLength: 100 },
  province: { type: ["string", "null"], maxLength: 100 },
  industryStrategicGoals: { type: ["string", "null"], maxLength: 10000 },
  industryMission: { type: ["string", "null"], maxLength: 10000 },
  industryKpi: { type: ["string", "null"], maxLength: 10000 },
  strategicGoals: { type: ["string", "null"], maxLength: 10000 },
  mission: { type: ["string", "null"], maxLength: 10000 },
  vision: { type: ["string", "null"], maxLength: 10000 },
  kpi: { type: ["string", "null"], maxLength: 10000 },
  description: { type: ["string", "null"], maxLength: 10000 },
};

const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const createCompanySchema = {
  body: {
    type: "object",
    required: ["company", "admin"],
    additionalProperties: false,
    properties: {
      company: {
        type: "object",
        required: ["name", "industry"],
        additionalProperties: false,
        properties: {
          ...companyProperties,
          name: { type: "string", minLength: 5, maxLength: 150 },
          industry: { type: "string", minLength: 2, maxLength: 150 },
        },
      },
      admin: {
        type: "object",
        required: ["firstName", "lastName", "username", "email", "password"],
        additionalProperties: false,
        properties: {
          firstName: { type: "string", minLength: 1, maxLength: 100 },
          lastName: { type: "string", minLength: 1, maxLength: 100 },
          username: {
            type: "string",
            minLength: 3,
            maxLength: 100,
            pattern: "^[A-Za-z0-9._-]+$",
          },
          email: { type: "string", format: "email", maxLength: 255 },
          password: { type: "string", minLength: 5, maxLength: 20 },
          phone: { type: "string", pattern: "^09[0-9]{9}$" },
        },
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
      limit: { type: "integer", minimum: 1, maximum: 100, default: 10 },
      search: { type: "string", maxLength: 100, default: "" },
      status: {
        type: "string",
        enum: ["ACTIVE", "INACTIVE", "ALL"],
        default: "ACTIVE",
      },
    },
  },
};

const updateCompanySchema = {
  params: companyParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: companyProperties,
  },
};

const statusSchema = {
  params: companyParams,
  body: {
    type: "object",
    required: ["isActive"],
    additionalProperties: false,
    properties: {
      isActive: { type: "boolean" },
    },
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
          phone: { anyOf: [{ type: "string", pattern: "^09[0-9]{9}$" }, { type: "null" }] },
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

export default async function companyRoutes(fastify) {
  const protectedBySuperAdmin = [fastify.authenticate, requireSuperAdmin];

  fastify.get(
    "/",
    {
      schema: listCompaniesSchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.list,
  );

  fastify.post(
    "/",
    {
      schema: createCompanySchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.create,
  );

  fastify.get(
    "/:companyId",
    {
      schema: { params: companyParams },
      preHandler: protectedBySuperAdmin,
    },
    companyController.get,
  );

  fastify.patch(
    "/:companyId",
    {
      schema: updateCompanySchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.update,
  );

  fastify.get(
    "/:companyId/users",
    {
      schema: listCompanyUsersSchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.listUsers,
  );

  fastify.post(
    "/:companyId/users",
    {
      schema: createCompanyUserSchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.createUser,
  );

  fastify.patch(
    "/:companyId/users/:userId",
    {
      schema: updateCompanyUserSchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.patchUser,
  );

  fastify.delete(
    "/:companyId",
    {
      schema: { params: companyParams },
      preHandler: protectedBySuperAdmin,
    },
    companyController.deactivate,
  );

  fastify.patch(
    "/:companyId/status",
    {
      schema: statusSchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.updateStatus,
  );
}
