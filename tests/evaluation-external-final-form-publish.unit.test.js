import assert from "node:assert/strict";
import { test } from "node:test";
import {
  resolveExternalFinalAnalysisPipelineUserId,
  submitFinalFormForExternalContext,
} from "../src/modules/evaluations/evaluation-external-final-form.service.js";
import { assertCanReadEvaluationResult } from "../src/modules/evaluations/evaluation-result.authorization.js";
import { mapEvaluationResultForViewer } from "../src/modules/evaluations/evaluation-result.service.js";

const finalQuestionSchema = {
  questions: [
    {
      id: "question-1",
      sortOrder: 1,
      questionType: "TEXT",
      prompt: "نظر",
      required: true,
      config: {},
    },
  ],
};

const createExternalSubmitState = (overrides = {}) => {
  const assignment = {
    id: "assignment-1",
    companyId: "company-1",
    cycleId: "cycle-1",
    status: "ACTIVE",
    currentPhase: "FINAL",
    relationship: "EXTERNAL_CUSTOMER",
    evaluateeEmployeeId: "employee-1",
    evaluatorEmployeeId: null,
    evaluatorExternalContactId: "external-contact-1",
    phases: [
      {
        phase: "FINAL",
        status: "OPEN",
        closesAt: new Date(Date.now() + 60_000),
      },
    ],
    ...overrides.assignment,
  };
  const row = {
    id: "response-1",
    assignmentId: assignment.id,
    status: "DRAFT",
    responses: {},
    submittedAt: null,
    submittedByEmployeeId: null,
    submittedByExternalContactId: null,
    formSnapshotId: "snapshot-1",
    formSnapshot: {
      id: "snapshot-1",
      assignmentId: assignment.id,
      kind: "FINAL_EVALUATION",
      schema: finalQuestionSchema,
    },
    aiRun: null,
  };
  const events = [];
  let assignmentUpdateAttempted = false;
  const tx = {
    evaluationFormResponse: {
      update: async ({ data }) => {
        events.push("form");
        return { ...row, ...data, formSnapshot: row.formSnapshot };
      },
    },
    evaluationAssignment: {
      updateMany: async () => {
        assignmentUpdateAttempted = true;
        throw new Error("assignment must not be completed on external submit");
      },
    },
    auditLog: {
      create: async () => {
        events.push("audit");
        return {};
      },
    },
  };
  const prisma = {
    evaluationAssignment: {
      findFirst: async () => assignment,
    },
    evaluationFormResponse: {
      findFirst: async () => row,
    },
    evaluationResult: {
      findFirst: async () => null,
    },
    userCompanyRole: {
      findFirst: async () => null,
    },
    $transaction: async (callback) => callback(tx),
    ...overrides.prisma,
  };
  const context = {
    assignment,
    externalContact: { id: "external-contact-1" },
    grant: { id: "grant-1", createdById: "admin-user-1", ...overrides.grant },
  };
  return {
    assignment,
    context,
    events,
    prisma,
    getAssignmentUpdateAttempted: () => assignmentUpdateAttempted,
  };
};

test("resolveExternalFinalAnalysisPipelineUserId prefers grant.createdById", async () => {
  const userId = await resolveExternalFinalAnalysisPipelineUserId(
    {
      userCompanyRole: { findFirst: async () => null },
    },
    { grant: { createdById: "issuer-1" }, companyId: "c1" },
  );
  assert.equal(userId, "issuer-1");
});

test("resolveExternalFinalAnalysisPipelineUserId falls back to company admin", async () => {
  const userId = await resolveExternalFinalAnalysisPipelineUserId(
    {
      userCompanyRole: {
        findFirst: async () => ({ userId: "fallback-admin" }),
      },
    },
    { grant: {}, companyId: "c1" },
  );
  assert.equal(userId, "fallback-admin");
});

test("external final submit keeps assignment ACTIVE and does not complete early", async () => {
  const state = createExternalSubmitState();
  const result = await submitFinalFormForExternalContext(state.prisma, {
    context: state.context,
    responses: { "question-1": "ارزیابی خارجی" },
  });

  assert.equal(result.finalForm.status, "SUBMITTED");
  assert.equal(state.assignment.status, "ACTIVE");
  assert.equal(state.getAssignmentUpdateAttempted(), false);
  assert.deepEqual(state.events, ["form", "audit"]);
});

test("evaluatee cannot read unpublished result (viewer filter)", async () => {
  const assignment = {
    evaluateeEmployeeId: "ev1",
    evaluatorEmployeeId: null,
  };
  const result = {
    status: "DRAFT",
    publishedSnapshot: null,
    draftSnapshot: { synthesis: { report: { executiveSummary: "secret" } } },
  };
  const { view } = await assertCanReadEvaluationResult(
    {
      user: {
        findUnique: async () => ({
          person: { employee: { id: "ev1", companyId: "c1" } },
        }),
      },
      userCompanyRole: { findFirst: async () => null },
    },
    "u-evaluatee",
    "c1",
    assignment,
    result,
  );
  assert.equal(view, "pending");
  assert.equal(mapEvaluationResultForViewer(result, view), null);
});

test("evaluatee receives published snapshot only after publish", async () => {
  const assignment = {
    evaluateeEmployeeId: "ev1",
    evaluatorEmployeeId: null,
  };
  const result = {
    id: "r1",
    assignmentId: "a1",
    status: "PUBLISHED",
    publishedAt: new Date().toISOString(),
    publishedSnapshot: {
      version: 1,
      title: "نتیجه",
      executiveSummary: "خلاصه",
      strengths: [],
      developmentAreas: [],
      goalAlignmentNarrative: "",
      overallNarrative: "",
      reviewHighlights: {},
    },
    draftSnapshot: { synthesis: { report: { executiveSummary: "secret" } } },
  };
  const { view } = await assertCanReadEvaluationResult(
    {
      user: {
        findUnique: async () => ({
          person: { employee: { id: "ev1", companyId: "c1" } },
        }),
      },
      userCompanyRole: { findFirst: async () => null },
    },
    "u-evaluatee",
    "c1",
    assignment,
    result,
  );
  assert.equal(view, "published");
  const visible = mapEvaluationResultForViewer(result, view);
  assert.equal(visible?.status, "PUBLISHED");
  assert.equal(visible?.publishedSnapshot?.executiveSummary, "خلاصه");
  assert.equal(visible?.draftSnapshot, undefined);
});