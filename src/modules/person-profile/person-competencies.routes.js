import * as controller from "./person-competencies.controller.js";
import { createError } from "../../errors/error.js";

const nullableString = (maxLength) => ({
  type: ["string", "null"],
  maxLength,
});

const nullableDate = {
  anyOf: [{ type: "string", format: "date" }, { type: "null" }],
};

const education = {
  type: "object",
  additionalProperties: false,
  required: ["degree"],
  properties: {
    degree: {
      type: "string",
      enum: [
        "BELOW_DIPLOMA",
        "DIPLOMA",
        "ASSOCIATE",
        "BACHELOR",
        "MASTER",
        "PROFESSIONAL_DOCTORATE",
        "DOCTORATE",
        "POST_DOCTORATE",
      ],
    },
    fieldOfStudy: nullableString(150),
    institution: nullableString(255),
    country: nullableString(100),
    startDate: nullableDate,
    endDate: nullableDate,
    grade: nullableString(50),
    description: nullableString(10000),
  },
};

const experience = {
  type: "object",
  additionalProperties: false,
  required: ["experienceType", "jobTitle"],
  properties: {
    experienceType: {
      type: "string",
      enum: ["EMPLOYMENT", "FREELANCE"],
    },
    companyName: nullableString(255),
    jobTitle: {
      type: "string",
      minLength: 1,
      maxLength: 255,
      pattern: ".*\\S.*",
    },
    startDate: nullableDate,
    endDate: nullableDate,
    responsibilities: nullableString(10000),
    achievements: nullableString(10000),
    isCurrent: { type: "boolean" },
  },
};

const training = {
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
    level: nullableString(255),
    duration: {
      anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }],
    },
    certificateType: {
      type: "string",
      enum: ["NONE", "INTERNAL", "INTERNATIONAL"],
    },
    date: nullableDate,
  },
};

const competency = {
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
    evidence: nullableString(10000),
  },
};

const noQuery = {
  type: "object",
  additionalProperties: false,
  properties: {},
};

const rejectUnknownFields = async (request) => {
  const allowed = new Set([
    "educations",
    "experiences",
    "trainings",
    "competencies",
    "competencyDescription",
  ]);

  const unknownBody = Object.keys(request.body ?? {}).filter(
    (field) => !allowed.has(field),
  );

  const unknownQuery = Object.keys(request.query ?? {});

  if (unknownBody.length > 0 || unknownQuery.length > 0) {
    throw createError(
      "درخواست شامل فیلدهای غیرمجاز است",
      400,
      "INVALID_PROFILE_FIELD",
      {
        fields: [...unknownBody, ...unknownQuery],
      },
    );
  }
};

export default async function personCompetenciesRoutes(fastify) {
  fastify.get(
    "/competencies",
    {
      schema: {
        querystring: noQuery,
      },
      preHandler: fastify.authenticate,
    },
    controller.getCompetencies,
  );

  fastify.patch(
    "/competencies",
    {
      schema: {
        querystring: noQuery,
        body: {
          type: "object",
          minProperties: 1,
          additionalProperties: false,
          properties: {
            educations: {
              type: "array",
              items: education,
            },
            experiences: {
              type: "array",
              items: experience,
            },
            trainings: {
              type: "array",
              items: training,
            },
            competencies: {
              type: "array",
              items: competency,
            },
            competencyDescription: nullableString(10000),
          },
        },
      },
      preValidation: rejectUnknownFields,
      preHandler: fastify.authenticate,
    },
    controller.updateCompetencies,
  );
}
