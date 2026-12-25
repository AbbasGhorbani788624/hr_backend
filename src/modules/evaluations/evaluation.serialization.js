const personName = (person) =>
  person ? `${person.firstName ?? ""} ${person.lastName ?? ""}`.trim() : null;

export const mapCycle = (row) => ({
  id: row.id,
  companyId: row.companyId,
  cycleNumber: row.cycleNumber,
  name: row.name,
  description: row.description,
  purpose: row.purpose,
  status: row.status,
  startDate: row.startDate,
  endDate: row.endDate,
  initialEndsAt: row.initialEndsAt,
  duringEndsAt: row.duringEndsAt,
  finalEndsAt: row.finalEndsAt,
  activatedAt: row.activatedAt,
  completedAt: row.completedAt,
  cancelledAt: row.cancelledAt,
  formTemplateByRelationship:
    row.formTemplateByRelationship && typeof row.formTemplateByRelationship === "object"
      ? row.formTemplateByRelationship
      : undefined,
  enabledRelationships: Array.isArray(row.enabledRelationships)
    ? row.enabledRelationships
    : undefined,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  assignmentCount: row._count?.assignments ?? undefined,
});

export const mapAssignment = (row) => ({
  id: row.id,
  companyId: row.companyId,
  cycleId: row.cycleId,
  relationship: row.relationship,
  status: row.status,
  closeReason: row.closeReason,
  closeReasonDetail: row.closeReasonDetail,
  closedAt: row.closedAt,
  cycleParticipantId: row.cycleParticipantId,
  evaluateeEmployeeId: row.evaluateeEmployeeId,
  evaluatorEmployeeId: row.evaluatorEmployeeId,
  evaluatorExternalContactId: row.evaluatorExternalContactId,
  orgSnapshot: row.orgSnapshot,
  currentPhase: row.currentPhase,
  goalsWorkflowStatus: row.goalsWorkflowStatus,
  goalsSubmittedForAgreementAt: row.goalsSubmittedForAgreementAt,
  evaluatorGoalsApprovedAt: row.evaluatorGoalsApprovedAt,
  evaluatorGoalsApprovedByUserId: row.evaluatorGoalsApprovedByUserId,
  companyAdminGoalsApprovedAt: row.companyAdminGoalsApprovedAt,
  companyAdminGoalsApprovedByUserId: row.companyAdminGoalsApprovedByUserId,
  evaluateeGoalsApprovedAt: row.evaluateeGoalsApprovedAt,
  evaluateeGoalsApprovedByUserId: row.evaluateeGoalsApprovedByUserId,
  evaluateeGoalsApprovalNote: row.evaluateeGoalsApprovalNote,
  evaluateeGoalsRejectedAt: row.evaluateeGoalsRejectedAt,
  evaluateeGoalsRejectionReason: row.evaluateeGoalsRejectionReason,
  goalsLockedAt: row.goalsLockedAt,
  goalsLockRevisionFingerprint: row.goalsLockRevisionFingerprint,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  evaluatee: row.evaluatee
    ? {
        id: row.evaluatee.id,
        employeeCode: row.evaluatee.employeeCode,
        name: personName(row.evaluatee.person),
      }
    : undefined,
  evaluatorEmployee: row.evaluatorEmployee
    ? {
        id: row.evaluatorEmployee.id,
        employeeCode: row.evaluatorEmployee.employeeCode,
        name: personName(row.evaluatorEmployee.person),
      }
    : undefined,
  evaluatorExternal: row.evaluatorExternal
    ? {
        id: row.evaluatorExternal.id,
        displayName: row.evaluatorExternal.displayName,
        email: row.evaluatorExternal.email,
      }
    : undefined,
  phases: row.phases?.map((p) => ({
    id: p.id,
    phase: p.phase,
    status: p.status,
    opensAt: p.opensAt,
    closesAt: p.closesAt,
    closedAt: p.closedAt,
  })),
  cycle: row.cycle ? mapCycle(row.cycle) : undefined,
  finalFormSnapshot: row.formSnapshots?.find((s) => s.kind === "FINAL_EVALUATION")
    ? mapFormSnapshot(row.formSnapshots.find((s) => s.kind === "FINAL_EVALUATION"))
    : row.finalFormSnapshot ?? undefined,
});

