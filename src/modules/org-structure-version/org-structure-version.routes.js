import requireGoalDefinitionTenantGate from "../../middleware/goalDefinitionTenantGate.js";
import * as controller from "./org-structure-version.controller.js";
import * as draftController from "./org-structure-version-draft.controller.js";
const companyParams = {
  type: "object",
  required: ["companyId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
  },
};

const versionIdParams = {
  type: "object",
  required: ["companyId", "versionId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    versionId: { type: "string", format: "uuid" },
  },
};

const versionEmployeeParams = {
  type: "object",
  required: ["companyId", "versionId", "employeeId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    versionId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
  },
};

const draftPositionAssignmentParams = {
  type: "object",
  required: ["companyId", "versionId", "assignmentRowId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    versionId: { type: "string", format: "uuid" },
    assignmentRowId: { type: "string", format: "uuid" },
  },
};

const draftJobChangeParams = {
  type: "object",
  required: ["companyId", "versionId", "employeeId", "assignmentRowId"],
  additionalProperties: false,
  properties: {
    companyId: { type: "string", format: "uuid" },
    versionId: { type: "string", format: "uuid" },
    employeeId: { type: "string", format: "uuid" },
    assignmentRowId: { type: "string", format: "uuid" },
  },
};

const createBody = {
  type: "object",
  required: ["title"],
  additionalProperties: false,
  properties: {
    title: { type: "string", minLength: 1, maxLength: 200 },
    description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
    captureAsOfDate: { type: "string", format: "date" },
    validFrom: { type: "string", format: "date" },
    resolutionReference: { anyOf: [{ type: "string", maxLength: 200 }, { type: "null" }] },
  },
};

const versionStatuses = ["PROPOSED", "APPROVED", "PUBLISHED", "SUPERSEDED", "ARCHIVED"];

const listVersionsQuery = {
  type: "object",
  additionalProperties: false,
  properties: {
    page: { type: "integer", minimum: 1 },
    pageSize: { type: "integer", minimum: 1, maximum: 100 },
    search: { type: "string", maxLength: 200 },
    status: { type: "string", enum: versionStatuses },
    companyRole: { type: "string", enum: ["operational", "published"] },
  },
};

