import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildAssignmentAiSystemPrompt,
  mapStoredMessagesToChatCompletion,
} from "../src/modules/evaluations/evaluation-assignment-ai-chat-prompt.service.js";

test("buildAssignmentAiSystemPrompt requires standalone form blocks for structured input", () => {
  const prompt = buildAssignmentAiSystemPrompt({
    assignmentId: "a-1",
    evaluateeName: "علی",
    evaluatorName: "سارا",
  });
  assert.match(prompt, /standalone `form` block/i);
  assert.match(prompt, /formReady: true/i);
  assert.match(prompt, /fieldsNeeded/i);
  assert.match(prompt, /AI_RESPONSE_CONTRACT/i);
});

test("mapStoredMessagesToChatCompletion preserves human roles and AI block context", () => {
  const participants = {
    evaluatee: { name: "علی" },
    evaluator: { name: "سارا" },
  };
  const rows = [
    {
      senderRole: "EVALUATEE",
      content: "سلام",
      responseBlocks: null,
    },
    {
      senderRole: "AI",
      content: "پاسخ کوتاه",
      responseBlocks: [
        { type: "text", content: "پاسخ کوتاه" },
        {
          type: "chart",
          chartType: "bar",
          title: "پیشرفت",
          data: [{ x: 1 }, { x: 2 }, { x: 3 }],
        },
      ],
    },
    {
      senderRole: "EVALUATOR",
      content: "سوال بعدی",
      responseBlocks: null,
    },
  ];

  const history = mapStoredMessagesToChatCompletion(rows, participants);
  assert.equal(history.length, 3);
  assert.match(history[0].content, /ارزیابی‌شونده \(علی\)/);
  assert.match(history[1].content, /پاسخ کوتاه/);
  assert.equal((history[1].content.match(/پاسخ کوتاه/g) ?? []).length, 1);
  assert.match(history[1].content, /نمودار/);
  assert.match(history[2].content, /ارزیاب \(سارا\)/);
});