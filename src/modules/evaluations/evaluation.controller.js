import { createError } from "../../errors/error.js";
import { getEvaluationModuleHealth } from "./evaluation.service.js";
import * as cycleService from "./evaluation-cycle.service.js";
import * as assignmentService from "./evaluation-assignment.service.js";
import * as cycleParticipantService from "./evaluation-cycle-participant.service.js";
import { listCompanyAdminEmployees } from "./evaluation-company-admins.service.js";
import { listEligibleEvaluators as fetchEligibleEvaluators } from "./evaluation-eligible-evaluators.service.js";
import * as formTemplateService from "./evaluation-form-template.service.js";
import * as goalService from "./evaluation-goal.service.js";
import { getAssignmentGoalAgreementStatus } from "./evaluation-goal-status.service.js";
import { listParticipationAssignments } from "./evaluation-participation-list.service.js";
import { getParticipationWorkbench } from "./evaluation-participation-workbench.service.js";
import { getParticipationAdminGoalApprovals } from "./evaluation-participation-admin-approvals.service.js";
import { getParticipationAdminGoalApprovalHistory } from "./evaluation-participation-admin-approval-history.service.js";
import { getCycleAssignmentOverview } from "./evaluation-cycle-assignment-overview.service.js";
import { listStoppedEvaluationAssignments } from "./evaluation-stopped-assignments.service.js";
import * as interactionService from "./evaluation-interaction.service.js";
import * as evidenceService from "./evaluation-evidence.service.js";
import * as selfAssessmentService from "./evaluation-self-assessment.service.js";
import {
  getAssignmentAiConversationBundle,
  listAssignmentAiMessages,
  postAssignmentAiMessage,
} from "./evaluation-assignment-ai-message.service.js";
import {
  canEvaluatorViewSubmittedSelfAssessment,
  mapSelfAssessmentForApi,
} from "./evaluation-self-assessment-display.js";
import { loadLastSelfAssessmentFormGenerationForApi } from "./evaluation-self-assessment-form-generation-status.service.js";
import * as finalFormService from "./evaluation-final-form.service.js";
import { bootstrapFinalFormForAssignment } from "./evaluation-final-bootstrap.service.js";
import {
  logEvaluationFinalFormIo,
  previewText,
  summarizeAiMessageExchange,
  summarizeFinalFormDto,
} from "./evaluation-final-form-io.debug.js";
import {
  issueExternalAccessGrant,
  revokeExternalAccessGrants,
} from "./evaluation-external-access-grant.service.js";
import {
  ensureFinalEvaluationAnalysisChatDelivered,
  getAssignmentAnalysisStatus,
  listAssignmentAgentReports,
  retryFinalEvaluationAnalysisAndChat,
  runAssignmentAnalysisPipeline,
} from "./evaluation-analysis-orchestrator.service.js";
import {
  getEvaluationResultForAssignment,
  mapEvaluationResultForViewer,
  publishEvaluationResult,
} from "./evaluation-result.service.js";
import {
  assertCanPublishEvaluationResult,
  assertCanReadEvaluationAnalysis,
  assertCanReadEvaluationResult,
} from "./evaluation-result.authorization.js";
import * as developmentPlanService from "./evaluation-development-plan.service.js";
import {
  assertCanReadAssignmentGoals,
  assertCanReadSelfAssessment,
  assertCanReadFinalForm,
  assertActorIsAssignmentEvaluator,
  loadAssignmentForParticipation,
} from "./evaluation-participation.authorization.js";
import { assertAssignmentBelongsToCycleParticipant } from "./evaluation-participant-assignment.scope.js";

