import assert from "node:assert/strict";
import test from "node:test";
import { buildFrozenFormSchemaFromTemplate } from "../src/modules/evaluations/evaluation-form-snapshot.service.js";
import { buildGoalAlignedSelfAssessmentSchema } from "../src/modules/evaluations/evaluation-self-assessment-goal-form.service.js";
import { buildSynthesisUserPayload } from "../src/modules/evaluations/evaluation-synthesis-user-payload.service.js";

const scale = {
  levels: [
    { score: 1, label: "۱", description: "a" },
    { score: 2, label: "۲", description: "b" },
    { score: 3, label: "۳", description: "c" },
    { score: 4, label: "۴", description: "d" },
    { score: 5, label: "۵", description: "e" },
  ],
};

const goals = [
  {
    id: "g1",
    title: "هدف همکاری",
    successCriteria: "معیار",
    ratingScale: scale,
    sortOrder: 0,
  },
];

test("buildSynthesisUserPayload for PEER uses ADMIN_TEMPLATE questions", async () => {
  const selfSchema = buildGoalAlignedSelfAssessmentSchema(goals);
  const adminSchema = buildFrozenFormSchemaFromTemplate(
    {
      id: "t-peer",
      version: 1,
      relationship: "PEER",
      title: "ارزیابی همکار",
      publishedAt: new Date("2026-01-01"),
    },
    [
      {
        id: "q-rating",
        sortOrder: 1,
        questionType: "RATING_SCALE",
        prompt: "میزان همکاری",
        required: true,
        config: { min: 1, max: 5, minLabel: "کم", maxLabel: "زیاد" },
      },
      {
        id: "q-text",
        sortOrder: 2,
        questionType: "TEXT",
        prompt: "توضیح",
        required: false,
        config: {},
      },
    ],
  );

  const prisma = {
    evaluationAssignment: {
      findFirst: async () => ({
        relationship: "PEER",
        phases: [
          {
            phase: "INITIAL",
            opensAt: new Date("2026-01-01"),
            closesAt: new Date("2026-04-01"),
          },
        ],
      }),
    },
    evaluationSelfAssessment: {
      findFirst: async () => ({
        analysisOutput: {
          summary: "خلاصه",
          strengths: ["a"],
          growthAreas: ["b"],
          goalAlignmentNotes: "c",
        },
        submittedResponsesSnapshot: { g1: 3 },
        formSnapshot: { schema: selfSchema },
      }),
    },
    evaluationFormResponse: {
      findFirst: async () => ({
        submittedResponsesSnapshot: {
          "q-rating": 4,
          "q-text": "همکاری خوب بود",
        },
        formSnapshot: {
          formSource: "ADMIN_DEFINED",
          schema: adminSchema,
        },
      }),
    },
    evaluationAssignmentAiMessage: { findMany: async () => [] },
    evaluationInteraction: { findMany: async () => [] },
  };

  const payload = await buildSynthesisUserPayload(prisma, {
    companyId: "c",
    assignmentId: "a",
  });

  assert.equal(payload.evaluateeSelfAssessment.form.sections[0].selection.score, 3);
  assert.equal(payload.evaluatorFinalAssessment.questions.length, 2);
  assert.equal(payload.evaluatorFinalAssessment.sections, undefined);
  assert.deepEqual(payload.evaluatorFinalAssessment.questions[0].config, {
    min: 1,
    max: 5,
    minLabel: "کم",
    maxLabel: "زیاد",
  });
  assert.deepEqual(payload.evaluatorFinalAssessment.questions[0].answer, {
    score: 4,
    label: "4",
    description: null,
  });
  assert.equal(payload.evaluatorFinalAssessment.questions[1].answer, "همکاری خوب بود");
  assert.equal("relationship" in payload, false);
  assert.equal("formKind" in payload.evaluatorFinalAssessment, false);
  assert.deepEqual(payload.conversation, { initial: [], during: [], final: [] });
});