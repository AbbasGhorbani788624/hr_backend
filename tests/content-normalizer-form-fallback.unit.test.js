import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeAIResponse,
  validateAIResponse,
} from "../src/modules/ai-core/content-normalizer.js";
import { packGenerativeUiResponseBlocks } from "../src/modules/evaluations/evaluation-assignment-ai-response-storage.js";

function normalize(blocks, options = {}) {
  return normalizeAIResponse(
    { structuredOutput: { blocks } },
    {
      messageId: "message-form-fallback",
      requestId: "request-form-fallback",
      createdAt: "2026-12-18T10:00:00.000Z",
      ...options,
    },
  );
}

const toolResultMidCycle = {
  type: "tool_result",
  toolName: "mid_cycle_progress_log",
  status: "success",
  summary: "رکورد میانی به حالت پیش‌نویس ساخته شد.",
  data: {
    phase: "mid_cycle",
    recordId: "log-498592a-session-briefing",
    assignmentId: "498592ad-a419-4b66-a059-5a3d90227773",
    formReady: true,
    fieldsNeeded: [
      "تعداد جلسات",
      "بازه زمانی",
      "مشارکت‌کنندگان",
      "شاخص قبل/بعد",
      "لینک مستندات",
      "هدف مرتبط",
      "موانع",
    ],
  },
};

describe("content normalizer — form synthesis from tool_result", () => {
  it("synthesizes a form when tool_result has formReady and fieldsNeeded without an existing form", () => {
    const response = normalize([
      { type: "text", content: "لطفاً شواهد را تکمیل کنید." },
      toolResultMidCycle,
    ]);

    const forms = response.blocks.filter((b) => b.type === "form");
    assert.equal(forms.length, 1);
    assert.equal(forms[0].status, "complete");
    assert.equal(forms[0].content.title, "فرم تکمیل شواهد");
    assert.equal(forms[0].content.fields.length, 7);
    const names = forms[0].content.fields.map((f) => f.name);
    assert.deepEqual(new Set(names).size, names.length);
    assert.equal(forms[0].metadata.evaluationForm.recordId, "log-498592a-session-briefing");
    assert.equal(forms[0].metadata.evaluationForm.phase, "mid_cycle");
    assert.equal(
      forms[0].metadata.evaluationForm.assignmentId,
      "498592ad-a419-4b66-a059-5a3d90227773",
    );
    assert.equal(forms[0].metadata.diagnostics.code, "FORM_SYNTHESIZED_FROM_TOOL_RESULT");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("keeps an existing valid form and does not synthesize another", () => {
    const response = normalize([
      {
        type: "form",
        title: "فرم اصلی",
        fields: [{ fieldType: "text", name: "note", label: "یادداشت" }],
      },
      toolResultMidCycle,
    ]);

    const forms = response.blocks.filter((b) => b.type === "form");
    assert.equal(forms.length, 1);
    assert.equal(forms[0].content.title, "فرم اصلی");
    assert.equal(forms[0].metadata.evaluationForm, undefined);
  });

  it("does not synthesize when formReady is true but fieldsNeeded is empty", () => {
    const response = normalize([
      {
        type: "tool_result",
        toolName: "mid_cycle_progress_log",
        status: "success",
        data: { formReady: true, fieldsNeeded: [] },
      },
    ]);
    assert.equal(response.blocks.some((b) => b.type === "form"), false);
  });

  it("assigns unique field names when fieldsNeeded labels repeat", () => {
    const response = normalize([
      {
        type: "tool_result",
        toolName: "x",
        status: "success",
        data: {
          formReady: true,
          fieldsNeeded: ["بازه زمانی", "بازه زمانی", "بازه زمانی"],
        },
      },
    ]);
    const form = response.blocks.find((b) => b.type === "form");
    assert.ok(form);
    const names = form.content.fields.map((f) => f.name);
    assert.equal(names.length, 3);
    assert.deepEqual(new Set(names).size, 3);
  });

  it("preserves synthesized form metadata in packed wireMessage storage", () => {
    const response = normalize([toolResultMidCycle]);
    const packed = packGenerativeUiResponseBlocks({
      wireMessage: response,
      legacyBlocks: [],
      model: "test-model",
    });
    const wireForm = packed.wireMessage.blocks.find((b) => b.type === "form");
    assert.ok(wireForm?.metadata?.evaluationForm?.recordId);
    assert.equal(wireForm.metadata.evaluationForm.synthesizedFromToolResult, true);
  });
});