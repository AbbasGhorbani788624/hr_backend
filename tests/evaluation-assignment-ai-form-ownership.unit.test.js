import assert from "node:assert/strict";
import test from "node:test";
import {
  aiMessageHasCollectableForm,
  readOwnerRoleFromAiMessageRow,
  stampFormOwnerOnPackedBlocks,
} from "../src/modules/evaluations/evaluation-assignment-ai-form-ownership.service.js";

const packed = {
  format: "generative_ui_v1",
  wireMessage: {
    blocks: [
      {
        type: "form",
        content: {
          title: "فرم",
          fields: [{ fieldType: "text", name: "x", label: "سؤال" }],
        },
      },
    ],
  },
};

test("stampFormOwnerOnPackedBlocks writes ownerRole on form metadata", () => {
  const stamped = stampFormOwnerOnPackedBlocks(packed, "EVALUATEE");
  const form = stamped.wireMessage.blocks[0];
  assert.equal(form.metadata.evaluationForm.ownerRole, "EVALUATEE");
  assert.equal(aiMessageHasCollectableForm({ responseBlocks: stamped }), true);
});

test("readOwnerRoleFromAiMessageRow prefers stamped metadata", () => {
  const stamped = stampFormOwnerOnPackedBlocks(packed, "EVALUATOR");
  const row = {
    responseBlocks: stamped,
    humanMessageId: "human-evaluatee",
  };
  const humanById = new Map([
    ["human-evaluatee", { senderRole: "EVALUATEE" }],
  ]);
  assert.equal(readOwnerRoleFromAiMessageRow(row, humanById), "EVALUATOR");
});

test("readOwnerRoleFromAiMessageRow falls back to triggering human", () => {
  const row = { responseBlocks: packed, humanMessageId: "h1" };
  const humanById = new Map([["h1", { senderRole: "EVALUATEE" }]]);
  assert.equal(readOwnerRoleFromAiMessageRow(row, humanById), "EVALUATEE");
});