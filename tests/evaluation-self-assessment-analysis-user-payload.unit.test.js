import assert from "node:assert/strict";
import test from "node:test";
import { buildGoalAlignedSelfAssessmentSchema } from "../src/modules/evaluations/evaluation-self-assessment-goal-form.service.js";
import {
  buildRatingScaleSelectionFromQuestion,
  buildSelfAssessmentAnalysisUserPayload,
} from "../src/modules/evaluations/evaluation-self-assessment-analysis-user-payload.service.js";

const sampleScale = {
  levels: [
    {
      score: 1,
      label: "۱. بسیار کمتر از حد انتظار",
      description: "سطح ۱",
    },
    {
      score: 2,
      label: "۲. کمتر از حد انتظار",
      description: "سطح ۲",
    },
    {
      score: 3,
      label: "۳. در حد انتظار",
      description: "سطح ۳",
    },
    {
      score: 4,
      label: "۴. فراتر از حد انتظار",
      description: "سطح ۴",
    },
    {
      score: 5,
      label: "۵. بسیار فراتر از حد انتظار",
      description: "سطح ۵",
    },
  ],
};

const goals = [
  {
    id: "goal-001",
    title: "انجام به‌موقع و دقیق وظایف سرپرستی منابع انسانی",
    successCriteria:
      "در طول دوره ارزیابی، دست‌کم ۹۰ درصد وظایف… انجام شود.",
    ratingScale: sampleScale,
    sortOrder: 0,
  },
  {
    id: "goal-002",
    title: "مستندسازی و شفاف‌سازی فرآیندهای منابع انسانی",
    successCriteria: "دست‌کم ۹۰ درصد اقدامات… مستند شود.",
    ratingScale: sampleScale,
    sortOrder: 1,
  },
];

test("buildSelfAssessmentAnalysisUserPayload maps goals to sections", () => {
  const schema = buildGoalAlignedSelfAssessmentSchema(goals);
  const payload = buildSelfAssessmentAnalysisUserPayload(schema, {
    "goal-001": 4,
    "goal-002": { score: 3 },
    self_assessment_supplementary_note: "  یادداشت تکمیلی  ",
  });

  assert.equal(payload.formTitle, "خودارزیابی");
  assert.equal(payload.sections.length, 2);
  assert.equal(payload.sections[0].goalId, "goal-001");
  assert.equal(payload.sections[0].title, goals[0].title);
  assert.equal(payload.sections[0].description, goals[0].successCriteria);
  assert.equal(payload.sections[0].options.length, 5);
  assert.equal(payload.sections[0].options[3].score, 4);
  assert.equal(payload.sections[0].options[3].title, "۴. فراتر از حد انتظار");
  assert.deepEqual(payload.sections[0].selection, {
    score: 4,
    title: "۴. فراتر از حد انتظار",
    description: "سطح ۴",
  });
  assert.deepEqual(payload.sections[1].selection, {
    score: 3,
    title: "۳. در حد انتظار",
    description: "سطح ۳",
  });
  assert.equal(payload.supplementaryNote, "یادداشت تکمیلی");
  assert.equal("assignmentId" in payload, false);
  assert.equal("questions" in payload, false);
  assert.equal("responses" in payload, false);
});

test("empty supplementary note becomes empty string", () => {
  const schema = buildGoalAlignedSelfAssessmentSchema([goals[0]]);
  const payload = buildSelfAssessmentAnalysisUserPayload(schema, {
    "goal-001": 2,
  });
  assert.equal(payload.supplementaryNote, "");
});

test("selection uses form level text not independent fields on answer object", () => {
  const schema = buildGoalAlignedSelfAssessmentSchema([goals[0]]);
  const question = schema.questions[0];
  const selection = buildRatingScaleSelectionFromQuestion(question, {
    score: 4,
    label: "عنوان جعلی",
    description: "توضیح جعلی",
  });
  assert.equal(selection.title, "۴. فراتر از حد انتظار");
  assert.equal(selection.description, "سطح ۴");
});

test("missing goal rating throws", () => {
  const schema = buildGoalAlignedSelfAssessmentSchema(goals);
  assert.throws(
    () => buildSelfAssessmentAnalysisUserPayload(schema, { "goal-001": 4 }),
    (error) => error?.code === "SELF_ASSESSMENT_ANALYSIS_PAYLOAD_INCOMPLETE",
  );
});

test("invalid score throws", () => {
  const schema = buildGoalAlignedSelfAssessmentSchema([goals[0]]);
  assert.throws(
    () =>
      buildSelfAssessmentAnalysisUserPayload(schema, {
        "goal-001": 9,
      }),
    (error) => error?.code === "SELF_ASSESSMENT_ANALYSIS_PAYLOAD_INVALID_SCORE",
  );
});