const withParticipantScopedAssignmentParams = async (request) => {
  const { companyId, participantId, assignmentId } = request.params;
  await assertAssignmentBelongsToCycleParticipant(request.server.prisma, {
    companyId,
    participantId,
    assignmentId,
  });
  request.params = { companyId, assignmentId };
};
import { assertAssignmentFinalPhaseOpen } from "./evaluation-final-phase.js";
import {
  assertCanReadAssignment,
  assertEvaluationAssignmentsRead,
  assertEvaluationAssignmentsWrite,
  assertEvaluationCyclesRead,
  assertEvaluationCyclesWrite,
  assertEvaluationTemplatesRead,
  assertEvaluationTemplatesWrite,
  canViewAssignmentAdminFormSnapshot,
} from "./evaluation.authorization.js";

export const getHealth = async (request, reply) => {
  const payload = await getEvaluationModuleHealth();
  return reply.send({
    success: true,
    data: {
      companyId: request.params.companyId,
      ...payload,
      implementationPhase: 9,
    },
  });
};

export const createCycle = async (request, reply) => {
  await assertEvaluationCyclesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.createEvaluationCycle(request.server.prisma, {
    companyId: request.params.companyId,
    body: request.body,
    userId: request.auth.userId,
  });
  return reply.code(201).send({ success: true, data });
};

export const listCycles = async (request, reply) => {
  await assertEvaluationCyclesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.listEvaluationCycles(request.server.prisma, {
    companyId: request.params.companyId,
    status: request.query?.status,
    search: request.query?.search,
  });
  return reply.send({ success: true, data });
};

export const getCycle = async (request, reply) => {
  await assertEvaluationCyclesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.getEvaluationCycle(request.server.prisma, {
    companyId: request.params.companyId,
    cycleId: request.params.cycleId,
  });
  return reply.send({ success: true, data });
};

export const listCycleParticipants = async (request, reply) => {
  await assertEvaluationCyclesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleParticipantService.listCycleParticipants(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      cycleId: request.params.cycleId,
    },
  );
  return reply.send({ success: true, data });
};

