import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import * as controller from "./position-assignment.controller.js";

const assignmentParams = {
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

const correctionBody = {
  type: "object",
  additionalProperties: false,
  required: ["positionId", "reason"],
  properties: {
    positionId: {
      type: "string",
      format: "uuid",
    },
    reason: {
      type: "string",
      minLength: 1,
      maxLength: 2000,
      pattern: "\\S",
    },
  },
};

const cancellationBody = {
  type: "object",
  additionalProperties: false,
  required: ["reason"],
  properties: {
    reason: {
      type: "string",
      minLength: 1,
      maxLength: 2000,
      pattern: "\\S",
    },
  },
};

const deletionBody = {
  type: "object",
  additionalProperties: false,
  required: ["reason"],
  properties: {
    reason: {
      type: "string",
      minLength: 1,
      maxLength: 2000,
      pattern: "\\S",
    },
  },
};

export default async function positionAssignmentRoutes(fastify) {
  const authenticatedCompanyAdmin = [
    fastify.authenticate,
    resolveCompanyAdminContext,
  ];

  fastify.post(
    "/:assignmentId/correct",
    {
      schema: {
        params: assignmentParams,
        body: correctionBody,
      },
      preHandler: authenticatedCompanyAdmin,
    },
    controller.correct,
  );

  fastify.post(
    "/:assignmentId/cancel",
    {
      schema: {
        params: assignmentParams,
        body: cancellationBody,
      },
      preHandler: authenticatedCompanyAdmin,
    },
    controller.cancel,
  );

  fastify.delete(
    "/:assignmentId",
    {
      schema: {
        params: assignmentParams,
        body: deletionBody,
      },
      preHandler: authenticatedCompanyAdmin,
    },
    controller.remove,
  );
}
