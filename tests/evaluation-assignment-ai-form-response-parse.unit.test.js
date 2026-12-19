import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAssignmentAiFormResponseAnswers } from "../src/modules/evaluations/evaluation-assignment-ai-form-response-parse.js";

test("parseAssignmentAiFormResponseAnswers maps field names to values", () => {
  const content = `پاسخ‌های فرم «ارزیابی» را برای ادامهٔ گفت‌وگو در نظر بگیر:
- عملکرد (q1): "خوب"
- امتیاز (q2): 4`;
  const answers = parseAssignmentAiFormResponseAnswers(content);
  assert.equal(answers.q1, "خوب");
  assert.equal(answers.q2, 4);
});