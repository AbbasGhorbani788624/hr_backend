import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSelfAssessmentFormEvaluateeNote,
  DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL,
  isDefaultSelfAssessmentFormRequestTail,
} from "../src/modules/evaluations/evaluation-self-assessment-form-chat-note.service.js";

test("isDefaultSelfAssessmentFormRequestTail recognizes default phrasing", () => {
  assert.equal(isDefaultSelfAssessmentFormRequestTail(""), true);
  assert.equal(
    isDefaultSelfAssessmentFormRequestTail(DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL),
    true,
  );
  assert.equal(
    isDefaultSelfAssessmentFormRequestTail("می‌خواهم روی همکاری تیمی تمرکز کنم"),
    false,
  );
});

test("buildSelfAssessmentFormEvaluateeNote uses chat when no explicit prompt", () => {
  const note = buildSelfAssessmentFormEvaluateeNote({
    explicitPrompt: DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL,
    evaluateeChatTexts: ["روی اهداف فنی تمرکز دارم", "سوال دربارهٔ یادگیری هم بپرس"],
  });
  assert.match(note, /گفتگو \(ارزیابی‌شونده\)/);
  assert.match(note, /روی اهداف فنی تمرکز دارم/);
});

test("buildSelfAssessmentFormEvaluateeNote falls back to default without chat", () => {
  const note = buildSelfAssessmentFormEvaluateeNote({
    explicitPrompt: "",
    evaluateeChatTexts: [],
  });
  assert.equal(note, DEFAULT_SELF_ASSESSMENT_FORM_REQUEST_TAIL);
});

test("buildSelfAssessmentFormEvaluateeNote merges explicit prompt with chat", () => {
  const note = buildSelfAssessmentFormEvaluateeNote({
    explicitPrompt: "فرم کوتاه باشد",
    evaluateeChatTexts: ["جزئیات بیشتر در چت"],
  });
  assert.match(note, /فرم کوتاه باشد/);
  assert.match(note, /جزئیات بیشتر در چت/);
});