import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isFinalEvaluationAnalysisAiContent,
} from "../src/modules/evaluations/evaluation-final-result-chat.service.js";

test("isFinalEvaluationAnalysisAiContent matches marker prefix", () => {
  assert.equal(
    isFinalEvaluationAnalysisAiContent("تحلیل نهایی ارزیابی\n\nمتن"),
    true,
  );
  assert.equal(
    isFinalEvaluationAnalysisAiContent(
      "پایان\nنتیجهٔ رسمی ارزیابی برای ارزیابی‌شونده منتشر شد.",
    ),
    true,
  );
  assert.equal(isFinalEvaluationAnalysisAiContent("سلام"), false);
});