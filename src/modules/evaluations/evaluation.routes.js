import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./evaluation.controller.js";

const companyIdParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const cycleIdParams = {
  type: "object",
  required: ["companyId", "cycleId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    cycleId: { type: "string", format: "uuid" },
  },
};

const assignmentIdParams = {
  type: "object",
  required: ["companyId", "assignmentId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    assignmentId: { type: "string", format: "uuid" },
  },
};

const evaluationCategories = ["PERFORMANCE", "COMPETENCY"];
const periodTypes = [
  "WEEKLY",
  "MONTHLY",
  "CUSTOM_MONTHS",
  "QUARTERLY",
  "SEMI_ANNUAL",
  "ANNUAL",
  "CUSTOM",
];
const cycleStatuses = ["DRAFT", "SCHEDULED", "ACTIVE", "COMPLETED", "CANCELLED"];
const evaluationDirections = ["SELF", "TOP_DOWN", "BOTTOM_UP", "PEER"];
const assignmentStatuses = [
  "PENDING",
  "IN_PROGRESS",
  "SUBMITTED",
  "REVIEWED",
  "CANCELLED",
];

const cyclePatchBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    name: { type: "string", minLength: 1, maxLength: 200 },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
    evaluationCategory: { type: "string", enum: evaluationCategories },
    periodType: { type: "string", enum: periodTypes },
    startDate: { type: "string", format: "date" },
    endDate: { type: "string", format: "date" },
    evaluationStart: { type: "string", format: "date-time" },
    evaluationEnd: { type: "string", format: "date-time" },
    allowTopDown: { type: "boolean" },
    allowBottomUp: { type: "boolean" },
    allowPeer: { type: "boolean" },
    allowSelf: { type: "boolean" },
    peerSelectionMode: { type: "string", enum: ["AUTO", "HR_APPROVED"] },
    peerMaxCount: { type: "integer", minimum: 1 },
    peerSameDepartmentOnly: { type: "boolean" },
    peerSameLevelOnly: { type: "boolean" },
    isAnonymous: { type: "boolean" },
    status: {
      type: "string",
      enum: ["DRAFT", "SCHEDULED", "ACTIVE", "COMPLETED"],
    },
  },
};

const cancelBody = {
  type: "object",
  additionalProperties: false,
  properties: {
    reason: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
  },
};

const assignmentPatchBody = {
  type: "object",
  minProperties: 1,
  additionalProperties: false,
  properties: {
    weight: { anyOf: [{ type: "number" }, { type: "null" }] },
    status: { type: "string", enum: ["PENDING", "IN_PROGRESS"] },
  },
};

export default async function evaluationRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/evaluation-cycles",
    {
      schema: {
        params: companyIdParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            status: { type: "string", enum: cycleStatuses },
          },
        },
      },
      preHandler,
    },
    controller.listCycles,
  );

  fastify.get(
    "/evaluation-cycles/:cycleId",
    { schema: { params: cycleIdParams }, preHandler },
    controller.showCycle,
  );

  fastify.patch(
    "/evaluation-cycles/:cycleId",
    {
      schema: { params: cycleIdParams, body: cyclePatchBody },
      preHandler,
    },
    controller.patchCycle,
  );

  fastify.post(
    "/evaluation-cycles/:cycleId/cancel",
    {
      schema: { params: cycleIdParams, body: cancelBody },
      preHandler,
    },
    controller.cancelCycle,
  );

  fastify.post(
    "/evaluation-cycles",
    {
      schema: {
        params: companyIdParams,
        body: {
          type: "object",
          required: [
            "name",
            "evaluationCategory",
            "periodType",
            "startDate",
            "endDate",
          ],
          additionalProperties: false,
          properties: {
            name: { type: "string", minLength: 1, maxLength: 200 },
            description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
            evaluationCategory: { type: "string", enum: evaluationCategories },
            periodType: { type: "string", enum: periodTypes },
            startDate: { type: "string", format: "date" },
            endDate: { type: "string", format: "date" },
            evaluationStart: { type: "string", format: "date-time" },
            evaluationEnd: { type: "string", format: "date-time" },
            allowTopDown: { type: "boolean" },
            allowBottomUp: { type: "boolean" },
            allowPeer: { type: "boolean" },
            allowSelf: { type: "boolean" },
            peerMaxCount: { type: "integer", minimum: 1 },
            status: { type: "string", enum: cycleStatuses },
          },
        },
      },
      preHandler,
    },
    controller.createCycle,
  );

  fastify.post(
    "/evaluation-cycles/:cycleId/assignments",
    {
      schema: {
        params: cycleIdParams,
        body: {
          type: "object",
          required: [
            "evaluatorEmployeeId",
            "evaluateeEmployeeId",
            "evaluationDirection",
          ],
          additionalProperties: false,
          properties: {
            evaluatorEmployeeId: { type: "string", format: "uuid" },
            evaluateeEmployeeId: { type: "string", format: "uuid" },
            evaluationDirection: { type: "string", enum: evaluationDirections },
            evaluatorPositionAssignmentId: { type: "string", format: "uuid" },
            evaluateePositionAssignmentId: { type: "string", format: "uuid" },
            weight: { type: "number" },
            status: { type: "string", enum: assignmentStatuses },
          },
        },
      },
      preHandler,
    },
    controller.createAssignment,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/profile-snapshot",
    {
      schema: {
        params: assignmentIdParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOfDate: { type: "string", format: "date" },
            force: { type: "boolean" },
            bootstrapGoals: { type: "boolean" },
            allowNotApplicableSnapshot: { type: "boolean" },
          },
        },
      },
      preHandler,
    },
    controller.captureProfileSnapshot,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId",
    {
      schema: {
        params: assignmentIdParams,
      },
      preHandler,
    },
    controller.showAssignment,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId",
    {
      schema: { params: assignmentIdParams, body: assignmentPatchBody },
      preHandler,
    },
    controller.patchAssignment,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/cancel",
    {
      schema: { params: assignmentIdParams, body: cancelBody },
      preHandler,
    },
    controller.cancelAssignment,
  );
}