export const getCycleParticipant = async (request, reply) => {
  const { companyId, participantId } = request.params;
  await assertEvaluationCyclesRead(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const data = await cycleParticipantService.getCycleParticipantById(
    request.server.prisma,
    { companyId, participantId },
  );
  return reply.send({ success: true, data });
};

export const getCycleParticipantByEvaluatee = async (request, reply) => {
  const { companyId, cycleId, evaluateeEmployeeId } = request.params;
  await assertEvaluationCyclesRead(
    request.server.prisma,
    request.auth.userId,
    companyId,
  );
  const data = await cycleParticipantService.getCycleParticipantForEvaluatee(
    request.server.prisma,
    { companyId, cycleId, evaluateeEmployeeId },
  );
  return reply.send({ success: true, data });
};

export const patchCycle = async (request, reply) => {
  await assertEvaluationCyclesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.updateEvaluationCycle(request.server.prisma, {
    companyId: request.params.companyId,
    cycleId: request.params.cycleId,
    body: request.body,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const deleteCycle = async (request, reply) => {
  await assertEvaluationCyclesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.deleteEvaluationCycle(request.server.prisma, {
    companyId: request.params.companyId,
    cycleId: request.params.cycleId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const getCycleActivationReadiness = async (request, reply) => {
  await assertEvaluationCyclesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.getCycleActivationReadiness(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      cycleId: request.params.cycleId,
    },
  );
  return reply.send({ success: true, data });
};

export const activateCycle = async (request, reply) => {
  await assertEvaluationCyclesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await cycleService.activateEvaluationCycle(request.server.prisma, {
    companyId: request.params.companyId,
    cycleId: request.params.cycleId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const syncParticipants = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await assignmentService.syncCycleParticipants(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      cycleId: request.params.cycleId,
      payload: request.body,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const previewParticipants = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await assignmentService.previewCycleParticipants(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      cycleId: request.params.cycleId,
      payload: request.body,
    },
  );
  return reply.send({ success: true, data });
};

export const listEvaluationCompanyAdmins = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await listCompanyAdminEmployees(
    request.server.prisma,
    request.params.companyId,
  );
  return reply.send({ success: true, data });
};

export const listEligibleEvaluators = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const query = request.query ?? {};
  const page = query.page ?? 1;
  const limit = query.limit ?? 50;
  const asOfDate = new Date(query.startDate);
  const result = await fetchEligibleEvaluators(request.server.prisma, {
    companyId: request.params.companyId,
    evaluateeEmployeeId: query.evaluateeEmployeeId,
    relationship: query.relationship,
    search: query.search ?? "",
    page,
    limit,
    asOfDate,
    departmentIds: query.departmentIds ?? [],
    currentEvaluatorId: query.currentEvaluatorId ?? null,
    topDownAllEvaluatedByUnitManager:
      query.topDownAllEvaluatedByUnitManager === true ||
      query.topDownAllEvaluatedByUnitManager === "true",
  });
  return reply.send({
    success: true,
    data: result.data,
    pagination: result.pagination,
  });
};

export const previewCompanyParticipants = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await assignmentService.previewCycleParticipants(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      cycleId: null,
      payload: request.body,
    },
  );
  return reply.send({ success: true, data });
};

export const deleteAssignment = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await assignmentService.deleteAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const listAssignments = async (request, reply) => {
  await assertEvaluationAssignmentsRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await assignmentService.listAssignmentsForCycle(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      cycleId: request.params.cycleId,
    },
  );
  return reply.send({ success: true, data });
};

export const getAssignment = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const raw = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!raw) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadAssignment(prisma, request.auth.userId, companyId, raw);
  const includeFinalFormSnapshot = await canViewAssignmentAdminFormSnapshot(
    prisma,
    request.auth.userId,
    companyId,
  );
  const data = await assignmentService.getAssignmentById(prisma, {
    companyId,
    assignmentId,
    includeFinalFormSnapshot,
  });
  return reply.send({ success: true, data });
};

export const patchAssignment = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await assignmentService.updateAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    patch: request.body,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const listFormTemplates = async (request, reply) => {
  await assertEvaluationTemplatesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.listFormTemplates(request.server.prisma, {
    companyId: request.params.companyId,
    relationship: request.query?.relationship,
    status: request.query?.status,
    q: request.query?.q,
    page: request.query?.page,
    pageSize: request.query?.pageSize,
  });
  return reply.send({ success: true, data });
};

export const pickFormTemplates = async (request, reply) => {
  await assertEvaluationTemplatesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.pickPublishedFormTemplates(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      q: request.query?.q,
      limit: request.query?.limit,
    },
  );
  return reply.send({ success: true, data });
};

export const getPublishedFormTemplatesSummary = async (request, reply) => {
  await assertEvaluationTemplatesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.listPublishedTemplatesSummary(
    request.server.prisma,
    request.params.companyId,
  );
  return reply.send({ success: true, data });
};

export const createFormTemplate = async (request, reply) => {
  await assertEvaluationTemplatesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.createFormTemplate(request.server.prisma, {
    companyId: request.params.companyId,
    body: request.body,
    userId: request.auth.userId,
  });
  return reply.code(201).send({ success: true, data });
};

export const getFormTemplateUsage = async (request, reply) => {
  await assertEvaluationTemplatesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.getFormTemplateUsage(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      templateId: request.params.templateId,
    },
  );
  return reply.send({ success: true, data });
};

