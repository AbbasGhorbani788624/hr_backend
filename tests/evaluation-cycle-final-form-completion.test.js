import assert from "node:assert/strict";
import test from "node:test";
import { submitFinalForm } from "../src/modules/evaluations/evaluation-final-form.service.js";
import { submitFinalFormForExternalContext } from "../src/modules/evaluations/evaluation-external-final-form.service.js";

const createSubmissionState = () => {
  const assignment = {
    id: "assignment-1",
    companyId: "company-1",
    cycleId: "cycle-1",
    status: "ACTIVE",
    currentPhase: "FINAL",
    relationship: "TOP_DOWN",
    evaluateeEmployeeId: "employee-1",
    evaluatorEmployeeId: "employee-2",
    phases: [
      {
        phase: "FINAL",
        status: "OPEN",
        closesAt: new Date(Date.now() + 60_000),
      },
    ],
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
      schema: {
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
      },
    },
    aiRun: null,
  };
  const events = [];
  let phaseUpdates = 0;
  const tx = {
    evaluationFormResponse: {
      update: async ({ data }) => {
        events.push("form");
        return { ...row, ...data, formSnapshot: row.formSnapshot };
      },
    },
    evaluationAssignment: {
      updateMany: async ({ where, data }) => {
        events.push("assignment");
        assert.deepEqual(where, {
          id: assignment.id,
          companyId: assignment.companyId,
          status: "ACTIVE",
          currentPhase: "FINAL",
        });
        assignment.status = data.status;
        return { count: 1 };
      },
    },
    evaluationAssignmentPhase: {
      updateMany: async () => {
        phaseUpdates += 1;
        return { count: 1 };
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
    evaluationCycle: {
      updateMany: async ({ where, data }) => {
        events.push("cycle");
        assert.equal(where.id, assignment.cycleId);
        assert.equal(where.companyId, assignment.companyId);
        assert.equal(where.status, "ACTIVE");
        assert.equal(data.status, "COMPLETED");
        return { count: 1 };
      },
    },
    user: {
      findUnique: async () => ({
        person: { employee: { id: assignment.evaluateeEmployeeId, companyId: "company-1" } },
      }),
    },
    $transaction: async (callback) => callback(tx),
  };
  const context = {
    assignment,
    externalContact: { id: "external-contact-1" },
    grant: { id: "grant-1" },
  };

  return {
    assignment,
    events,
    phaseUpdates: () => phaseUpdates,
    prisma,
    context,
  };
};

test("internal final submission completes its assignment and checks its cycle", async () => {
  const state = createSubmissionState();

  const result = await submitFinalForm(state.prisma, {
    companyId: "company-1",
    assignmentId: "assignment-1",
    userId: "user-1",
    responses: { "question-1": "تکمیل شد" },
  });

  assert.equal(result.status, "SUBMITTED");
  assert.equal(state.assignment.status, "COMPLETED");
  assert.deepEqual(state.events, ["form", "assignment", "audit", "cycle"]);
  assert.equal(state.phaseUpdates(), 0);
});

test("external final submission completes its assignment and checks its cycle", async () => {
  const state = createSubmissionState();

  const result = await submitFinalFormForExternalContext(state.prisma, {
    context: state.context,
    responses: { "question-1": "تکمیل شد" },
  });

  assert.equal(result.finalForm.status, "SUBMITTED");
  assert.equal(state.assignment.status, "COMPLETED");
  assert.deepEqual(state.events, ["form", "assignment", "audit", "cycle"]);
  assert.equal(state.phaseUpdates(), 0);
});
