import assert from "node:assert/strict";
import test from "node:test";
import { submitFinalForm } from "../src/modules/evaluations/evaluation-final-form.service.js";
import { submitFinalFormForExternalContext } from "../src/modules/evaluations/evaluation-external-final-form.service.js";

const createSubmissionState = ({ relationship = "TOP_DOWN" } = {}) => {
  const assignment = {
    id: "assignment-1",
    companyId: "company-1",
    cycleId: "cycle-1",
    status: "ACTIVE",
    currentPhase: "FINAL",
    relationship,
    evaluateeEmployeeId: "employee-1",
    evaluatorEmployeeId: relationship === "EXTERNAL_CUSTOMER" ? null : "employee-2",
    evaluatorExternalContactId:
      relationship === "EXTERNAL_CUSTOMER" ? "external-contact-1" : null,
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
  const tx = {
    evaluationFormResponse: {
      update: async ({ data }) => {
        events.push("form");
        return { ...row, ...data, formSnapshot: row.formSnapshot };
      },
    },
    evaluationAssignment: {
      updateMany: async () => {
        events.push("assignment");
        assignment.status = "COMPLETED";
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
    evaluationResult: {
      findFirst: async () => null,
    },
    user: {
      findUnique: async () => ({
        person: {
          employee: {
            id: assignment.evaluatorEmployeeId ?? assignment.evaluateeEmployeeId,
            companyId: "company-1",
          },
        },
      }),
    },
    userCompanyRole: {
      findFirst: async () => null,
    },
    $transaction: async (callback) => callback(tx),
  };
  const context = {
    assignment,
    externalContact: { id: "external-contact-1" },
    grant: { id: "grant-1", createdById: "admin-user-1" },
  };

  return {
    assignment,
    events,
    prisma,
    context,
  };
};

test("internal final submission does not synchronously complete assignment", async () => {
  const state = createSubmissionState({ relationship: "TOP_DOWN" });

  const result = await submitFinalForm(state.prisma, {
    companyId: "company-1",
    assignmentId: "assignment-1",
    userId: "user-1",
    responses: { "question-1": "تکمیل شد" },
  });

  assert.equal(result.status, "SUBMITTED");
  assert.equal(state.assignment.status, "ACTIVE");
  assert.deepEqual(state.events, ["form", "audit"]);
});

test("external final submission does not synchronously complete assignment", async () => {
  const state = createSubmissionState({ relationship: "EXTERNAL_CUSTOMER" });

  const result = await submitFinalFormForExternalContext(state.prisma, {
    context: state.context,
    responses: { "question-1": "تکمیل شد" },
  });

  assert.equal(result.finalForm.status, "SUBMITTED");
  assert.equal(state.assignment.status, "ACTIVE");
  assert.deepEqual(state.events, ["form", "audit"]);
});