export const getFormTemplate = async (request, reply) => {
  await assertEvaluationTemplatesRead(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.getFormTemplate(request.server.prisma, {
    companyId: request.params.companyId,
    templateId: request.params.templateId,
  });
  return reply.send({ success: true, data });
};

export const patchFormTemplate = async (request, reply) => {
  await assertEvaluationTemplatesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.updateFormTemplateDraft(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      templateId: request.params.templateId,
      body: request.body,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const deleteFormTemplate = async (request, reply) => {
  await assertEvaluationTemplatesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.deleteDraftFormTemplate(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      templateId: request.params.templateId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const putFormTemplateQuestions = async (request, reply) => {
  await assertEvaluationTemplatesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.replaceFormTemplateQuestions(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      templateId: request.params.templateId,
      questionsInput: request.body.questions,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const publishFormTemplate = async (request, reply) => {
  await assertEvaluationTemplatesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await formTemplateService.publishFormTemplate(request.server.prisma, {
    companyId: request.params.companyId,
    templateId: request.params.templateId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const listAssignmentGoals = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadAssignmentGoals(prisma, request.auth.userId, companyId, assignment);
  const data = await goalService.listAssignmentGoals(prisma, { companyId, assignmentId });
  return reply.send({ success: true, data });
};

export const getAssignmentGoalsAgreementStatus = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadAssignmentGoals(prisma, request.auth.userId, companyId, assignment);
  const data = await getAssignmentGoalAgreementStatus(prisma, {
    companyId,
    assignmentId,
  });
  return reply.send({ success: true, data });
};

export const suggestAssignmentGoalsAi = async (request, reply) => {
  const data = await goalService.suggestGoalsForAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    userPrompt: request.body?.userPrompt,
    goalCount: request.body?.goalCount,
  });
  return reply.code(201).send({ success: true, data });
};

export const replaceAssignmentGoals = async (request, reply) => {
  const data = await goalService.replaceDraftGoalsForAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    goalsInput: request.body.goals,
  });
  return reply.send({ success: true, data });
};

export const submitAssignmentGoalsAgreement = async (request, reply) => {
  const data = await goalService.submitAssignmentGoalsForAgreement(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const approveAssignmentGoals = async (request, reply) => {
  const rawNote = request.body?.note;
  const note =
    typeof rawNote === "string" && rawNote.trim() ? rawNote.trim() : undefined;
  const data = await goalService.approveAssignmentGoals(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    evaluateeApprovalNote: note,
  });
  return reply.send({ success: true, data });
};

export const rejectAssignmentGoals = async (request, reply) => {
  const data = await goalService.rejectAssignmentGoals(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    reason: request.body?.reason,
  });
  return reply.send({ success: true, data });
};

export const listParticipantAssignmentGoals = async (request, reply) => {
  await withParticipantScopedAssignmentParams(request);
  return listAssignmentGoals(request, reply);
};

export const getParticipantAssignmentGoalsAgreementStatus = async (
  request,
  reply,
) => {
  await withParticipantScopedAssignmentParams(request);
  return getAssignmentGoalsAgreementStatus(request, reply);
};

export const suggestParticipantAssignmentGoalsAi = async (request, reply) => {
  await withParticipantScopedAssignmentParams(request);
  return suggestAssignmentGoalsAi(request, reply);
};

export const replaceParticipantAssignmentGoals = async (request, reply) => {
  await withParticipantScopedAssignmentParams(request);
  return replaceAssignmentGoals(request, reply);
};

export const submitParticipantAssignmentGoalsAgreement = async (
  request,
  reply,
) => {
  await withParticipantScopedAssignmentParams(request);
  return submitAssignmentGoalsAgreement(request, reply);
};

export const approveParticipantAssignmentGoals = async (request, reply) => {
  await withParticipantScopedAssignmentParams(request);
  return approveAssignmentGoals(request, reply);
};

export const rejectParticipantAssignmentGoals = async (request, reply) => {
  await withParticipantScopedAssignmentParams(request);
  return rejectAssignmentGoals(request, reply);
};

export const listMyParticipationAssignments = async (request, reply) => {
  const data = await listParticipationAssignments(request.server.prisma, {
    companyId: request.params.companyId,
    userId: request.auth.userId,
    now: request.query?.asOf ? new Date(request.query.asOf) : new Date(),
  });
  return reply.send({ success: true, data });
};

export const getMyParticipationWorkbench = async (request, reply) => {
  const data = await getParticipationWorkbench(request.server.prisma, {
    companyId: request.params.companyId,
    userId: request.auth.userId,
    now: request.query?.asOf ? new Date(request.query.asOf) : new Date(),
  });
  return reply.send({ success: true, data });
};

export const getParticipationAdminGoalApprovalsHandler = async (
  request,
  reply,
) => {
  const data = await getParticipationAdminGoalApprovals(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      userId: request.auth.userId,
      now: request.query?.asOf ? new Date(request.query.asOf) : new Date(),
    },
  );
  return reply.send({ success: true, data });
};

export const getParticipationAdminGoalApprovalHistoryHandler = async (
  request,
  reply,
) => {
  const data = await getParticipationAdminGoalApprovalHistory(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      userId: request.auth.userId,
      search: request.query?.search,
      page: request.query?.page,
      pageSize: request.query?.pageSize,
    },
  );
  return reply.send({ success: true, data });
};

export const listStoppedEvaluationAssignmentsHandler = async (request, reply) => {
  const data = await listStoppedEvaluationAssignments(request.server.prisma, {
    companyId: request.params.companyId,
    userId: request.auth.userId,
    cycleId: request.query?.cycleId,
    page: request.query?.page,
    pageSize: request.query?.pageSize,
  });
  return reply.send({ success: true, message: "لیست ارزیابی‌های متوقف‌شده", data });
};

export const getCycleAssignmentOverviewHandler = async (request, reply) => {
  const data = await getCycleAssignmentOverview(request.server.prisma, {
    companyId: request.params.companyId,
    cycleId: request.params.cycleId,
  });
  return reply.send({ success: true, data });
};

export const getAssignmentSelfAssessment = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  const { role } = await assertCanReadSelfAssessment(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
  );
  const row = await selfAssessmentService.getSelfAssessmentForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (!row) {
    const lastFormGeneration =
      role === "evaluator"
        ? undefined
        : await loadLastSelfAssessmentFormGenerationForApi(prisma, {
            companyId,
            assignmentId,
          });
    return reply.send({
      success: true,
      data: {
        displayStatus: "NOT_STARTED",
        ...(lastFormGeneration ? { lastFormGeneration } : {}),
      },
    });
  }

  if (
    role === "evaluator" &&
    row.status === "DRAFT" &&
    !row.formSnapshot &&
    !row.formSnapshotId
  ) {
    throw createError(
      "خودارزیابی هنوز در حال تکمیل است",
      403,
      "SELF_ASSESSMENT_IN_PROGRESS",
    );
  }
  if (
    role === "evaluator" &&
    row.status !== "DRAFT" &&
    !canEvaluatorViewSubmittedSelfAssessment(row)
  ) {
    throw createError(
      "خودارزیابی هنوز ارسال نشده است",
      403,
      "SELF_ASSESSMENT_NOT_SUBMITTED",
    );
  }

  const apiRole =
    role === "admin" ? "admin" : role === "evaluator" ? "evaluator" : "evaluatee";
  const data = mapSelfAssessmentForApi(row, { role: apiRole });
  return reply.send({ success: true, data });
};

export const startAssignmentSelfAssessmentSession = async (request, reply) => {
  const data = await selfAssessmentService.startSelfAssessmentSession(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      userPrompt: request.body?.userPrompt,
    },
  );
  return reply.code(201).send({ success: true, data });
};

