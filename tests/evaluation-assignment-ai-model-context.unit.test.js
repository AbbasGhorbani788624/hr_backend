import assert from "node:assert/strict";
import { test } from "node:test";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "../src/modules/evaluations/evaluation-assignment-ai-provider-error-copy.js";
import {
  assistantContentForModel,
  plainTextFromStoredBlocks,
} from "../src/modules/evaluations/evaluation-assignment-ai-response-storage.js";
import {
  mapStoredMessagesToChatCompletion,
  shouldIncludeAssignmentAiRowInModelHistory,
} from "../src/modules/evaluations/evaluation-assignment-ai-chat-prompt.service.js";

test("assistantContentForModel does not duplicate text block in structure summary", () => {
  const row = {
    content: "نتیجه اصلی",
    responseBlocks: [
      { type: "text", content: "نتیجه اصلی" },
      {
        type: "chart",
        chartType: "bar",
        title: "پیشرفت",
        data: [{ x: 1 }],
      },
    ],
  };
  const forModel = assistantContentForModel(row);
  assert.equal((forModel.match(/نتیجه اصلی/g) ?? []).length, 1);
  assert.doesNotMatch(forModel, /خلاصه ساختار پاسخ قبلی/);
  assert.match(forModel, /نمودار/);
  assert.doesNotMatch(forModel, /1\. text:/);
});

test("assistantContentForModel extracts nested text from card without duplicate children", () => {
  const blocks = [
    {
      type: "card",
      title: "گزارش",
      children: [
        { type: "text", content: "داخل کارت" },
        { type: "text", content: "داخل کارت" },
      ],
    },
  ];
  const forModel = assistantContentForModel({
    content: "",
    responseBlocks: blocks,
  });
  assert.match(forModel, /گزارش/);
  assert.equal((forModel.match(/داخل کارت/g) ?? []).length, 1);
});

test("assistantContentForModel includes table semantics and cell text once", () => {
  const forModel = assistantContentForModel({
    content: "",
    responseBlocks: [
      {
        type: "table",
        title: "اهداف",
        columns: [{ key: "g", label: "Goal" }],
        rows: [{ g: "افزایش فروش" }],
      },
    ],
  });
  assert.match(forModel, /افزایش فروش/);
  assert.match(forModel, /جدول/);
  assert.doesNotMatch(forModel, /"\{/);
});

test("assistantContentForModel summarizes tool_result without raw JSON", () => {
  const forModel = assistantContentForModel({
    content: "",
    responseBlocks: [
      {
        type: "tool_result",
        toolName: "mid_cycle_progress_log",
        status: "success",
        summary: "رکورد میانی پیش‌نویس شد",
        data: { phase: "mid_cycle", recordId: "x", nested: { a: 1 } },
      },
    ],
  });
  assert.match(forModel, /mid_cycle_progress_log/);
  assert.match(forModel, /رکورد میانی پیش‌نویس شد/);
  assert.doesNotMatch(forModel, /recordId/);
  assert.doesNotMatch(forModel, /"phase"/);
});

test("assistantContentForModel form includes title only not field list", () => {
  const forModel = assistantContentForModel({
    content: "",
    responseBlocks: [
      {
        type: "form",
        title: "فرم تکمیل شواهد",
        description: "برای استنادپذیری",
        fields: [
          { name: "sessions", label: "تعداد جلسات" },
          { name: "metric", label: "شاخص" },
        ],
      },
    ],
  });
  assert.match(forModel, /فرم تکمیل شواهد/);
  assert.match(forModel, /استنادپذیری/);
  assert.doesNotMatch(forModel, /sessions/);
});

test("assistantContentForModel custom StatCard without JSON.stringify", () => {
  const forModel = assistantContentForModel({
    content: "",
    responseBlocks: [
      {
        type: "custom",
        component: "StatCard",
        props: { label: "فروش", value: 42, hint: "هفته جاری" },
      },
    ],
  });
  assert.match(forModel, /فروش/);
  assert.match(forModel, /42/);
  assert.doesNotMatch(forModel, /"label"/);
});

test("assistantContentForModel dedupes content column when identical to block text", () => {
  const forModel = assistantContentForModel({
    content: "همان متن",
    responseBlocks: [{ type: "text", content: "همان متن" }],
  });
  assert.equal(forModel, "همان متن");
});

test("assistantContentForModel clips very long combined context", () => {
  const long = "الف".repeat(15_000);
  const forModel = assistantContentForModel({
    content: long,
    responseBlocks: null,
  });
  assert.equal(forModel.length, 12_000);
  assert.ok(forModel.endsWith("…"));
});

test("legacy array row still works for assistantContentForModel", () => {
  const forModel = assistantContentForModel({
    content: "قدیمی",
    responseBlocks: [{ type: "text", content: "قدیمی" }],
  });
  assert.equal(forModel, "قدیمی");
});

test("plainTextFromStoredBlocks walks nested layout", () => {
  const text = plainTextFromStoredBlocks(
    [
      {
        type: "layout",
        children: [{ type: "text", content: "عمیق" }],
      },
    ],
    "",
  );
  assert.equal(text, "عمیق");
});

test("provider error AI row excluded from model history", () => {
  assert.equal(
    shouldIncludeAssignmentAiRowInModelHistory({
      senderRole: "AI",
      content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
      responseBlocks: null,
    }),
    false,
  );
});

test("successful AI without blocks remains in model history", () => {
  assert.equal(
    shouldIncludeAssignmentAiRowInModelHistory({
      senderRole: "AI",
      content: "فرم خودارزیابی از قبل آماده است.",
      responseBlocks: null,
    }),
    true,
  );
});

test("mapStoredMessagesToChatCompletion drops provider error and keeps humans", () => {
  const participants = {
    evaluatee: { name: "علی" },
    evaluator: { name: "سارا" },
  };
  const history = mapStoredMessagesToChatCompletion(
    [
      { senderRole: "EVALUATEE", content: "سلام", responseBlocks: null },
      {
        senderRole: "AI",
        content: EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE,
        responseBlocks: null,
      },
      { senderRole: "EVALUATOR", content: "ادامه", responseBlocks: null },
    ],
    participants,
  );
  assert.equal(history.length, 2);
  assert.match(history[0].content, /علی/);
  assert.match(history[1].content, /سارا/);
});