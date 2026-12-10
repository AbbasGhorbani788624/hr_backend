import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./employee-assignment.admin.controller.js";

const employeeParams = {
  type: "object",
  required: ["companyId", "employeeId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
  },
};

const positionAssignmentParams = {
  type: "object",
  required: ["companyId", "employeeId", "assignmentId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
    assignmentId: { type: "string", format: "uuid" },
  },
};

const jobAssignmentParams = positionAssignmentParams;

const createPositionBody = {
  type: "object",
  additionalProperties: false,
  required: ["positionId", "startDate"],
  properties: {
    positionId: { type: "string", format: "uuid" },
    assignmentType: { type: "string", enum: ["PRIMARY", "TEMPORARY", "PROJECT"] },
    isPrimary: { type: "boolean" },
    startDate: { type: "string", format: "date" },
    endDate: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
    allocationPercentage: {
      anyOf: [{ type: "number", minimum: 0, maximum: 100 }, { type: "null" }],
    },
    workDepartmentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
  },
};

const patchPositionBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    assignmentType: { type: "string", enum: ["PRIMARY", "TEMPORARY", "PROJECT"] },
    isPrimary: { type: "boolean" },
    startDate: { type: "string", format: "date" },
    endDate: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
    allocationPercentage: {
      anyOf: [{ type: "number", minimum: 0, maximum: 100 }, { type: "null" }],
    },
    status: { type: "string", enum: ["ACTIVE", "SUSPENDED"] },
    workDepartmentId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
  },
};

const endPositionBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    endDate: { type: "string", format: "date" },
  },
};

const patchJobBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    isPrimary: { type: "boolean" },
    proficiencyLevel: {
      anyOf: [
        { type: "string", enum: controller.jobProficiencyEnum },
        { type: "null" },
      ],
    },
    startDate: { type: "string", format: "date" },
    endDate: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
    status: { type: "string", enum: ["ACTIVE"] },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  },
};

const endJobBody = endPositionBody;

const changeJobBody = {
  type: "object",
  additionalProperties: false,
  required: ["newJobId", "effectiveDate"],
  properties: {
    newJobId: { type: "string", format: "uuid" },
    effectiveDate: { type: "string", format: "date" },
    isPrimary: { type: "boolean" },
    proficiencyLevel: {
      anyOf: [
        { type: "string", enum: controller.jobProficiencyEnum },
        { type: "null" },
      ],
    },
    description: {
      anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }],
    },
  },
};

const createJobBody = {
  type: "object",
  additionalProperties: false,
  required: ["jobId", "startDate"],
  properties: {
    jobId: { type: "string", format: "uuid" },
    isPrimary: { type: "boolean" },
    proficiencyLevel: {
      anyOf: [
        { type: "string", enum: controller.jobProficiencyEnum },
        { type: "null" },
      ],
    },
    startDate: { type: "string", format: "date" },
    endDate: { anyOf: [{ type: "string", format: "date" }, { type: "null" }] },
    status: { type: "string", enum: ["ACTIVE", "INACTIVE"] },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  },
};

export default async function employeeAssignmentAdminRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/employees/:employeeId/position-assignments",
    { schema: { params: employeeParams }, preHandler },
    controller.listPositionAssignments,
  );

  fastify.post(
    "/employees/:employeeId/position-assignments",
    { schema: { params: employeeParams, body: createPositionBody }, preHandler },
    controller.createPositionAssignment,
  );

  fastify.patch(
    "/employees/:employeeId/position-assignments/:assignmentId",
    {
      schema: { params: positionAssignmentParams, body: patchPositionBody },
      preHandler,
    },
    controller.patchPositionAssignment,
  );

  fastify.post(
    "/employees/:employeeId/position-assignments/:assignmentId/end",
    {
      schema: { params: positionAssignmentParams, body: endPositionBody },
      preHandler,
    },
    controller.endPositionAssignment,
  );

  fastify.get(
    "/employees/:employeeId/job-assignments",
    { schema: { params: employeeParams }, preHandler },
    controller.listJobAssignments,
  );

  fastify.post(
    "/employees/:employeeId/job-assignments",
    { schema: { params: employeeParams, body: createJobBody }, preHandler },
    controller.createJobAssignment,
  );

  fastify.patch(
    "/employees/:employeeId/job-assignments/:assignmentId",
    {
      schema: { params: jobAssignmentParams, body: patchJobBody },
      preHandler,
    },
    controller.patchJobAssignment,
  );

  fastify.post(
    "/employees/:employeeId/job-assignments/:assignmentId/end",
    {
      schema: { params: jobAssignmentParams, body: endJobBody },
      preHandler,
    },
    controller.endJobAssignment,
  );

  fastify.post(
    "/employees/:employeeId/job-assignments/:assignmentId/change",
    {
      schema: { params: jobAssignmentParams, body: changeJobBody },
      preHandler,
    },
    controller.changeJobAssignment,
  );
}