export const mapFormQuestion = (q) => ({
  id: q.id,
  sortOrder: q.sortOrder,
  questionType: q.questionType,
  prompt: q.prompt,
  required: q.required,
  config: q.config ?? {},
});

export const mapFormTemplate = (row) => ({
  id: row.id,
  companyId: row.companyId,
  relationship: row.relationship,
  title: row.title,
  status: row.status,
  version: row.version,
  sourceTemplateId: row.sourceTemplateId ?? null,
  sourceTemplate: row.sourceTemplate
    ? {
        id: row.sourceTemplate.id,
        title: row.sourceTemplate.title,
        version: row.sourceTemplate.version,
      }
    : null,
  publishedAt: row.publishedAt,
  createdById: row.createdById,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  questionCount: row._count?.questions ?? row.questions?.length,
  questions: row.questions?.map(mapFormQuestion),
});

export const mapEvidence = (row) => ({
  id: row.id,
  assignmentId: row.assignmentId,
  source: row.source,
  category: row.category,
  title: row.title,
  description: row.description,
  fileId: row.fileId,
  authorEmployeeId: row.authorEmployeeId,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  file: row.file
    ? {
        id: row.file.id,
        fileName: row.file.fileName,
        mimeType: row.file.mimeType,
        fileSize: row.file.fileSize?.toString?.() ?? row.file.fileSize,
      }
    : undefined,
});

export const mapFinalFormResponse = (row) => ({
  id: row.id,
  assignmentId: row.assignmentId,
  status: row.status,
  responses: row.responses ?? {},
  submittedAt: row.submittedAt,
  submittedByEmployeeId: row.submittedByEmployeeId ?? undefined,
  submittedByExternalContactId: row.submittedByExternalContactId ?? undefined,
  formSnapshotId: row.formSnapshotId,
  aiRunId: row.aiRunId,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  formSchema: row.formSnapshot?.schema ?? undefined,
  formSnapshotKind: row.formSnapshot?.kind ?? undefined,
  formSource: row.formSnapshot?.formSource ?? undefined,
  aiRun: row.aiRun ?? undefined,
});

export const mapSelfAssessment = (row) => ({
  id: row.id,
  assignmentId: row.assignmentId,
  status: row.status,
  responses: row.responses ?? {},
  submittedAt: row.submittedAt,
  formSnapshotId: row.formSnapshotId,
  aiRunId: row.aiRunId,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  formSchema: row.formSnapshot?.schema ?? undefined,
  formSnapshotKind: row.formSnapshot?.kind ?? undefined,
  aiRun: row.aiRun ?? undefined,
});

export const mapEvaluationGoal = (row) => ({
  id: row.id,
  assignmentId: row.assignmentId,
  sortOrder: row.sortOrder,
  title: row.title,
  successCriteria: row.successCriteria,
  ratingScale: row.ratingScale,
  status: row.status,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  revisions: row.revisions?.map((rev) => ({
    id: rev.id,
    revisionNo: rev.revisionNo,
    source: rev.source,
    aiRunId: rev.aiRunId,
    snapshot: rev.snapshot,
    createdAt: rev.createdAt,
  })),
});

export const mapAgentReport = (row) => ({
  id: row.id,
  assignmentId: row.assignmentId,
  aiRunId: row.aiRunId,
  agentKind: row.agentKind,
  report: row.report,
  createdAt: row.createdAt,
  aiRun: row.aiRun
    ? {
        id: row.aiRun.id,
        status: row.aiRun.status,
        kind: row.aiRun.kind,
        error: row.aiRun.error ?? undefined,
      }
    : undefined,
});

export const mapEvaluationResult = (row) => ({
  id: row.id,
  assignmentId: row.assignmentId,
  status: row.status,
  draftSnapshot: row.draftSnapshot ?? undefined,
  publishedSnapshot: row.publishedSnapshot ?? undefined,
  publishedAt: row.publishedAt,
  publishedById: row.publishedById ?? undefined,
  synthesisAiRunId: row.synthesisAiRunId ?? undefined,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
  synthesisAiRun: row.synthesisAiRun ?? undefined,
});

export const mapFormSnapshot = (row) =>
  row
    ? {
        id: row.id,
        assignmentId: row.assignmentId,
        kind: row.kind,
        formSource: row.formSource,
        templateId: row.templateId,
        templateVersion: row.templateVersion,
        schema: row.schema,
        createdAt: row.createdAt,
      }
    : null;