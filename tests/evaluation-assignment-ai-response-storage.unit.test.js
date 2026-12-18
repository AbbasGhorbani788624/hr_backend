import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT,
  assistantContentForModel,
  generationMetaFromStored,
  legacyBlocksFromStored,
  packGenerativeUiResponseBlocks,
  plainTextFromStoredBlocks,
  summarizeLegacyBlocksForModel,
  wireMessageFromStored,
} from "../src/modules/evaluations/evaluation-assignment-ai-response-storage.js";

test("packGenerativeUiResponseBlocks preserves wire and legacy", () => {
  const wire = {
    schemaVersion: "1.1",
    messageId: "m1",
    requestId: "r1",
    status: "complete",
    blocks: [
      {
        id: "b1",
        type: "text",
        status: "complete",
        content: "سلام",
        metadata: {},
      },
    ],
    metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
  };
  const legacy = [{ type: "text", content: "سلام" }];
  const packed = packGenerativeUiResponseBlocks({
    wireMessage: wire,
    legacyBlocks: legacy,
  });
  assert.equal(packed.format, GENERATIVE_UI_RESPONSE_BLOCKS_FORMAT);
  assert.deepEqual(wireMessageFromStored(packed), wire);
  assert.deepEqual(legacyBlocksFromStored(packed), legacy);
  assert.equal(plainTextFromStoredBlocks(packed, ""), "سلام");
});

test("legacyBlocksFromStored accepts legacy array rows", () => {
  const legacy = [{ type: "text", content: "قدیمی" }];
  assert.deepEqual(legacyBlocksFromStored(legacy), legacy);
});

test("packGenerativeUiResponseBlocks stores model and usage metadata", () => {
  const packed = packGenerativeUiResponseBlocks({
    wireMessage: {
      schemaVersion: "1.1",
      messageId: "m2",
      requestId: "r2",
      status: "complete",
      blocks: [],
      metadata: { createdAt: "2026-01-01T00:00:00.000Z" },
    },
    legacyBlocks: [{ type: "text", content: "x" }],
    model: "test-model",
    usage: { inputTokens: 10, outputTokens: 5 },
  });
  assert.equal(packed.schemaVersion, "1.1");
  assert.equal(packed.model, "test-model");
  assert.deepEqual(generationMetaFromStored(packed), {
    model: "test-model",
    usage: { inputTokens: 10, outputTokens: 5 },
    schemaVersion: "1.1",
    packedAt: packed.packedAt,
  });
});

test("assistantContentForModel uses semantic summary without duplicating text", () => {
  const stored = [
    { type: "text", content: "نتیجه اصلی" },
    {
      type: "table",
      title: "اهداف",
      columns: [{ key: "g", label: "Goal" }],
      rows: [{ g: "A" }, { g: "B" }],
    },
  ];
  const row = {
    content: "نتیجه اصلی",
    responseBlocks: stored,
  };
  const summary = summarizeLegacyBlocksForModel(stored);
  assert.match(summary, /جدول/);
  assert.match(summary, /2 سطر/);
  assert.doesNotMatch(summary, /1\. text:/);
  const forModel = assistantContentForModel(row);
  assert.match(forModel, /نتیجه اصلی/);
  assert.doesNotMatch(forModel, /خلاصه ساختار پاسخ قبلی/);
});

test("assistantContentForModel includes bounded block summary", () => {
  const stored = [
    { type: "text", content: "نتیجه اصلی" },
    {
      type: "table",
      title: "اهداف",
      columns: [{ key: "g", label: "Goal" }],
      rows: [{ g: "A" }, { g: "B" }],
    },
  ];
  const row = {
    content: "نتیجه اصلی",
    responseBlocks: stored,
  };
  const forModel = assistantContentForModel(row);
  assert.match(forModel, /نتیجه اصلی/);
  assert.match(forModel, /جدول/);
});