export const retryAssignmentSelfAssessmentAnalysis = async (request, reply) => {
  const data = await selfAssessmentService.retrySelfAssessmentAnalysis(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const generateAssignmentSelfAssessment = async (request, reply) => {
  const data = await selfAssessmentService.generateSelfAssessmentForm(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      userPrompt: request.body?.userPrompt,
    },
  );
  return reply.code(201).send({ success: true, data });
};

export const getAssignmentAiConversation = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadSelfAssessment(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
  );
  const data = await getAssignmentAiConversationBundle(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const listAssignmentAiConversationMessages = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadSelfAssessment(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
  );
  const data = await listAssignmentAiMessages(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
    limit: request.query?.limit,
    cursor: request.query?.cursor,
    before: request.query?.before,
  });
  return reply.send({ success: true, data });
};

export const createAssignmentAiConversationMessage = async (request, reply) => {
  const prisma = request.server.prisma;
  const env = request.server.config ?? process.env;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  logEvaluationFinalFormIo(
    "POST /ai-conversation/messages request",
    {
      companyId,
      assignmentId,
      relationship: assignment.relationship,
      currentPhase: assignment.currentPhase,
      body: {
        contentPreview: previewText(request.body?.content, 400),
        contentLength: String(request.body?.content ?? "").length,
        retryHumanMessageId: request.body?.retryHumanMessageId ?? null,
        replyToAiMessageId: request.body?.replyToAiMessageId ?? null,
      },
    },
    env,
  );
  const data = await postAssignmentAiMessage(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
    content: request.body.content,
    goalChatContext: request.body.goalChatContext,
    retryHumanMessageId: request.body.retryHumanMessageId,
    replyToAiMessageId: request.body.replyToAiMessageId,
    env,
    fetchImpl: globalThis.fetch,
  });
  logEvaluationFinalFormIo(
    "POST /ai-conversation/messages response",
    {
      companyId,
      assignmentId,
      exchange: summarizeAiMessageExchange(data),
    },
    env,
  );
  return reply.code(201).send({ success: true, data });
};

