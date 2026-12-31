import requireSuperAdmin from "../security/access.js";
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
  homeAlignmentPersonPercent: { type: "integer", minimum: 0, maximum: 100 },
  homeAlignmentUnitPercent: { type: "integer", minimum: 0, maximum: 100 },
  homeAlignmentOrganizationPercent: { type: "integer", minimum: 0, maximum: 100 },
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
    required: ["company"],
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
      sortBy: {
        type: "string",
        enum: ["name", "status", "createdAt", "updatedAt"],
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

const listCompanyAuditLogsSchema = {
  params: companyParams,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 20 },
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

  fastify.get(
    "/:companyId/audit-logs",
    {
      schema: listCompanyAuditLogsSchema,
      preHandler: protectedBySuperAdmin,
    },
    companyController.listAuditLogs,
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
