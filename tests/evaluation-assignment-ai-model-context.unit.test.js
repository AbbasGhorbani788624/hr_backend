import assert from "node:assert/strict";
import { test } from "node:test";
import { EVALUATION_ASSIGNMENT_AI_PROVIDER_ERROR_USER_MESSAGE } from "../src/modules/evaluations/evaluation-assignment-ai-provider-error-copy.js";
import {
  assistantContentForModel,
  plainTextFromStoredBlocks,
} from "../src/modules/evaluations/evaluation-assignment-ai-response-storage.js";
import {
  ASSIGNMENT_AI_CHAT_HISTORY_LIMIT,
  mapStoredMessagesToChatCompletion,
  shouldIncludeAssignmentAiRowInModelHistory,
  toChronologicalModelHistoryRows,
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

const rowStub = (id, createdAt, senderRole, content = "x") => ({
  id,
  createdAt,
  senderRole,
  content,
  responseBlocks: null,
});

test("toChronologicalModelHistoryRows returns all rows when under limit", () => {
  const newestFirst = [
    rowStub("3", "2026-01-03", "AI"),
    rowStub("2", "2026-01-02", "EVALUATEE"),
    rowStub("1", "2026-01-01", "EVALUATOR"),
  ];
  const chronological = toChronologicalModelHistoryRows(newestFirst);
  assert.equal(chronological.length, 3);
  assert.deepEqual(
    chronological.map((row) => row.id),
    ["1", "2", "3"],
  );
});

test("toChronologicalModelHistoryRows keeps only newest window in chronological order", () => {
  const ids = Array.from({ length: 45 }, (_, index) => String(index + 1));
  const newestFirst = [...ids]
    .reverse()
    .map((id) => rowStub(id, `2026-01-${id.padStart(2, "0")}`, "EVALUATEE"));
  const pageNewestFirst = newestFirst.slice(0, ASSIGNMENT_AI_CHAT_HISTORY_LIMIT);
  const chronological = toChronologicalModelHistoryRows(pageNewestFirst);
  assert.equal(chronological.length, ASSIGNMENT_AI_CHAT_HISTORY_LIMIT);
  assert.equal(chronological[0].id, "6");
  assert.equal(chronological[chronological.length - 1].id, "45");
});

test("mapStoredMessagesToChatCompletion keeps human and assistant roles in history", () => {
  const participants = {
    evaluatee: { name: "علی" },
    evaluator: { name: "سارا" },
  };
  const chronological = toChronologicalModelHistoryRows([
    rowStub("3", "t3", "AI", "پاسخ دستیار"),
    rowStub("2", "t2", "EVALUATOR", "از سمت ارزیاب"),
  ]);
  const history = mapStoredMessagesToChatCompletion(chronological, participants);
  assert.equal(history.length, 2);
  assert.equal(history[0].role, "user");
  assert.equal(history[1].role, "assistant");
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