export default async function orgStructureVersionRoutes(fastify) {
  const preHandler = [fastify.authenticate, requireGoalDefinitionTenantGate];

  fastify.get(
    "/org-structure/versions",
    { schema: { params: companyParams, querystring: listVersionsQuery }, preHandler },
    controller.list,
  );

  fastify.post(
    "/org-structure/versions/from-live",
    {
      schema: { params: companyParams, body: createBody },
      preHandler,
    },
    controller.createFromLive,
  );

  fastify.post(
    "/org-structure/versions/from-blank",
    {
      schema: { params: companyParams, body: createBody },
      preHandler,
    },
    controller.createFromBlank,
  );

  fastify.get(
    "/org-structure/versions/workflow-capabilities",
    { schema: { params: companyParams }, preHandler },
    controller.workflowCapabilities,
  );

  fastify.get(
    "/org-structure/versions/compare",
    {
      schema: {
        params: companyParams,
        querystring: {
          type: "object",
          required: ["leftVersionId", "rightVersionId"],
          additionalProperties: false,
          properties: {
            leftVersionId: { type: "string", format: "uuid" },
            rightVersionId: { type: "string", format: "uuid" },
          },
        },
      },
      preHandler,
    },
    controller.compare,
  );

  fastify.post(
    "/org-structure/versions/from-base/:baseVersionId",
    {
      schema: {
        params: {
          type: "object",
          required: ["companyId", "baseVersionId"],
          additionalProperties: false,
          properties: {
            companyId: { type: "string", format: "uuid" },
            baseVersionId: { type: "string", format: "uuid" },
          },
        },
        body: {
          type: "object",
          required: ["title"],
          additionalProperties: false,
          properties: createBody.properties,
        },
      },
      preHandler,
    },
    controller.createFromBase,
  );

  fastify.get(
    "/org-structure/versions/:versionId",
    { schema: { params: versionIdParams }, preHandler },
    controller.get,
  );

  fastify.get(
    "/org-structure/versions/:versionId/content",
    { schema: { params: versionIdParams }, preHandler },
    controller.getContent,
  );

  fastify.get(
    "/org-structure/versions/:versionId/status-history",
    { schema: { params: versionIdParams }, preHandler },
    controller.statusHistory,
  );

  fastify.post(
    "/org-structure/versions/:versionId/approve",
    {
      schema: {
        params: versionIdParams,
        body: {
          type: "object",
          required: ["effectiveFrom"],
          additionalProperties: false,
          properties: {
            effectiveFrom: { type: "string", format: "date" },
            resolutionReference: {
              anyOf: [{ type: "string", maxLength: 200 }, { type: "null" }],
            },
            approvalNote: {
              anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }],
            },
          },
        },
      },
      preHandler,
    },
    controller.approve,
  );

  fastify.post(
    "/org-structure/versions/:versionId/return-for-correction",
    {
      schema: {
        params: versionIdParams,
        body: {
          type: "object",
          required: ["correctionReason"],
          additionalProperties: false,
          properties: {
            correctionReason: { type: "string", minLength: 1, maxLength: 5000 },
          },
        },
      },
      preHandler,
    },
    controller.returnForCorrection,
  );

  fastify.get(
    "/org-structure/versions/:versionId/publish-preflight",
    { schema: { params: versionIdParams }, preHandler },
    controller.publishPreflight,
  );

  fastify.post(
    "/org-structure/versions/:versionId/publish",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.publish,
  );

  fastify.get(
    "/org-structure/versions/:versionId/activate-preflight",
    { schema: { params: versionIdParams }, preHandler },
    controller.activatePreflight,
  );

  fastify.post(
    "/org-structure/versions/:versionId/activate",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.activateOperational,
  );

  fastify.post(
    "/org-structure/versions/:versionId/activate/reapply",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: false } },
      preHandler,
    },
    controller.reapplyOperational,
  );

  fastify.get(
    "/org-structure/operational-activation-history",
    { schema: { params: companyParams }, preHandler },
    controller.operationalActivationHistory,
  );

  fastify.get(
    "/org-structure/versions/:versionId/restore-preview",
    { schema: { params: versionIdParams }, preHandler },
    controller.restorePreview,
  );

  const entityIdParams = {
    type: "object",
    required: ["companyId", "versionId", "entityId"],
    additionalProperties: false,
    properties: {
      companyId: { type: "string", format: "uuid" },
      versionId: { type: "string", format: "uuid" },
      entityId: { type: "string", format: "uuid" },
    },
  };

  fastify.get(
    "/org-structure/versions/:versionId/draft/validation",
    {
      schema: {
        params: versionIdParams,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            effectiveFrom: { type: "string", format: "date" },
          },
        },
      },
      preHandler,
    },
    draftController.draftValidation,
  );

  fastify.get(
    "/org-structure/versions/:versionId/draft/content",
    { schema: { params: versionIdParams }, preHandler },
    draftController.draftContent,
  );

  fastify.patch(
    "/org-structure/versions/:versionId/meta",
    {
      schema: {
        params: versionIdParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string", minLength: 1, maxLength: 200 },
            description: { anyOf: [{ type: "string", maxLength: 5000 }, { type: "null" }] },
          },
        },
      },
      preHandler,
    },
    draftController.patchMeta,
  );

  fastify.delete(
    "/org-structure/versions/:versionId",
    { schema: { params: versionIdParams }, preHandler },
    draftController.removeVersion,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/departments",
    {
      schema: {
        params: versionIdParams,
        body: { type: "object", additionalProperties: true },
      },
      preHandler,
    },
    draftController.createDepartment,
  );

  fastify.patch(
    "/org-structure/versions/:versionId/draft/departments/:entityId",
    {
      schema: { params: entityIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.updateDepartment,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/departments/:entityId",
    { schema: { params: entityIdParams }, preHandler },
    draftController.deleteDepartment,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/departments/:entityId/reparent",
    {
      schema: {
        params: entityIdParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            parentEntityId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
          },
        },
      },
      preHandler,
    },
    draftController.reparentDepartment,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/positions",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createPosition,
  );

  fastify.patch(
    "/org-structure/versions/:versionId/draft/positions/:entityId",
    {
      schema: { params: entityIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.updatePosition,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/positions/:entityId",
    { schema: { params: entityIdParams }, preHandler },
    draftController.deletePosition,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/positions/:entityId/move-department",
    {
      schema: {
        params: entityIdParams,
        body: {
          type: "object",
          additionalProperties: false,
          properties: {
            departmentEntityId: { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] },
          },
        },
      },
      preHandler,
    },
    draftController.movePosition,
  );

  fastify.put(
    "/org-structure/versions/:versionId/draft/position-relations",
    {
      schema: {
        params: versionIdParams,
        body: {
          type: "object",
          required: ["relations"],
          additionalProperties: false,
          properties: {
            relations: { type: "array" },
          },
        },
      },
      preHandler,
    },
    draftController.replacePositionRelations,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/job-families",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createJobFamily,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/job-levels",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createJobLevel,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/org-levels",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createOrgLevel,
  );

  fastify.patch(
    "/org-structure/versions/:versionId/draft/org-levels/:entityId",
    {
      schema: { params: entityIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.updateOrgLevel,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/org-levels/:entityId",
    { schema: { params: entityIdParams }, preHandler },
    draftController.deleteOrgLevel,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/jobs",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createJob,
  );

  fastify.patch(
    "/org-structure/versions/:versionId/draft/jobs/:entityId",
    {
      schema: { params: entityIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.updateJob,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/job-families/:entityId",
    { schema: { params: entityIdParams }, preHandler },
    draftController.deleteJobFamily,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/job-levels/:entityId",
    { schema: { params: entityIdParams }, preHandler },
    draftController.deleteJobLevel,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/jobs/:entityId",
    { schema: { params: entityIdParams }, preHandler },
    draftController.deleteJob,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/position-job-links",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.upsertPositionJobLink,
  );

  fastify.delete(
    "/org-structure/versions/:versionId/draft/position-job-links",
    {
      schema: { params: versionIdParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.deletePositionJobLink,
  );

  fastify.get(
    "/org-structure/versions/:versionId/draft/employees/:employeeId/assignments",
    { schema: { params: versionEmployeeParams }, preHandler },
    draftController.listEmployeeAssignments,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/employees/:employeeId/placement",
    {
      schema: { params: versionEmployeeParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.applyEmployeePlacement,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/employees/:employeeId/position-assignments",
    {
      schema: { params: versionEmployeeParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createPositionAssignment,
  );

  fastify.patch(
    "/org-structure/versions/:versionId/draft/employee-position-assignments/:assignmentRowId",
    {
      schema: {
        params: draftPositionAssignmentParams,
        body: { type: "object", additionalProperties: true },
      },
      preHandler,
    },
    draftController.patchPositionAssignment,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/employee-position-assignments/:assignmentRowId/end",
    {
      schema: {
        params: draftPositionAssignmentParams,
        body: { type: "object", additionalProperties: true },
      },
      preHandler,
    },
    draftController.endPositionAssignment,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/employees/:employeeId/job-assignments",
    {
      schema: { params: versionEmployeeParams, body: { type: "object", additionalProperties: true } },
      preHandler,
    },
    draftController.createJobAssignment,
  );

  fastify.post(
    "/org-structure/versions/:versionId/draft/employees/:employeeId/job-assignments/:assignmentRowId/change",
    {
      schema: {
        params: draftJobChangeParams,
        body: { type: "object", additionalProperties: true },
      },
      preHandler,
    },
    draftController.changeJobAssignment,
  );

}