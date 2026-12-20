import assert from "node:assert/strict";
import test from "node:test";
import {
  buildFinalFormEvaluatorNote,
  DEFAULT_FINAL_FORM_REQUEST_TAIL,
  isDefaultFinalFormRequestTail,
} from "../src/modules/evaluations/evaluation-final-form-chat-note.service.js";

test("isDefaultFinalFormRequestTail recognizes default phrasing", () => {
  assert.equal(isDefaultFinalFormRequestTail(""), true);
  assert.equal(
    isDefaultFinalFormRequestTail(DEFAULT_FINAL_FORM_REQUEST_TAIL),
    true,
  );
  assert.equal(
    isDefaultFinalFormRequestTail("سوالات رفتاری هم اضافه کن"),
    false,
  );
});

test("buildFinalFormEvaluatorNote uses evaluator chat when no explicit prompt", () => {
  const note = buildFinalFormEvaluatorNote({
    explicitPrompt: DEFAULT_FINAL_FORM_REQUEST_TAIL,
    evaluatorChatTexts: ["روی اهداف فروش تمرکز کن", "امتیازدهی ۱ تا ۵"],
  });
  assert.match(note, /گفتگو \(ارزیاب\)/);
  assert.match(note, /روی اهداف فروش تمرکز کن/);
});

test("buildFinalFormEvaluatorNote falls back to default without chat", () => {
  const note = buildFinalFormEvaluatorNote({
    explicitPrompt: "",
    evaluatorChatTexts: [],
  });
  assert.equal(note, DEFAULT_FINAL_FORM_REQUEST_TAIL);
});

test("buildFinalFormEvaluatorNote merges explicit prompt with chat", () => {
  const note = buildFinalFormEvaluatorNote({
    explicitPrompt: "فرم کوتاه باشد",
    evaluatorChatTexts: ["جزئیات در چت"],
  });
  assert.match(note, /فرم کوتاه باشد/);
  assert.match(note, /جزئیات در چت/);
});