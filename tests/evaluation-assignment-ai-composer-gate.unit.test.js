import assert from "node:assert/strict";
import test from "node:test";
import { isAssignmentAiFormResponseContent } from "../src/modules/evaluations/evaluation-assignment-ai-form-ownership.service.js";

test("isAssignmentAiFormResponseContent recognizes structured replies", () => {
  assert.equal(
    isAssignmentAiFormResponseContent(
      'پاسخ‌های فرم «فرم» را برای ادامهٔ گفت‌وگو در نظر بگیر:\n- x: 1',
    ),
    true,
  );
  assert.equal(isAssignmentAiFormResponseContent("سلام"), false);
});