export const patchAssignmentSelfAssessmentResponses = async (request, reply) => {
  const data = await selfAssessmentService.updateSelfAssessmentResponses(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      responses: request.body.responses,
    },
  );
  return reply.send({ success: true, data });
};

export const submitAssignmentSelfAssessment = async (request, reply) => {
  const data = await selfAssessmentService.submitSelfAssessment(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      responses: request.body?.responses,
    },
  );
  return reply.send({ success: true, data });
};

export const getAssignmentFinalForm = async (request, reply) => {
  const prisma = request.server.prisma;
  const env = request.server.config ?? process.env;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadFinalForm(prisma, request.auth.userId, companyId, assignment);
  const data = await finalFormService.getFinalFormForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  logEvaluationFinalFormIo(
    "GET /final-form response",
    {
      companyId,
      assignmentId,
      relationship: assignment.relationship,
      currentPhase: assignment.currentPhase,
      data: summarizeFinalFormDto(data),
    },
    env,
  );
  return reply.send({ success: true, data: data ?? null });
};

export const generateAssignmentFinalForm = async (request, reply) => {
  const data = await finalFormService.generateTopDownFinalForm(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    userPrompt: request.body?.userPrompt,
  });
  return reply.code(201).send({ success: true, data });
};

export const patchAssignmentFinalFormResponses = async (request, reply) => {
  const data = await finalFormService.updateFinalFormResponses(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    responses: request.body.responses,
  });
  return reply.send({ success: true, data });
};

export const submitAssignmentFinalForm = async (request, reply) => {
  const data = await finalFormService.submitFinalForm(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    responses: request.body?.responses,
  });
  return reply.send({ success: true, data });
};

export const syncAssignmentFinalAnalysisChat = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }

  if (request.body?.forceRetry === true) {
    await assertCanPublishEvaluationResult(
      prisma,
      request.auth.userId,
      companyId,
      assignment,
    );
    const data = await retryFinalEvaluationAnalysisAndChat(prisma, {
      companyId,
      assignmentId,
      userId: request.auth.userId,
    });
    return reply.send({ success: true, data });
  }

  const data = await ensureFinalEvaluationAnalysisChatDelivered(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const runAssignmentAnalysis = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadEvaluationAnalysis(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
  );
  const data = await runAssignmentAnalysisPipeline(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
    forceRetry: request.body?.forceRetry === true,
  });
  return reply.send({ success: true, data });
};

export const getAssignmentAnalysis = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanReadEvaluationAnalysis(prisma, request.auth.userId, companyId, assignment);
  const [status, reports] = await Promise.all([
    getAssignmentAnalysisStatus(prisma, { companyId, assignmentId }),
    listAssignmentAgentReports(prisma, { companyId, assignmentId }),
  ]);
  return reply.send({ success: true, data: { ...status, reports } });
};

