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

test("SINGLE_CHOICE accepts string options (AI shape)", () => {
  const config = validateQuestionConfig("SINGLE_CHOICE", {
    options: ["گزینه الف", "گزینه ب"],
  });
  assert.equal(config.options.length, 2);
  assert.equal(config.options[0].label, "گزینه الف");
  assert.equal(config.options[1].label, "گزینه ب");
  assert.equal(typeof config.options[0].id, "string");
  assert.ok(config.options[0].id.length > 0);
});

test("MULTIPLE_CHOICE keeps object options with ids", () => {
  const config = validateQuestionConfig("MULTIPLE_CHOICE", {
    options: [
      { id: "opt-a", label: "اول" },
      { id: "opt-b", label: "دوم" },
    ],
  });
  assert.deepEqual(config.options, [
    { id: "opt-a", label: "اول" },
    { id: "opt-b", label: "دوم" },
  ]);
});

test("RATING_SCALE derives min max from levels (AI shape)", () => {
  const config = validateQuestionConfig("RATING_SCALE", {
    levels: [
      { value: 1, label: "ضعیف" },
      { value: 5, label: "عالی", description: "ignored in storage" },
    ],
  });
  assert.deepEqual(config, {
    min: 1,
    max: 5,
    minLabel: "ضعیف",
    maxLabel: "عالی",
    levels: [
      { value: 1, label: "ضعیف" },
      { value: 5, label: "عالی" },
    ],
  });
});

test("TEXT and YES_NO normalize to empty config", () => {
  assert.deepEqual(validateQuestionConfig("TEXT", {}), {});
  assert.deepEqual(
    validateQuestionConfig("YES_NO", { trueLabel: "بله", falseLabel: "خیر" }),
    {},
  );
});

test("AI sample MULTIPLE_CHOICE with Persian string options validates", () => {
  const config = validateQuestionConfig("MULTIPLE_CHOICE", {
    options: [
      "ثبت و پایش شاخص‌های زمان پاسخ‌گویی",
      "برگزاری جلسات بازخورد",
      "هنوز اقدام مؤثری انجام نشده است",
    ],
  });
  assert.equal(config.options.length, 3);
  assert.ok(config.options.every((o) => o.label && o.id));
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