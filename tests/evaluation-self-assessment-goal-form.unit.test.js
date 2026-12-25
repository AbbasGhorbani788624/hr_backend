import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGoalAlignedSelfAssessmentSchema,
  buildGoalAlignedSelfAssessmentSchemaFromAiPrompts,
  SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
} from "../src/modules/evaluations/evaluation-self-assessment-goal-form.service.js";

const sampleScale = {
  levels: [
    { score: 1, label: "۱", description: "د" },
    { score: 2, label: "۲", description: "د" },
    { score: 3, label: "۳", description: "د" },
    { score: 4, label: "۴", description: "د" },
    { score: 5, label: "۵", description: "د" },
  ],
};

test("buildGoalAlignedSelfAssessmentSchema creates one rating question per goal plus optional note", () => {
  const schema = buildGoalAlignedSelfAssessmentSchema([
    {
      id: "g1",
      title: "هدف اول",
      successCriteria: "معیار",
      ratingScale: sampleScale,
      sortOrder: 0,
    },
    {
      id: "g2",
      title: "هدف دوم",
      successCriteria: "معیار ۲",
      ratingScale: sampleScale,
      sortOrder: 1,
    },
  ]);
  assert.equal(schema.questions.length, 3);
  assert.equal(schema.questions[0].questionType, "RATING_SCALE");
  assert.equal(schema.questions[0].id, "g1");
  assert.equal(schema.questions[0].config.levels.length, 5);
  assert.equal(
    schema.questions[2].id,
    SELF_ASSESSMENT_SUPPLEMENTARY_NOTE_QUESTION_ID,
  );
  assert.equal(schema.questions[2].questionType, "TEXT");
  assert.equal(schema.questions[2].required, false);
});

test("buildGoalAlignedSelfAssessmentSchemaFromAiPrompts uses AI prompts and goal rating scales", () => {
  const goals = [
    {
      id: "g1",
      title: "هدف اول",
      successCriteria: "معیار",
      ratingScale: sampleScale,
      sortOrder: 0,
    },
  ];
  const schema = buildGoalAlignedSelfAssessmentSchemaFromAiPrompts(goals, {
    title: "خودارزیابی من",
    goalQuestionPrompts: ["چقدر در هدف اول موفق بودید؟"],
    supplementaryPrompt: "هر توضیح دیگر",
  });
  assert.equal(schema.title, "خودارزیابی من");
  assert.equal(schema.questions.length, 2);
  assert.equal(schema.questions[0].prompt, "چقدر در هدف اول موفق بودید؟");
  assert.equal(schema.questions[0].questionType, "RATING_SCALE");
  assert.equal(schema.questions[0].config.levels.length, 5);
  assert.equal(schema.questions[1].prompt, "هر توضیح دیگر");
});