import test from "node:test";
import assert from "node:assert/strict";
import { normalizeActionsStructuredOutput } from "../src/modules/evaluations/evaluation-development-plan-ai.service.js";

test("normalizeActionsStructuredOutput accepts direct actions array", () => {
  const normalized = normalizeActionsStructuredOutput({
    actions: [
      {
        title: "کارگاه ارتباطات",
        description: "شرکت در دوره و ارائه گزارش",
        prerequisiteIndex: null,
        startOffsetDays: 0,
        durationDays: 14,
      },
    ],
  });
  assert.equal(normalized?.actions.length, 1);
  assert.equal(normalized.actions[0].title, "کارگاه ارتباطات");
});

test("normalizeActionsStructuredOutput maps alternate field names", () => {
  const normalized = normalizeActionsStructuredOutput({
    items: [
      {
        name: "مربیگری",
        details: "جلسات هفتگی با مربی",
        dependsOnIndex: 0,
        startOffset: 7,
        duration: 21,
      },
    ],
  });
  assert.equal(normalized?.actions.length, 1);
  assert.equal(normalized.actions[0].prerequisiteIndex, 0);
  assert.equal(normalized.actions[0].durationDays, 21);
});

test("normalizeActionsStructuredOutput rejects empty or invalid lists", () => {
  assert.equal(normalizeActionsStructuredOutput({ actions: [] }), null);
  assert.equal(normalizeActionsStructuredOutput({ actions: [{ title: "بدون توضیح" }] }), null);
});