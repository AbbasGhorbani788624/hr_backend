import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
import * as employeeController from "./employee.controller.js";

const createEmployeeSchema = {
  params: {
    type: "object",
    required: ["companyId"],
    additionalProperties: false,
    properties: {
      companyId: { type: "string", format: "uuid" },
    },
  },
  body: {
    type: "object",
    required: ["person", "user"],
    additionalProperties: false,
    properties: {
      person: {
        type: "object",
        required: ["firstName", "lastName"],
        additionalProperties: false,
        properties: {
          firstName: { type: "string", minLength: 1, maxLength: 100 },
          lastName: { type: "string", minLength: 1, maxLength: 100 },
          fatherName: { type: "string", maxLength: 100 },
          nationalCode: {
            type: "string",
            pattern: "^[0-9]{10}$",
          },
          birthDate: { type: "string", format: "date" },
          phone: {
            type: "string",
            pattern: "^09[0-9]{9}$",
          },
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
          password: { type: "string", minLength: 5, maxLength: 72 },
        },
      },
      employee: {
        type: "object",
        additionalProperties: false,
        properties: {
          employeeCode: { type: "string", minLength: 1, maxLength: 100 },
          employmentType: {
            type: "string",
            enum: ["PERMANENT", "CONTRACT", "PART_TIME", "INTERN", "OTHER"],
          },
          employmentStatus: {
            type: "string",
            enum: ["ACTIVE", "ON_LEAVE", "TERMINATED"],
          },
          hireDate: { type: "string", format: "date" },
          terminationDate: { type: "string", format: "date" },
          contractStartDate: { type: "string", format: "date" },
          contractEndDate: { type: "string", format: "date" },
          workEmail: { type: "string", format: "email", maxLength: 255 },
          workPhone: {
            type: "string",
            pattern: "^09[0-9]{9}$",
          },
          description: { type: "string", maxLength: 10000 },
        },
      },
    },
  },
};

const employeeListSchema = {
  params: createEmployeeSchema.params,
  querystring: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: { type: "integer", minimum: 1, default: 1 },
      limit: { type: "integer", minimum: 1, maximum: 100, default: 10 },
      search: { type: "string", maxLength: 100, default: "" },
    },
  },
};

const employeeAccountParamsSchema = {
  params: {
    type: "object",
    required: ["companyId", "employeeId"],
    additionalProperties: false,
    properties: {
      companyId: { type: "string", format: "uuid" },
      employeeId: { type: "string", format: "uuid" },
    },
  },
};

const usernameSchema = {
  ...employeeAccountParamsSchema,
  body: {
    type: "object",
    required: ["username"],
    additionalProperties: false,
    properties: {
      username: {
        type: "string",
        minLength: 3,
        maxLength: 100,
        pattern: "^[A-Za-z0-9._-]+$",
      },
    },
  },
};

const passwordSchema = {
  ...employeeAccountParamsSchema,
  body: {
    type: "object",
    required: ["password"],
    additionalProperties: false,
    properties: {
      password: { type: "string", minLength: 5, maxLength: 72 },
    },
  },
};

export default async function employeeRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, requireGoalDefinitionTenantGate];
  const readAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.EMPLOYEES_READ),
  ];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.EMPLOYEES_WRITE),
  ];

  fastify.get(
    "/",
    {
      schema: employeeListSchema,
      preHandler: readAuth,
    },
    employeeController.list,
  );

  fastify.post(
    "/",
    {
      schema: createEmployeeSchema,
      preHandler: writeAuth,
    },
    employeeController.create,
  );

  fastify.patch(
    "/:employeeId/username",
    {
      schema: usernameSchema,
      preHandler: writeAuth,
    },
    employeeController.updateUsername,
  );

  fastify.patch(
    "/:employeeId/password",
    {
      schema: passwordSchema,
      preHandler: writeAuth,
    },
    employeeController.updatePassword,
  );
}
