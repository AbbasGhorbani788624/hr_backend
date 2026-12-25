import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as departmentController from "./department.controller.js";

const companyIdParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const departmentIdParams = {
  type: "object",
  required: ["companyId", "id"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    id: { type: "string", format: "uuid" },
  },
};

const levelIdParams = {
  type: "object",
  required: ["companyId", "levelId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    levelId: { type: "string", format: "uuid" },
  },
};

const statuses = ["ACTIVE", "INACTIVE"];

export default async function departmentRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/departments",
    {
      schema: {
        params: companyIdParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            page: { type: "integer", minimum: 1 },
            pageSize: { type: "integer", minimum: 1, maximum: 100 },
            status: { type: "string", enum: statuses },
            parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
            rootOnly: { type: "boolean" },
            organizationalLevelId: { type: "string", format: "uuid" },
            isSalesUnit: { type: "boolean" },
            unitRole: {
              type: "string",
              enum: ["OPERATIONAL", "SUPPORT", "REVENUE_CENTER"],
            },
            search: { type: "string", maxLength: 200 },
            includeResolvedManager: { type: "boolean" },
            asOfDate: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.list,
  );

  fastify.post(
    "/departments",
    {
      schema: {
        params: companyIdParams,
        body: {
          type: "object",
          required: ["name"],
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            code: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
            description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
            mission: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
            process: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
            supplementaryDescription: {
              anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
            },
            parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
            organizationalLevelId: {
              anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
            },
            managerPositionId: {
              anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
            },
            status: { type: "string", enum: statuses },
            isSalesUnit: { type: "boolean" },
            unitRole: {
              anyOf: [
                {
                  type: "string",
                  enum: ["OPERATIONAL", "SUPPORT", "REVENUE_CENTER"],
                },
                { type: "null" },
              ],
            },
            structuralEffectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.create,
  );

  fastify.get(
    "/departments/:id",
    { schema: { params: departmentIdParams }, preHandler },
    departmentController.get,
  );

  fastify.patch(
    "/departments/:id",
    {
      schema: {
        params: departmentIdParams,
        body: {
          type: "object",
          minProperties: 1,
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            code: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
            description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
            mission: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
            process: { anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }] },
            supplementaryDescription: {
              anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
            },
            parentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
            organizationalLevelId: {
              anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
            },
            managerPositionId: {
              anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
            },
            status: { type: "string", enum: statuses },
            isSalesUnit: { type: "boolean" },
            unitRole: {
              anyOf: [
                {
                  type: "string",
                  enum: ["OPERATIONAL", "SUPPORT", "REVENUE_CENTER"],
                },
                { type: "null" },
              ],
            },
            structuralEffectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.patch,
  );

  fastify.post(
    "/departments/:id/deactivate",
    {
      schema: {
        params: departmentIdParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            structuralEffectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.deactivate,
  );

  fastify.delete(
    "/departments/:id",
    { schema: { params: departmentIdParams }, preHandler },
    departmentController.remove,
  );

  fastify.put(
    "/departments/:id/manager",
    {
      schema: {
        params: departmentIdParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            managerPositionId: {
              anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
            },
            structuralEffectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.setManager,
  );

  fastify.get(
    "/departments/:id/manager",
    {
      schema: {
        params: departmentIdParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.getManager,
  );

  fastify.get(
    "/department-organizational-levels",
    {
      schema: {
        params: companyIdParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            includeInactive: { type: "boolean" },
          },
        },
      },
      preHandler,
    },
    departmentController.listLevels,
  );

  fastify.post(
    "/department-organizational-levels",
    {
      schema: {
        params: companyIdParams,
        body: {
          type: "object",
          required: ["name", "rank"],
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            code: { type: "string", minLength: 1, maxLength: 50 },
            rank: { type: "integer", minimum: 1 },
            description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
            isActive: { type: "boolean" },
            structuralEffectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.createLevel,
  );

  fastify.patch(
    "/department-organizational-levels/:levelId",
    {
      schema: {
        params: levelIdParams,
        body: {
          type: "object",
          minProperties: 1,
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            code: { type: "string", minLength: 1, maxLength: 50 },
            rank: { type: "integer", minimum: 1 },
            description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
            isActive: { type: "boolean" },
            structuralEffectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    departmentController.patchLevel,
  );

  fastify.delete(
    "/department-organizational-levels/:levelId",
    { schema: { params: levelIdParams }, preHandler },
    departmentController.removeLevel,
  );
}