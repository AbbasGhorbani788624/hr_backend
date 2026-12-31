import * as controller from "./person-basic.controller.js";
import { createError } from "../../errors/error.js";

const nullableText = (maxLength) => ({
  type: ["string", "null"],
  maxLength,
});

const nullableDate = {
  anyOf: [{ type: "string", format: "date" }, { type: "null" }],
};

const basicProperties = {
  firstName: {
    type: "string",
    minLength: 1,
    maxLength: 100,
    pattern: ".*\\S.*",
  },

  lastName: {
    type: "string",
    minLength: 1,
    maxLength: 100,
    pattern: ".*\\S.*",
  },

  fatherName: nullableText(100),

  nationalCode: {
    anyOf: [{ type: "string", pattern: "^[0-9]{10}$" }, { type: "null" }],
  },

  birthDate: nullableDate,

  phone: {
    anyOf: [{ type: "string", pattern: "^09[0-9]{9}$" }, { type: "null" }],
  },

  email: {
    type: "string",
    format: "email",
    maxLength: 255,
  },

  description: nullableText(10000),

  employeeCode: {
    anyOf: [
      {
        type: "string",
        minLength: 1,
        maxLength: 100,
        pattern: ".*\\S.*",
      },
      { type: "null" },
    ],
  },

  employmentType: {
    anyOf: [
      {
        type: "string",
        enum: ["PERMANENT", "CONTRACT", "PART_TIME", "INTERN", "OTHER"],
      },
      { type: "null" },
    ],
  },

  employmentStatus: {
    type: "string",
    enum: ["ACTIVE", "ON_LEAVE", "TERMINATED"],
  },

  hireDate: nullableDate,
  terminationDate: nullableDate,
  contractStartDate: nullableDate,
  contractEndDate: nullableDate,
};

const noQuery = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

const updateBodySchema = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: basicProperties,
};

const rejectUnknownFields = async (request) => {
  const allowedFields = new Set(Object.keys(basicProperties));
  const unknownFields = Object.keys(request.body ?? {}).filter(
    (field) => !allowedFields.has(field),
  );

  if (unknownFields.length > 0) {
    throw createError(
      "درخواست شامل فیلدهای غیرمجاز است",
      400,
      "INVALID_PERSON_PROFILE_FIELD",
      { fields: unknownFields },
    );
  }
};

export default async function personBasicRoutes(fastify) {
  fastify.get(
    "/basic",
    {
      schema: {
        querystring: noQuery,
      },
      preHandler: fastify.authenticate,
    },
    controller.getBasic,
  );

  fastify.patch(
    "/basic",
    {
      schema: {
        querystring: noQuery,
        body: updateBodySchema,
      },
      preValidation: rejectUnknownFields,
      preHandler: fastify.authenticate,
    },
    controller.updateBasic,
  );

  fastify.get(
    "/resume/download",
    {
      schema: {
        querystring: noQuery,
      },
      preHandler: fastify.authenticate,
    },
    controller.downloadResume,
  );

  fastify.post(
    "/resume",
    {
      schema: {
        querystring: noQuery,
      },
      preHandler: fastify.authenticate,
    },
    controller.uploadResume,
  );

  fastify.delete(
    "/resume",
    {
      schema: {
        querystring: noQuery,
      },
      preHandler: fastify.authenticate,
    },
    controller.deleteResume,
  );
}
