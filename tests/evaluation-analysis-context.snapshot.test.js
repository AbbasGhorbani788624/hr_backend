import assert from "node:assert/strict";
import test from "node:test";
import { buildEvaluationAnalysisInputSnapshot } from "../src/modules/evaluations/evaluation-analysis-context.service.js";

test("rebuilds each analysis answer from its question in the assignment snapshot", async () => {
  const queryAssignments = [];
  const snapshotQuestions = [
    {
      id: "question-rating",
      sortOrder: 2,
      questionType: "RATING_SCALE",
      prompt: "نسخهٔ Snapshot از سؤال",
      required: false,
      config: { min: 1, max: 7, minLabel: "کم", maxLabel: "زیاد" },
    },
    {
      id: "question-text",
      sortOrder: 1,
      questionType: "TEXT",
      prompt: "توضیح",
      required: true,
      config: {},
    },
  ];
  const prisma = {
    evaluationAssignment: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, {
          id: "assignment-1",
          companyId: "company-1",
        });
        return {
          id: "assignment-1",
          companyId: "company-1",
          relationship: "PEER",
          evaluateeEmployeeId: "employee-1",
          evaluatorEmployeeId: "employee-2",
          evaluatorExternalContactId: null,
          orgSnapshot: {},
          cycle: { id: "cycle-1", name: "سالانه", cycleNumber: 1 },
        };
      },
    },
    evaluationGoal: {
      findMany: async ({ where }) => {
        queryAssignments.push(where.assignmentId);
        return [];
      },
    },
    evaluationSelfAssessment: {
      findFirst: async ({ where }) => {
        queryAssignments.push(where.assignmentId);
        return null;
      },
    },
    evaluationFormResponse: {
      findFirst: async ({ where }) => {
        queryAssignments.push(where.assignmentId);
        return {
          submittedAt: new Date("2026-01-01T00:00:00Z"),
          responses: {
            "question-rating": 6,
            "question-text": "پاسخ مربوط به همین سؤال",
          },
          formSnapshot: {
            kind: "FINAL_EVALUATION",
            formSource: "ADMIN_DEFINED",
            schema: {
              questions: snapshotQuestions,
            },
          },
        };
      },
    },
    evaluationInteraction: {
      findMany: async ({ where }) => {
        queryAssignments.push(where.assignmentId);
        return [];
      },
    },
    evaluationEvidence: {
      findMany: async ({ where }) => {
        queryAssignments.push(where.assignmentId);
        return [];
      },
    },
  };

  const input = await buildEvaluationAnalysisInputSnapshot(prisma, {
    companyId: "company-1",
    assignmentId: "assignment-1",
  });

  assert.deepEqual(
    input.finalForm.questions.map((question) => ({
      questionId: question.questionId,
      text: question.text,
      order: question.order,
      answer: question.answer,
      ratingScale: question.ratingScale,
    })),
    [
      {
        questionId: "question-text",
        text: "توضیح",
        order: 1,
        answer: "پاسخ مربوط به همین سؤال",
        ratingScale: null,
      },
      {
        questionId: "question-rating",
        text: "نسخهٔ Snapshot از سؤال",
        order: 2,
        answer: {
          score: 6,
          label: "6",
          description: null,
        },
        ratingScale: {
          min: 1,
          max: 7,
          minLabel: "کم",
          maxLabel: "زیاد",
        },
      },
    ],
  );
  assert.equal(input.finalForm.schemaQuestionCount, 2);
  assert.deepEqual(queryAssignments, Array(5).fill("assignment-1"));
});

test("includes self-assessment when status is ANALYZED with analysis output", async () => {
  const analysis = {
    summary: "خلاصه",
    strengths: ["نقطه قوت"],
    growthAreas: ["رشد"],
    goalAlignmentNotes: "هم‌راستایی",
  };
  const prisma = {
    evaluationAssignment: {
      findFirst: async () => ({
        id: "assignment-1",
        companyId: "company-1",
        relationship: "PEER",
        evaluateeEmployeeId: "employee-1",
        evaluatorEmployeeId: "employee-2",
        evaluatorExternalContactId: null,
        orgSnapshot: {},
        cycle: { id: "cycle-1", name: "سالانه", cycleNumber: 1 },
      }),
    },
    evaluationGoal: { findMany: async () => [] },
    evaluationSelfAssessment: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where.status, { in: ["SUBMITTED", "ANALYZED"] });
        return {
          status: "ANALYZED",
          submittedAt: new Date("2026-01-02T00:00:00Z"),
          analysisOutput: analysis,
          submittedResponsesSnapshot: { "goal-g1": 4 },
          responses: { "goal-g1": 4 },
          formSnapshot: {
            schema: {
              sections: [{ id: "goal-g1", title: "هدف", options: [] }],
            },
          },
        };
      },
    },
    evaluationFormResponse: {
      findFirst: async () => ({
        submittedAt: new Date("2026-03-01T00:00:00Z"),
        responses: { "q1": "ok" },
        formSnapshot: {
          kind: "FINAL_EVALUATION",
          formSource: "ADMIN_DEFINED",
          schema: {
            questions: [
              {
                id: "q1",
                sortOrder: 1,
                questionType: "TEXT",
                prompt: "سؤال",
                required: true,
                config: {},
              },
            ],
          },
        },
      }),
    },
    evaluationInteraction: { findMany: async () => [] },
    evaluationEvidence: { findMany: async () => [] },
  };

  const input = await buildEvaluationAnalysisInputSnapshot(prisma, {
    companyId: "company-1",
    assignmentId: "assignment-1",
  });

  assert.equal(input.relationship, "PEER");
  assert.equal(input.selfAssessment?.status, "ANALYZED");
  assert.deepEqual(input.selfAssessment?.analysis, analysis);
  assert.ok(input.selfAssessment?.responses);
});