export const getAssignmentEvaluationResult = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  const result = await getEvaluationResultForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  const { view } = await assertCanReadEvaluationResult(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
    result,
  );
  if (!result) {
    return reply.send({ success: true, data: null });
  }
  return reply.send({
    success: true,
    data: mapEvaluationResultForViewer(result, view),
  });
};

export const publishAssignmentEvaluationResult = async (request, reply) => {
  const prisma = request.server.prisma;
  const { companyId, assignmentId } = request.params;
  const assignment = await prisma.evaluationAssignment.findFirst({
    where: { id: assignmentId, companyId },
  });
  if (!assignment) {
    throw createError("تخصیص ارزیابی یافت نشد", 404, "EVALUATION_ASSIGNMENT_NOT_FOUND");
  }
  await assertCanPublishEvaluationResult(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
  );
  const data = await publishEvaluationResult(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const issueAssignmentExternalAccess = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await issueExternalAccessGrant(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    expiresAt: request.body?.expiresAt,
    revokeExisting: request.body?.revokeExisting !== false,
  });
  return reply.code(201).send({ success: true, data });
};

export const revokeAssignmentExternalAccess = async (request, reply) => {
  await assertEvaluationAssignmentsWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await revokeExternalAccessGrants(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
  });
  return reply.send({ success: true, data });
};

export const bootstrapAssignmentFinalForm = async (request, reply) => {
  await assertEvaluationCyclesWrite(
    request.server.prisma,
    request.auth.userId,
    request.params.companyId,
  );
  const data = await bootstrapFinalFormForAssignment(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
  });
  if (data?.skipped && data?.reason === "MISSING_FINAL_SNAPSHOT") {
    throw createError(
      "قالب فرم این روش در دوره تنظیم یا منتشر نشده است",
      422,
      "MISSING_FINAL_SNAPSHOT",
    );
  }
  return reply.send({ success: true, data });
};

/** Internal evaluator: load admin template snapshot into a draft final form (non–TOP_DOWN). */
export const prepareAssignmentFinalFormForEvaluator = async (request, reply) => {
  const prisma = request.server.prisma;
  const env = request.server.config ?? process.env;
  const { companyId, assignmentId } = request.params;
  logEvaluationFinalFormIo(
    "POST /final-form/prepare request",
    { companyId, assignmentId },
    env,
  );
  const assignment = await loadAssignmentForParticipation(prisma, {
    companyId,
    assignmentId,
  });
  assertAssignmentFinalPhaseOpen(assignment);
  if (assignment.relationship === "TOP_DOWN") {
    throw createError(
      "برای ارزیابی توسط مدیر فرم از گفتگوی پایان دوره تولید می‌شود",
      422,
      "FINAL_FORM_PREPARE_NOT_TOP_DOWN",
    );
  }
  if (assignment.evaluatorExternalContactId && !assignment.evaluatorEmployeeId) {
    throw createError(
      "ارزیاب خارجی از لینک دعوت فرم را تکمیل می‌کند",
      403,
      "EXTERNAL_ACCESS_REQUIRED",
    );
  }
  await assertActorIsAssignmentEvaluator(
    prisma,
    request.auth.userId,
    companyId,
    assignment,
  );
  const boot = await bootstrapFinalFormForAssignment(prisma, {
    companyId,
    assignmentId,
    userId: request.auth.userId,
  });
  logEvaluationFinalFormIo(
    "POST /final-form/prepare bootstrap",
    {
      companyId,
      assignmentId,
      relationship: assignment.relationship,
      bootstrap: boot,
    },
    env,
  );
  const data = await finalFormService.getFinalFormForAssignment(prisma, {
    companyId,
    assignmentId,
  });
  if (!data) {
    logEvaluationFinalFormIo(
      "POST /final-form/prepare response (missing form)",
      { companyId, assignmentId, bootstrap: boot },
      env,
    );
    throw createError(
      "فرم نهایی این تخصیص هنوز از قالب دوره آماده نشده است",
      404,
      "FINAL_FORM_NOT_FOUND",
    );
  }
  logEvaluationFinalFormIo(
    "POST /final-form/prepare response",
    {
      companyId,
      assignmentId,
      data: summarizeFinalFormDto(data),
    },
    env,
  );
  return reply.send({ success: true, data });
};

