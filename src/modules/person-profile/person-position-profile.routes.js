import * as controller from "./person-position-profile.controller.js";
import { createError } from "../../errors/error.js";
import {
  forbidJobOrPositionProfileInput,
  requirePositionAssignmentWrite,
} from "./person-profile-assignment.guard.js";

const nullableText = (maxLength) => ({
  anyOf: [{ type: "string", maxLength }, { type: "null" }],
});

const nullableDate = {
  anyOf: [{ type: "string", format: "date" }, { type: "null" }],
};

const assignmentIdParams = {
  type: "object",
  required: ["assignmentId"],
  additionalProperties: false,
  properties: {
    assignmentId: {
      type: "string",
      format: "uuid",
    },
  },
};

const noQuery = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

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
    description: nullableText(10000),
    expectedResult: nullableText(10000),
    actualResult: nullableText(10000),
    selfScore: {
      anyOf: [{ type: "number", minimum: 1, maximum: 5 }, { type: "null" }],
    },
    periodStart: nullableDate,
    periodEnd: nullableDate,
    evidenceFileId: {
      anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
    },
  },
};

const competencyItem = {
  type: "object",
  additionalProperties: false,
  required: ["competencyId", "selfLevelId"],
  properties: {
    competencyId: {
      type: "string",
      format: "uuid",
    },
    selfLevelId: {
      type: "string",
      format: "uuid",
    },
    evidence: nullableText(10000),
  },
};

const createAssignmentSchema = {
  body: {
    type: "object",
    additionalProperties: false,
    required: ["positionId", "assignmentType", "startDate"],
    properties: {
      positionId: {
        type: "string",
        format: "uuid",
      },
      assignmentType: {
        type: "string",
        enum: ["PRIMARY", "TEMPORARY", "PROJECT"],
      },
      isPrimary: {
        type: "boolean",
        default: false,
      },
      startDate: {
        type: "string",
        format: "date",
      },
      endDate: nullableDate,
      allocationPercentage: {
        anyOf: [
          { type: "number", minimum: 0, maximum: 100 },
          { type: "null" },
        ],
      },
      workDepartmentId: {
        anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
      },
    },
  },
};

const updateAssignmentSchema = {
  params: assignmentIdParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: {
      assignmentType: {
        type: "string",
        enum: ["PRIMARY", "TEMPORARY", "PROJECT"],
      },
      isPrimary: {
        type: "boolean",
      },
      startDate: {
        type: "string",
        format: "date",
      },
      endDate: nullableDate,
      allocationPercentage: {
        anyOf: [
          { type: "number", minimum: 0, maximum: 100 },
          { type: "null" },
        ],
      },
      status: {
        type: "string",
        enum: ["ACTIVE", "SUSPENDED", "ENDED"],
      },
      workDepartmentId: {
        anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
      },
    },
  },
};

const rejectUnknownAssignmentFields = async (request) => {
  const allowedFields = new Set([
    "assignmentType",
    "isPrimary",
    "startDate",
    "endDate",
    "allocationPercentage",
    "status",
    "workDepartmentId",
  ]);
  const unknownFields = Object.keys(request.body ?? {}).filter(
    (field) => !allowedFields.has(field),
  );

  if (unknownFields.length > 0) {
    throw createError(
      "درخواست شامل فیلدهای غیرمجاز است",
      400,
      "INVALID_POSITION_ASSIGNMENT_FIELD",
      { fields: unknownFields },
    );
  }
};

const patchPositionProfileSchema = {
  params: assignmentIdParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: {
      isPrimary: {
        type: "boolean",
      },
      performance: {
        type: "object",
        minProperties: 1,
        additionalProperties: false,
        properties: {
          description: nullableText(10000),
          performances: {
            type: "array",
            items: performanceItem,
          },
        },
      },
      competencies: {
        type: "object",
        minProperties: 1,
        additionalProperties: false,
        properties: {
          description: nullableText(10000),
          competencies: {
            type: "array",
            items: competencyItem,
          },
        },
      },
    },
  },
};

export default async function personPositionProfileRoutes(fastify) {
  fastify.get(
    "/positions",
    {
      schema: {
        querystring: noQuery,
      },
      preHandler: fastify.authenticate,
    },
    controller.getPositions,
  );

  fastify.post(
    "/positions",
    {
      schema: createAssignmentSchema,
      preHandler: [fastify.authenticate, requirePositionAssignmentWrite],
    },
    controller.createPositionAssignment,
  );

  fastify.patch(
    "/positions/:assignmentId",
    {
      schema: updateAssignmentSchema,
      preValidation: rejectUnknownAssignmentFields,
      preHandler: [fastify.authenticate, requirePositionAssignmentWrite],
    },
    controller.updatePositionAssignment,
  );

  fastify.patch(
    "/positions/:assignmentId/profile",
    {
      schema: patchPositionProfileSchema,
      preHandler: [
        fastify.authenticate,
        forbidJobOrPositionProfileInput,
      ],
    },
    controller.updatePositionProfile,
  );
}
