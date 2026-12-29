import assert from "node:assert/strict";
import test from "node:test";
import { buildGoalAlignedSelfAssessmentSchema } from "../src/modules/evaluations/evaluation-self-assessment-goal-form.service.js";
import { buildGoalAlignedFinalEvaluationSchema } from "../src/modules/evaluations/evaluation-final-goal-form.service.js";
import { buildTopDownSynthesisConversationPayload } from "../src/modules/evaluations/evaluation-assignment-ai-synthesis-timeline.service.js";
import { buildTopDownSynthesisUserPayload } from "../src/modules/evaluations/evaluation-top-down-synthesis-user-payload.service.js";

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
    title: "هدف یک",
    successCriteria: "معیار یک",
    ratingScale: scale,
    sortOrder: 0,
  },
];

test("conversation buckets and excludes evaluatee in final phase", () => {
  const phases = [
    {
      phase: "INITIAL",
      opensAt: new Date("2026-01-01T00:00:00Z"),
      closesAt: new Date("2026-02-01T00:00:00Z"),
    },
    {
      phase: "DURING",
      opensAt: new Date("2026-02-01T00:00:00Z"),
      closesAt: new Date("2026-03-01T00:00:00Z"),
    },
    {
      phase: "FINAL",
      opensAt: new Date("2026-03-01T00:00:00Z"),
      closesAt: new Date("2026-04-01T00:00:00Z"),
    },
  ];
  const payload = buildTopDownSynthesisConversationPayload({
    assignmentPhases: phases,
    aiMessages: [
      {
        senderRole: "EVALUATEE",
        content: "پیام اولیه",
        createdAt: new Date("2026-01-10T00:00:00Z"),
        humanMessageId: null,
        responseBlocks: null,
      },
      {
        senderRole: "EVALUATOR",
        content: "پیام نهایی مدیر",
        createdAt: new Date("2026-03-10T00:00:00Z"),
        humanMessageId: null,
        responseBlocks: null,
      },
      {
        senderRole: "EVALUATEE",
        content: "نباید در final بیاید",
        createdAt: new Date("2026-03-11T00:00:00Z"),
        humanMessageId: null,
        responseBlocks: null,
      },
    ],
    duringInteractions: [
      {
        participantRole: "EVALUATOR",
        publishedContent: "یادداشت میانی",
        createdAt: new Date("2026-02-15T00:00:00Z"),
      },
    ],
  });
  assert.equal(payload.initial.length, 1);
  assert.equal(payload.during.length, 1);
  assert.equal(payload.during[0].source, "duringInteraction");
  assert.equal(payload.final.length, 1);
  assert.equal(payload.final[0].text, "پیام نهایی مدیر");
});

test("buildTopDownSynthesisUserPayload shape", async () => {
  const selfSchema = buildGoalAlignedSelfAssessmentSchema(goals);
  const finalSchema = buildGoalAlignedFinalEvaluationSchema(goals, {
    audience: "EVALUATOR",
  });
  const prisma = {
    evaluationAssignment: {
      findFirst: async () => ({
        relationship: "TOP_DOWN",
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
          summary: "جمع",
          strengths: ["q"],
          growthAreas: ["r"],
          goalAlignmentNotes: "n",
        },
        submittedResponsesSnapshot: { g1: 3 },
        formSnapshot: { schema: selfSchema },
      }),
    },
    evaluationFormResponse: {
      findFirst: async () => ({
        submittedResponsesSnapshot: { g1: 4 },
        formSnapshot: { schema: finalSchema },
      }),
    },
    evaluationAssignmentAiMessage: {
      findMany: async () => [],
    },
    evaluationInteraction: {
      findMany: async () => [],
    },
  };

  const payload = await buildTopDownSynthesisUserPayload(prisma, {
    companyId: "c",
    assignmentId: "a",
  });

  assert.ok(payload.evaluateeSelfAssessment.analysis?.summary);
  assert.equal(payload.evaluateeSelfAssessment.form.sections[0].selection.score, 3);
  assert.equal(payload.evaluatorFinalAssessment.sections[0].selection.score, 4);
  assert.equal(payload.evaluatorFinalAssessment.questions, undefined);
  assert.equal(payload.conversation.initial.length, 0);
  assert.equal("relationship" in payload, false);
  assert.equal("assignmentId" in payload, false);
});