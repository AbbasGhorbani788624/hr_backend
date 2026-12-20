import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateAIResponse } from "../src/modules/ai-core/content-normalizer.js";
import {
  buildFinalFormChatAiPayload,
  evaluationQuestionToWireField,
  shortWireFieldLabel,
} from "../src/modules/evaluations/evaluation-final-form-chat.service.js";

const LONG_PROMPT =
  "با توجه به هدف «انجام به‌موقع و مستند فرآیندهای سرپرستی منابع انسانی»، سطح تحقق عملکرد ارزیابی‌شونده در طول دوره ارزیابی را نسبت به معیارهای توافق‌شده، شامل انجام کامل، به‌موقع و مستند فرآیندها، عدم ثبت تأخیرهای غیرموجه و خطاهای تکراری، و تهیه و ارائه گزارش پیشرفت دوره‌ای مطابق برنامه‌های ابلاغی، چگونه ارزیابی می‌کنید؟";

describe("evaluation final form chat wire mapping", () => {
  it("uses short wire labels for long prompts", () => {
    assert.equal(shortWireFieldLabel(LONG_PROMPT, 0), "سؤال 1");
    const field = evaluationQuestionToWireField(
      {
        id: "q-1",
        questionType: "RATING_SCALE",
        prompt: LONG_PROMPT,
        required: true,
        config: { min: 1, max: 5 },
      },
      0,
    );
    assert.equal(field.label, "سؤال 1");
    assert.equal(field.description, undefined);
    assert.equal(field.options.length, 5);
    assert.equal(field.options[0].value, "1");
  });

  it("omits description on MULTIPLE_CHOICE select fields", () => {
    const field = evaluationQuestionToWireField(
      {
        id: "q-mc",
        questionType: "MULTIPLE_CHOICE",
        prompt: "کدام رفتار مشاهده شد؟",
        required: true,
        config: {
          options: [
            { id: "a", label: "گزینه الف" },
            { id: "b", label: "گزینه ب" },
          ],
        },
      },
      2,
    );
    assert.equal(field.description, undefined);
    assert.equal(field.fieldType, "select");
  });

  it("buildFinalFormChatAiPayload passes AI response validation", () => {
    const payload = buildFinalFormChatAiPayload({
      formRow: {
        id: "form-resp-1",
        status: "DRAFT",
        formSchema: {
          title: "فرم ارزیابی نهایی ارزیاب: عملکرد سرپرست منابع انسانی",
          questions: [
            {
              id: "fe9334e7-92ba-4170-9c0f-9b361c37e8df",
              questionType: "RATING_SCALE",
              prompt: LONG_PROMPT,
              required: true,
              config: { min: 1, max: 5, minLabel: "بسیار کمتر", maxLabel: "بسیار بیشتر" },
            },
            {
              id: "0434c64e-bafb-48f1-be6a-ff2c53a396e8",
              questionType: "SINGLE_CHOICE",
              prompt: "آیا فرآیندها کامل انجام شد؟",
              required: true,
              config: {
                options: [
                  { id: "yes-id", label: "کاملاً انجام شد و مستندات کافی بود" },
                  { id: "no-id", label: "قابل ارزیابی نیست" },
                ],
              },
            },
            {
              id: "1e2200a0-e553-4e88-b879-86d6570f0a73",
              questionType: "MULTIPLE_CHOICE",
              prompt: "کدام‌یک از رفتارها مشاهده شد؟",
              required: true,
              config: {
                options: [
                  { id: "o1", label: "پیگیری منظم" },
                  { id: "o2", label: "پاسخ به‌موقع" },
                ],
              },
            },
            {
              id: "734eed71-430d-4c28-9360-2a075884945a",
              questionType: "TEXT",
              prompt: "جمع‌بندی ارزیابی نهایی با استناد به مستندات و گزارش‌ها را شرح دهید.",
              required: true,
              config: {},
            },
          ],
        },
      },
      evaluateeName: "نیلوفر حسینی",
      assignmentId: "assignment-1",
    });

    assert.ok(payload.responseBlocks?.wireMessage);
    const issues = validateAIResponse(payload.responseBlocks.wireMessage);
    assert.deepEqual(issues, []);

    const blocks = payload.responseBlocks.wireMessage.blocks;
    assert.ok(blocks.some((b) => b.type === "text" && b.status === "complete"));
    const form = blocks.find((b) => b.type === "form" && b.status === "complete");
    assert.ok(form);
    assert.equal(form.metadata?.evaluationForm?.formPurpose, "FINAL_EVALUATION");
    assert.equal(form.content.fields.length, 4);
    assert.equal(form.content.fields[0].label, "سؤال 1");
    assert.ok(
      !Object.prototype.hasOwnProperty.call(form.content.fields[2], "description"),
    );
  });
});