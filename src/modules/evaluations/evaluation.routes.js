import requireEvaluationTenantGate from "../../middleware/evaluationTenantGate.js";
import requireCompanyAdmin from "../../middleware/companyAdmin.js";
import * as evaluationController from "./evaluation.controller.js";
import {
  assignmentIdParamsSchema,
  companyIdParamsSchema,
  createCycleBodySchema,
  createFormTemplateBodySchema,
  listFormTemplatesQuerySchema,
  pickFormTemplatesQuerySchema,
  createEvidenceBodySchema,
  createInteractionBodySchema,
  cycleIdParamsSchema,
  cycleParticipantIdParamsSchema,
  cycleEvaluateeParamsSchema,
  evidenceIdParamsSchema,
  replaceFormTemplateQuestionsBodySchema,
  generateSelfAssessmentBodySchema,
  assignmentAiMessagesQuerySchema,
  postAssignmentAiMessageBodySchema,
  generateFinalFormBodySchema,
  finalFormResponsesBodySchema,
  replaceGoalsBodySchema,
  rejectGoalsBodySchema,
  approveGoalsBodySchema,
  participantAssignmentParamsSchema,
  selfAssessmentResponsesBodySchema,
  submitSelfAssessmentBodySchema,
  submitFinalFormBodySchema,
  issueExternalAccessBodySchema,
  runAnalysisBodySchema,
  syncFinalAnalysisChatBodySchema,
  suggestGoalsBodySchema,
  previewParticipantsBodySchema,
  eligibleEvaluatorsQuerySchema,
  syncParticipantsBodySchema,
  templateIdParamsSchema,
  updateAssignmentBodySchema,
  updateCycleBodySchema,
  updateEvidenceBodySchema,
  updateFormTemplateBodySchema,
  generateDevelopmentActionsBodySchema,
  patchDevelopmentActionDatesBodySchema,
  patchDevelopmentActionProgressBodySchema,
  listDevelopmentPlanActionCatalogQuerySchema,
  developmentActionIdParamsSchema,
  participationAdminGoalHistoryQuerySchema,
  stoppedAssignmentsQuerySchema,
} from "./evaluation.validation.js";