export const listAssignmentInteractions = async (request, reply) => {
  const data = await interactionService.listInteractionsForAssignment(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const createAssignmentInteraction = async (request, reply) => {
  const data = await interactionService.createInteraction(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    rawContent: request.body.rawContent,
  });
  return reply.code(201).send({ success: true, data });
};

export const listAssignmentEvidence = async (request, reply) => {
  const data = await evidenceService.listEvidenceForAssignment(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const createAssignmentEvidence = async (request, reply) => {
  const data = await evidenceService.createEvidence(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    userId: request.auth.userId,
    payload: request.body,
  });
  return reply.code(201).send({ success: true, data });
};

export const patchAssignmentEvidence = async (request, reply) => {
  const data = await evidenceService.updateEvidence(request.server.prisma, {
    companyId: request.params.companyId,
    assignmentId: request.params.assignmentId,
    evidenceId: request.params.evidenceId,
    userId: request.auth.userId,
    payload: request.body,
  });
  return reply.send({ success: true, data });
};

export const listDevelopmentPlanSummaries = async (request, reply) => {
  const data = await developmentPlanService.listDevelopmentPlanSummaries(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const listDevelopmentPlanActionCatalog = async (request, reply) => {
  const data = await developmentPlanService.listDevelopmentPlanActionCatalog(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      userId: request.auth.userId,
      q: request.query?.q,
      planStatus: request.query?.planStatus,
      page: request.query?.page,
      pageSize: request.query?.pageSize,
    },
  );
  return reply.send({ success: true, data });
};

export const getAssignmentDevelopmentPlan = async (request, reply) => {
  const data = await developmentPlanService.getDevelopmentPlanForAssignment(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const requestAssignmentDevelopmentPlan = async (request, reply) => {
  const data = await developmentPlanService.requestDevelopmentPlanForAssignment(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      env: request.server.config,
      fetchImpl: globalThis.fetch,
    },
  );
  return reply.send({ success: true, data });
};

export const requestAssignmentDevelopmentPlanActions = async (request, reply) => {
  const data =
    await developmentPlanService.requestDevelopmentPlanActionsForAssignment(
      request.server.prisma,
      {
        companyId: request.params.companyId,
        assignmentId: request.params.assignmentId,
        userId: request.auth.userId,
      },
    );
  return reply.send({ success: true, data });
};

export const generateAssignmentDevelopmentActions = async (request, reply) => {
  const data = await developmentPlanService.generateActionsForDevelopmentPlan(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      contextNotes: request.body?.contextNotes,
      horizon: request.body?.horizon,
      env: request.server.config,
      fetchImpl: globalThis.fetch,
    },
  );
  return reply.send({ success: true, data });
};

export const patchAssignmentDevelopmentActionDates = async (request, reply) => {
  const data = await developmentPlanService.updateDevelopmentActionDates(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
      updates: request.body?.updates ?? [],
    },
  );
  return reply.send({ success: true, data });
};

export const confirmAssignmentDevelopmentPlan = async (request, reply) => {
  const data = await developmentPlanService.confirmDevelopmentPlan(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      userId: request.auth.userId,
    },
  );
  return reply.send({ success: true, data });
};

export const patchAssignmentDevelopmentActionProgress = async (request, reply) => {
  const data = await developmentPlanService.updateDevelopmentActionProgress(
    request.server.prisma,
    {
      companyId: request.params.companyId,
      assignmentId: request.params.assignmentId,
      actionId: request.params.actionId,
      userId: request.auth.userId,
      progressPercent: request.body?.progressPercent,
    },
  );
  return reply.send({ success: true, data });
};
