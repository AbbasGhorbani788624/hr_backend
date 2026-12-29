import assert from "node:assert/strict";
import test from "node:test";
import {
  expandFormSnapshotResponses,
  normalizeRatingScaleAnswer,
  parseRatingScaleScore,
} from "../src/modules/evaluations/evaluation-rating-scale-response.js";

const goalQuestion = {
  id: "goal-uuid-1",
  questionType: "RATING_SCALE",
  config: {
    min: 1,
    max: 5,
    levels: [
      { value: 3, label: "متوسط", description: "عملکرد در حد انتظار." },
    ],
  },
  metadata: {
    goalId: "goal-uuid-1",
    goalTitle: "انجام به‌موقع وظایف",
    successCriteria: "۹۰ درصد وظایف به‌موقع انجام شود.",
  },
};

test("parseRatingScaleScore accepts integer and object", () => {
  assert.equal(parseRatingScaleScore(4), 4);
  assert.equal(parseRatingScaleScore({ score: 2 }), 2);
  assert.equal(parseRatingScaleScore(null), null);
});

test("normalizeRatingScaleAnswer builds card payload with goal context", () => {
  const out = normalizeRatingScaleAnswer(goalQuestion, 3);
  assert.deepEqual(out, {
    score: 3,
    label: "متوسط",
    description: "عملکرد در حد انتظار.",
    goalTitle: "انجام به‌موقع وظایف",
    successCriteria: "۹۰ درصد وظایف به‌موقع انجام شود.",
  });
});

test("expandFormSnapshotResponses upgrades legacy integers", () => {
  const schema = { questions: [goalQuestion] };
  const expanded = expandFormSnapshotResponses(schema, {
    "goal-uuid-1": 3,
    self_assessment_supplementary_note: "توضیح کلی",
  });
  assert.equal(expanded.self_assessment_supplementary_note, "توضیح کلی");
  assert.equal(expanded["goal-uuid-1"].score, 3);
  assert.equal(expanded["goal-uuid-1"].successCriteria, goalQuestion.metadata.successCriteria);
});

test("validateFormSnapshotResponses stores rating objects", async () => {
  const { validateFormSnapshotResponses } = await import(
    "../src/modules/evaluations/evaluation-form-snapshot-response.validation.js"
  );
  const schema = {
    questions: [
      goalQuestion,
      {
        id: "self_assessment_supplementary_note",
        questionType: "TEXT",
        required: false,
        config: {},
        prompt: "توضیح",
      },
    ],
  };
  const normalized = validateFormSnapshotResponses(schema, {
    "goal-uuid-1": 3,
    self_assessment_supplementary_note: "  یادداشت  ",
  });
  assert.equal(normalized["goal-uuid-1"].label, "متوسط");
  assert.equal(normalized.self_assessment_supplementary_note, "یادداشت");
});