const evaluationRoutes = async (fastify) => {
  const tenantAuth = [fastify.authenticate, requireEvaluationTenantGate];
  const companyAdminAuth = [...tenantAuth, requireCompanyAdmin];

  fastify.get(
    "/evaluation/participation-assignments",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOf: { type: "string", format: "date-time" },
          },
        },
      },
      preHandler: tenantAuth,
    },
    evaluationController.listMyParticipationAssignments,
  );

  fastify.get(
    "/evaluation/participation-workbench",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOf: { type: "string", format: "date-time" },
          },
        },
      },
      preHandler: tenantAuth,
    },
    evaluationController.getMyParticipationWorkbench,
  );

  fastify.get(
    "/evaluation/participation-admin-goal-approvals",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            asOf: { type: "string", format: "date-time" },
          },
        },
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.getParticipationAdminGoalApprovalsHandler,
  );

  fastify.get(
    "/evaluation/participation-admin-goal-approval-history",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: participationAdminGoalHistoryQuerySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.getParticipationAdminGoalApprovalHistoryHandler,
  );

  fastify.get(
    "/evaluation/stopped-assignments",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: stoppedAssignmentsQuerySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.listStoppedEvaluationAssignmentsHandler,
  );

  fastify.get(
    "/evaluation-cycles/:cycleId/assignment-overview",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getCycleAssignmentOverviewHandler,
  );

  fastify.get(
    "/evaluation/health",
    {
      schema: { params: companyIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getHealth,
  );

  fastify.post(
    "/evaluation-cycles",
    {
      schema: { params: companyIdParamsSchema, body: createCycleBodySchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.createCycle,
  );

  fastify.get(
    "/evaluation-cycles",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            status: {
              type: "string",
              enum: ["DRAFT", "ACTIVE", "COMPLETED"],
            },
            search: { type: "string", minLength: 1 },
          },
        },
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.listCycles,
  );

  fastify.get(
    "/evaluation-cycles/:cycleId",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getCycle,
  );

  fastify.get(
    "/evaluation-cycles/:cycleId/participants",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.listCycleParticipants,
  );

  fastify.get(
    "/evaluation-cycle-participants/:participantId",
    {
      schema: { params: cycleParticipantIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getCycleParticipant,
  );

  const participantGoalsRoutes = [
    [
      "get",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals/agreement-status",
      evaluationController.getParticipantAssignmentGoalsAgreementStatus,
    ],
    [
      "get",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals",
      evaluationController.listParticipantAssignmentGoals,
    ],
    [
      "post",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals/suggest-ai",
      evaluationController.suggestParticipantAssignmentGoalsAi,
      suggestGoalsBodySchema,
    ],
    [
      "put",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals",
      evaluationController.replaceParticipantAssignmentGoals,
      replaceGoalsBodySchema,
    ],
    [
      "post",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals/submit-for-agreement",
      evaluationController.submitParticipantAssignmentGoalsAgreement,
    ],
    [
      "post",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals/approve",
      evaluationController.approveParticipantAssignmentGoals,
      approveGoalsBodySchema,
    ],
    [
      "post",
      "/evaluation-cycle-participants/:participantId/assignments/:assignmentId/goals/reject",
      evaluationController.rejectParticipantAssignmentGoals,
      rejectGoalsBodySchema,
    ],
  ];

  for (const entry of participantGoalsRoutes) {
    const [method, path, handler, bodySchema] = entry;
    fastify[method](path, {
      schema: {
        params: participantAssignmentParamsSchema,
        ...(bodySchema ? { body: bodySchema } : {}),
      },
      preHandler: tenantAuth,
    }, handler);
  }

  fastify.get(
    "/evaluation-cycles/:cycleId/participants/by-evaluatee/:evaluateeEmployeeId",
    {
      schema: { params: cycleEvaluateeParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getCycleParticipantByEvaluatee,
  );

  fastify.patch(
    "/evaluation-cycles/:cycleId",
    {
      schema: { params: cycleIdParamsSchema, body: updateCycleBodySchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.patchCycle,
  );

  fastify.delete(
    "/evaluation-cycles/:cycleId",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.deleteCycle,
  );

  fastify.get(
    "/evaluation-cycles/:cycleId/activation-readiness",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getCycleActivationReadiness,
  );

  fastify.post(
    "/evaluation-cycles/:cycleId/activate",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.activateCycle,
  );

  fastify.get(
    "/evaluation/company-admins",
    {
      schema: { params: companyIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.listEvaluationCompanyAdmins,
  );

  fastify.get(
    "/evaluation/eligible-evaluators",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: eligibleEvaluatorsQuerySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.listEligibleEvaluators,
  );

  fastify.post(
    "/evaluation-participants/preview",
    {
      schema: {
        params: companyIdParamsSchema,
        body: previewParticipantsBodySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.previewCompanyParticipants,
  );

  fastify.post(
    "/evaluation-cycles/:cycleId/participants/preview",
    {
      schema: {
        params: cycleIdParamsSchema,
        body: previewParticipantsBodySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.previewParticipants,
  );

  fastify.post(
    "/evaluation-cycles/:cycleId/participants",
    {
      schema: { params: cycleIdParamsSchema, body: syncParticipantsBodySchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.syncParticipants,
  );

  fastify.get(
    "/evaluation-cycles/:cycleId/assignments",
    {
      schema: { params: cycleIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.listAssignments,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/interactions",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.listAssignmentInteractions,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/interactions",
    {
      schema: { params: assignmentIdParamsSchema, body: createInteractionBodySchema },
      preHandler: tenantAuth,
    },
    evaluationController.createAssignmentInteraction,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/evidence",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.listAssignmentEvidence,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/evidence",
    {
      schema: { params: assignmentIdParamsSchema, body: createEvidenceBodySchema },
      preHandler: tenantAuth,
    },
    evaluationController.createAssignmentEvidence,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId/evidence/:evidenceId",
    {
      schema: {
        params: evidenceIdParamsSchema,
        body: updateEvidenceBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.patchAssignmentEvidence,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/goals/agreement-status",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentGoalsAgreementStatus,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/goals",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.listAssignmentGoals,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/goals/suggest-ai",
    {
      schema: { params: assignmentIdParamsSchema, body: suggestGoalsBodySchema },
      preHandler: tenantAuth,
    },
    evaluationController.suggestAssignmentGoalsAi,
  );

  fastify.put(
    "/evaluation-assignments/:assignmentId/goals",
    {
      schema: { params: assignmentIdParamsSchema, body: replaceGoalsBodySchema },
      preHandler: tenantAuth,
    },
    evaluationController.replaceAssignmentGoals,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/goals/submit-for-agreement",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.submitAssignmentGoalsAgreement,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/self-assessment",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentSelfAssessment,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/self-assessment/generate",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: generateSelfAssessmentBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.generateAssignmentSelfAssessment,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId/self-assessment/responses",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: selfAssessmentResponsesBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.patchAssignmentSelfAssessmentResponses,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/self-assessment/submit",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: submitSelfAssessmentBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.submitAssignmentSelfAssessment,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/self-assessment/session",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: generateSelfAssessmentBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.startAssignmentSelfAssessmentSession,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/self-assessment/retry-analysis",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.retryAssignmentSelfAssessmentAnalysis,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/ai-conversation",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentAiConversation,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/ai-conversation/messages",
    {
      schema: {
        params: assignmentIdParamsSchema,
        querystring: assignmentAiMessagesQuerySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.listAssignmentAiConversationMessages,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/ai-conversation/messages",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: postAssignmentAiMessageBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.createAssignmentAiConversationMessage,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/final-form",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentFinalForm,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/final-form/generate",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: generateFinalFormBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.generateAssignmentFinalForm,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/final-form/bootstrap",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.bootstrapAssignmentFinalForm,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/final-form/prepare",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.prepareAssignmentFinalFormForEvaluator,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId/final-form/responses",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: finalFormResponsesBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.patchAssignmentFinalFormResponses,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/final-form/sync-analysis-chat",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: syncFinalAnalysisChatBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.syncAssignmentFinalAnalysisChat,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/final-form/submit",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: submitFinalFormBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.submitAssignmentFinalForm,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/analysis/run",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: runAnalysisBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.runAssignmentAnalysis,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/analysis",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentAnalysis,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/result",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentEvaluationResult,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/result/publish",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.publishAssignmentEvaluationResult,
  );

  fastify.get(
    "/evaluation/development-plans",
    {
      schema: { params: companyIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.listDevelopmentPlanSummaries,
  );

  fastify.get(
    "/evaluation/development-plan-actions",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: listDevelopmentPlanActionCatalogQuerySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.listDevelopmentPlanActionCatalog,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId/development-plan",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignmentDevelopmentPlan,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/development-plan/request",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.requestAssignmentDevelopmentPlan,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/development-plan/request-actions",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.requestAssignmentDevelopmentPlanActions,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/development-plan/generate-actions",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: generateDevelopmentActionsBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.generateAssignmentDevelopmentActions,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId/development-plan/action-dates",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: patchDevelopmentActionDatesBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.patchAssignmentDevelopmentActionDates,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/development-plan/confirm",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.confirmAssignmentDevelopmentPlan,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId/development-plan/actions/:actionId/progress",
    {
      schema: {
        params: developmentActionIdParamsSchema,
        body: patchDevelopmentActionProgressBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.patchAssignmentDevelopmentActionProgress,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/external-access",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: issueExternalAccessBodySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.issueAssignmentExternalAccess,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/external-access/revoke",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.revokeAssignmentExternalAccess,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/goals/approve",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: approveGoalsBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.approveAssignmentGoals,
  );

  fastify.post(
    "/evaluation-assignments/:assignmentId/goals/reject",
    {
      schema: {
        params: assignmentIdParamsSchema,
        body: rejectGoalsBodySchema,
      },
      preHandler: tenantAuth,
    },
    evaluationController.rejectAssignmentGoals,
  );

  fastify.get(
    "/evaluation-assignments/:assignmentId",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: tenantAuth,
    },
    evaluationController.getAssignment,
  );

  fastify.patch(
    "/evaluation-assignments/:assignmentId",
    {
      schema: { params: assignmentIdParamsSchema, body: updateAssignmentBodySchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.patchAssignment,
  );

  fastify.delete(
    "/evaluation-assignments/:assignmentId",
    {
      schema: { params: assignmentIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.deleteAssignment,
  );

  fastify.get(
    "/evaluation-form-templates",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: listFormTemplatesQuerySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.listFormTemplates,
  );

  fastify.get(
    "/evaluation-form-templates/picker",
    {
      schema: {
        params: companyIdParamsSchema,
        querystring: pickFormTemplatesQuerySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.pickFormTemplates,
  );

  fastify.get(
    "/evaluation-form-templates/published-summary",
    {
      schema: { params: companyIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getPublishedFormTemplatesSummary,
  );

  fastify.post(
    "/evaluation-form-templates",
    {
      schema: { params: companyIdParamsSchema, body: createFormTemplateBodySchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.createFormTemplate,
  );

  fastify.get(
    "/evaluation-form-templates/:templateId/usage",
    {
      schema: { params: templateIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getFormTemplateUsage,
  );

  fastify.get(
    "/evaluation-form-templates/:templateId",
    {
      schema: { params: templateIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.getFormTemplate,
  );

  fastify.patch(
    "/evaluation-form-templates/:templateId",
    {
      schema: { params: templateIdParamsSchema, body: updateFormTemplateBodySchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.patchFormTemplate,
  );

  fastify.delete(
    "/evaluation-form-templates/:templateId",
    {
      schema: { params: templateIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.deleteFormTemplate,
  );

  fastify.put(
    "/evaluation-form-templates/:templateId/questions",
    {
      schema: {
        params: templateIdParamsSchema,
        body: replaceFormTemplateQuestionsBodySchema,
      },
      preHandler: companyAdminAuth,
    },
    evaluationController.putFormTemplateQuestions,
  );

  fastify.post(
    "/evaluation-form-templates/:templateId/publish",
    {
      schema: { params: templateIdParamsSchema },
      preHandler: companyAdminAuth,
    },
    evaluationController.publishFormTemplate,
  );

};

export default evaluationRoutes;