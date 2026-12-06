import * as controller from "./person-performance.controller.js";
import { createError } from "../../errors/error.js";
import { forbidSelfPerformanceWrite } from "./person-profile-assignment.guard.js";

const performanceItem = {
  type: "object",
  additionalProperties: false,
  required: ["title"],
  properties: {
    title: {
      type: "string",
      minLength: 1,
      maxLength: 255,
      pattern: ".*\\S.*",
    },
    description: {
      anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
    },
    expectedResult: {
      anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
    },
    actualResult: {
      anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
    },
    selfScore: {
      anyOf: [{ type: "number", minimum: 1, maximum: 5 }, { type: "null" }],
    },
    periodStart: {
      anyOf: [{ type: "string", format: "date" }, { type: "null" }],
    },
    periodEnd: {
      anyOf: [{ type: "string", format: "date" }, { type: "null" }],
    },
  },
};

const rejectUnknownFields = async (request) => {
  const allowed = new Set(["description", "performances"]);

  const unknownBody = Object.keys(request.body ?? {}).filter(
    (field) => !allowed.has(field),
  );

  const unknownQuery = Object.keys(request.query ?? {});

  if (unknownBody.length || unknownQuery.length) {
    throw createError(
      "درخواست شامل فیلدهای غیرمجاز است",
      400,
      "INVALID_PROFILE_FIELD",
      { fields: [...unknownBody, ...unknownQuery] },
    );
  }
};

const noQuery = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

export default async function personPerformanceRoutes(fastify) {
  fastify.get(
    "/performance",
    {
      schema: {
        querystring: noQuery,
      },
      preValidation: rejectUnknownFields,
      preHandler: fastify.authenticate,
    },
    controller.getPerformance,
  );

  fastify.patch(
    "/performance",
    {
      schema: {
        querystring: noQuery,
        body: {
          type: "object",
          minProperties: 1,
          additionalProperties: false,
          properties: {
            description: {
              anyOf: [{ type: "string", maxLength: 10000 }, { type: "null" }],
            },
            performances: {
              type: "array",
              items: performanceItem,
            },
          },
        },
      },
      preValidation: rejectUnknownFields,
      preHandler: [fastify.authenticate, forbidSelfPerformanceWrite],
    },
    controller.updatePerformance,
  );
}
