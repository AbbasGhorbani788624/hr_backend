import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGoalAlignedFinalEvaluationSchema,
  buildGoalAlignedFinalEvaluationSchemaFromAiPrompts,
  FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID,
} from "../src/modules/evaluations/evaluation-final-goal-form.service.js";

const sampleScale = {
  levels: [
    { score: 1, label: "بسیار کمتر از حد انتظار", description: "د" },
    { score: 2, label: "کمتر از حد انتظار", description: "د" },
    { score: 3, label: "در حد انتظار", description: "د" },
    { score: 4, label: "فراتر از حد انتظار", description: "د" },
    { score: 5, label: "بسیار فراتر از حد انتظار", description: "د" },
  ],
};

test("buildGoalAlignedFinalEvaluationSchema: evaluator audience", () => {
  const schema = buildGoalAlignedFinalEvaluationSchema(
    [
      {
        id: "g1",
        title: "هدف",
        successCriteria: "معیار",
        ratingScale: sampleScale,
        sortOrder: 0,
      },
    ],
    { audience: "EVALUATOR" },
  );
  assert.equal(schema.questions.length, 2);
  assert.match(schema.questions[0].prompt, /ارزیابی‌شونده/);
  assert.equal(
    schema.questions[1].id,
    FINAL_EVALUATION_SUPPLEMENTARY_NOTE_QUESTION_ID,
  );
});

test("buildGoalAlignedFinalEvaluationSchema: evaluatee audience", () => {
  const schema = buildGoalAlignedFinalEvaluationSchema(
    [
      {
        id: "g1",
        title: "هدف",
        successCriteria: "معیار",
        ratingScale: sampleScale,
        sortOrder: 0,
      },
    ],
    { audience: "EVALUATEE" },
  );
  assert.match(schema.questions[0].prompt, /عملکرد خود/);
});

test("buildGoalAlignedFinalEvaluationSchemaFromAiPrompts merges AI prompts for evaluator", () => {
  const schema = buildGoalAlignedFinalEvaluationSchemaFromAiPrompts(
    [
      {
        id: "g1",
        title: "هدف",
        successCriteria: "معیار",
        ratingScale: sampleScale,
        sortOrder: 0,
      },
    ],
    {
      goalQuestionPrompts: ["چگونه عملکرد فرد را در این هدف می‌بینید؟"],
      audience: "EVALUATOR",
    },
  );
  assert.match(schema.questions[0].prompt, /عملکرد فرد/);
  assert.equal(schema.questions[0].config.levels.length, 5);
});