import resolveCompanyAdminContext from "../competency-categories/companyContext.js";
import requireOrganizationPermission from "../../middleware/requireOrganizationPermission.js";
import { PERMISSIONS } from "../rbac/permissions.catalog.js";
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

const workDepartmentBody = {
  type: "object",
  additionalProperties: false,
  required: ["workDepartmentId"],
  properties: {
    workDepartmentId: {
      anyOf: [{ type: "string", format: "uuid" }, { type: "null" }],
    },
  },
};

export default async function positionAssignmentRoutes(fastify) {
  const tenantAuth = [fastify.authenticate, resolveCompanyAdminContext];
  const writeAuth = [
    ...tenantAuth,
    requireOrganizationPermission(PERMISSIONS.POSITION_ASSIGNMENTS_WRITE),
  ];

  fastify.post(
    "/:assignmentId/correct",
    {
      schema: {
        params: assignmentParams,
        body: correctionBody,
      },
      preHandler: writeAuth,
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
      preHandler: writeAuth,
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
      preHandler: writeAuth,
    },
    controller.remove,
  );

  fastify.patch(
    "/:assignmentId/work-department",
    {
      schema: {
        params: assignmentParams,
        body: workDepartmentBody,
      },
      preHandler: writeAuth,
    },
    controller.patchWorkDepartment,
  );
}
