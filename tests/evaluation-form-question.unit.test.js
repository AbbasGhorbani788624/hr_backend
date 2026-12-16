import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertAdminFormRelationship,
  assertQuestionsReadyForPublish,
  validateQuestionConfig,
} from "../src/modules/evaluations/evaluation-form-question.validation.js";
import { buildFrozenFormSchemaFromTemplate } from "../src/modules/evaluations/evaluation-form-snapshot.service.js";

test("TOP_DOWN is not a valid admin form relationship", () => {
  assert.throws(
    () => assertAdminFormRelationship("TOP_DOWN"),
    (error) => error.code === "INVALID_FORM_RELATIONSHIP",
  );
});

test("RATING_SCALE config normalizes min and max", () => {
  const config = validateQuestionConfig("RATING_SCALE", { min: 1, max: 5 });
  assert.deepEqual(config, { min: 1, max: 5 });
});

test("publish requires at least one question", () => {
  assert.throws(
    () => assertQuestionsReadyForPublish([]),
    (error) => error.code === "TEMPLATE_QUESTIONS_REQUIRED",
  );
});

test("frozen schema keeps template version and question ids", () => {
  const template = {
    id: "t1",
    version: 2,
    relationship: "PEER",
    title: "همسان",
    publishedAt: new Date("2026-01-01T00:00:00.000Z"),
  };
  const questions = [
    {
      id: "q1",
      sortOrder: 0,
      questionType: "TEXT",
      prompt: "نظر",
      required: true,
      config: {},
    },
  ];
  const schema = buildFrozenFormSchemaFromTemplate(template, questions);
  assert.equal(schema.templateVersion, 2);
  assert.equal(schema.questions[0].id, "q1");
  assert.equal(schema.relationship, "PEER");
});