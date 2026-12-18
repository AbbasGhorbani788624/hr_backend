import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AI_RESPONSE_SCHEMA_VERSION,
  GENERATIVE_UI_SUPPORTED_BLOCK_TYPES,
  GENERATIVE_UI_STRUCTURED_OUTPUT_NAME,
  ChatServiceError,
  ProviderAdapterError,
  extractPlainTextFromLegacyBlocks,
  generateChatCompletion,
  generateDomainStructuredOutput,
  normalizeAIResponse,
  resolveProviderAdapter,
  validateAIResponse,
} from "../src/modules/ai-core/index.js";

describe("ai-core public API", () => {
  it("exports generative UI constants and adapters", () => {
    assert.equal(GENERATIVE_UI_STRUCTURED_OUTPUT_NAME, "submit_content_blocks");
    assert.equal(AI_RESPONSE_SCHEMA_VERSION, "1.1");
    assert.ok(GENERATIVE_UI_SUPPORTED_BLOCK_TYPES.has("form"));
    assert.ok(GENERATIVE_UI_SUPPORTED_BLOCK_TYPES.has("card"));
    const { adapter, config } = resolveProviderAdapter({
      ANTHROPIC_API_KEY: "test",
    });
    assert.ok(adapter);
    assert.ok(config);
    assert.ok(ProviderAdapterError);
    assert.ok(ChatServiceError);
    assert.equal(typeof generateDomainStructuredOutput, "function");
  });

  it("extractPlainTextFromLegacyBlocks reads text blocks", () => {
    assert.equal(
      extractPlainTextFromLegacyBlocks([
        { type: "text", content: "الف" },
        { type: "table", columns: [], rows: [] },
        { type: "text", content: "ب" },
      ]),
      "الف\n\nب",
    );
  });

  it("normalizeAIResponse matches contract envelope shape", () => {
    const response = normalizeAIResponse(
      { structuredOutput: { blocks: [{ type: "text", content: "ok" }] } },
      { messageId: "m1", requestId: "r1" },
    );
    assert.equal(response.schemaVersion, "1.1");
    assert.equal(response.status, "complete");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("generateChatCompletion maps provider configuration errors", async () => {
    await assert.rejects(
      () =>
        generateChatCompletion([{ role: "user", content: "hi" }], {
          env: {},
          fetchImpl: async () => {
            throw new Error("should not fetch");
          },
        }),
      (error) =>
        error instanceof ChatServiceError &&
        error.code === "AI_SERVICE_NOT_CONFIGURED",
    );
  });
});