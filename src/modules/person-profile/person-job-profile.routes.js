import * as controller from "./person-job-profile.controller.js";
import { createError } from "../../errors/error.js";
import {
  forbidJobOrPositionProfileInput,
  requireJobAssignmentWrite,
} from "./person-profile-assignment.guard.js";

const jobProficiencyLevels = [
  "BEGINNER",
  "BASIC",
  "INTERMEDIATE",
  "ADVANCED",
  "EXPERT",
];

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
    required: ["jobId", "startDate"],
    properties: {
      jobId: {
        type: "string",
        format: "uuid",
      },
      isPrimary: {
        type: "boolean",
        default: false,
      },
      proficiencyLevel: {
        anyOf: [
          { type: "string", enum: jobProficiencyLevels },
          { type: "null" },
        ],
      },
      startDate: {
        type: "string",
        format: "date",
      },
      endDate: nullableDate,
      status: {
        type: "string",
        enum: ["ACTIVE", "INACTIVE"],
      },
      description: nullableText(10000),
    },
  },
};

const changeAssignmentSchema = {
  params: assignmentIdParams,
  body: {
    type: "object",
    additionalProperties: false,
    required: ["newJobId", "effectiveDate"],
    properties: {
      newJobId: {
        type: "string",
        format: "uuid",
      },
      effectiveDate: {
        type: "string",
        format: "date",
      },
      isPrimary: {
        type: "boolean",
        default: false,
      },
      proficiencyLevel: {
        anyOf: [
          { type: "string", enum: jobProficiencyLevels },
          { type: "null" },
        ],
      },
      description: nullableText(10000),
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
      jobId: {
        type: "string",
        format: "uuid",
      },
      isPrimary: {
        type: "boolean",
      },
      proficiencyLevel: {
        anyOf: [
          { type: "string", enum: jobProficiencyLevels },
          { type: "null" },
        ],
      },
      startDate: {
        type: "string",
        format: "date",
      },
      endDate: nullableDate,
      status: {
        type: "string",
        enum: ["ACTIVE", "INACTIVE"],
      },
      description: nullableText(10000),
    },
  },
};

const updateProfileSchema = {
  params: assignmentIdParams,
  body: {
    type: "object",
    minProperties: 1,
    additionalProperties: false,
    properties: {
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

const noQuery = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

const assignmentBodyFields = {
  jobId: true,
  isPrimary: true,
  proficiencyLevel: true,
  startDate: true,
  endDate: true,
  status: true,
  description: true,
};

const changeAssignmentBodyFields = {
  newJobId: true,
  effectiveDate: true,
  isPrimary: true,
  proficiencyLevel: true,
  description: true,
};

const profileBodyFields = {
  performance: {
    description: true,
    performances: {
      $items: {
        title: true,
        description: true,
        expectedResult: true,
        actualResult: true,
        selfScore: true,
        periodStart: true,
        periodEnd: true,
        evidenceFileId: true,
      },
    },
  },
  competencies: {
    description: true,
    competencies: {
      $items: {
        competencyId: true,
        selfLevelId: true,
        evidence: true,
      },
    },
  },
};

const collectUnknownFields = (value, allowedFields, path = "") => {
  if (!value || typeof value !== "object") return [];

  if (Array.isArray(value)) {
    const itemFields = allowedFields.$items;
    return itemFields
      ? value.flatMap((item, index) =>
          collectUnknownFields(item, itemFields, `${path}[${index}].`),
        )
      : [];
  }

  return Object.entries(value).flatMap(([field, fieldValue]) => {
    if (!Object.prototype.hasOwnProperty.call(allowedFields, field)) {
      return [`${path}${field}`];
    }

    const nestedFields = allowedFields[field];
    if (nestedFields && typeof nestedFields === "object") {
      return collectUnknownFields(fieldValue, nestedFields, `${path}${field}.`);
    }

    return [];
  });
};

const rejectUnknownFields = (allowedFields) => async (request) => {
  const unknownFields = collectUnknownFields(request.body, allowedFields);

  if (unknownFields.length > 0) {
    throw createError(
      "درخواست شامل فیلدهای غیرمجاز است",
      400,
      "INVALID_JOB_PROFILE_FIELD",
      { fields: unknownFields },
    );
  }
};

export default async function personJobProfileRoutes(fastify) {
  fastify.get(
    "/jobs",
    {
      schema: {
        querystring: noQuery,
      },
      preValidation: rejectUnknownFields({}),
      preHandler: fastify.authenticate,
    },
    controller.getJobs,
  );

  fastify.post(
    "/jobs",
    {
      schema: createAssignmentSchema,
      preValidation: rejectUnknownFields(assignmentBodyFields),
      preHandler: [fastify.authenticate, requireJobAssignmentWrite],
    },
    controller.createJobAssignment,
  );

  fastify.patch(
    "/jobs/:assignmentId",
    {
      schema: updateAssignmentSchema,
      preValidation: rejectUnknownFields(assignmentBodyFields),
      preHandler: [fastify.authenticate, requireJobAssignmentWrite],
    },
    controller.updateJobAssignment,
  );

  fastify.post(
    "/jobs/:assignmentId/change",
    {
      schema: changeAssignmentSchema,
      preValidation: rejectUnknownFields(changeAssignmentBodyFields),
      preHandler: [fastify.authenticate, requireJobAssignmentWrite],
    },
    controller.changeJobAssignment,
  );

  fastify.patch(
    "/jobs/:assignmentId/profile",
    {
      schema: updateProfileSchema,
      preValidation: rejectUnknownFields(profileBodyFields),
      preHandler: [
        fastify.authenticate,
        forbidJobOrPositionProfileInput,
      ],
    },
    controller.updateJobProfile,
  );
}
