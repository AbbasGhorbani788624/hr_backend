import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  AI_RESPONSE_SCHEMA_VERSION,
  normalizeAIResponse,
  validateAIResponse,
  validateAIResponseError,
} from "../src/modules/ai-studio/content-normalizer.js";

const contractCases = JSON.parse(
  readFileSync(
    new URL("../../contracts/ai-response/v1/contract-cases.json", import.meta.url),
    "utf8",
  ),
);

function normalize(blocks) {
  return normalizeAIResponse(
    { structuredOutput: { blocks } },
    {
      messageId: "contract-message",
      requestId: "contract-request",
      createdAt: "2026-12-08T00:00:00.000Z",
    },
  );
}

describe("Backend AI Response Contract v1.1", () => {
  it("accepts shared valid fixtures for every supported block type", () => {
    const response = normalize(contractCases.validBlocks);

    assert.equal(response.schemaVersion, AI_RESPONSE_SCHEMA_VERSION);
    assert.equal(response.status, "complete");
    assert.equal(response.blocks.length, contractCases.validBlocks.length);
    assert.ok(response.blocks.every((block) => block.status === "complete"));
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("isolates every shared invalid block without rejecting valid siblings", () => {
    const response = normalize([
      contractCases.validBlocks[0],
      ...contractCases.invalidBlocks,
      contractCases.validBlocks[1],
    ]);

    assert.equal(response.status, "complete");
    assert.equal(response.blocks[0].status, "complete");
    const isolatedBlocks = response.blocks.slice(
      1,
      1 + contractCases.invalidBlocks.length,
    );
    const recoveredIndexes = new Set([1, 5, 11, 12]);
    assert.ok(
      isolatedBlocks.every((block, index) =>
        recoveredIndexes.has(index)
          ? block.status === "complete"
          : block.status === "error",
      ),
    );
    assert.equal(
      isolatedBlocks[12].metadata.diagnostics.changes[0].preservedValue,
      "run",
    );
    assert.equal(response.blocks.at(-1).status, "complete");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("accepts unknown block types as JSON for consumer fallback", () => {
    const response = normalize([
      { type: "future_meter", data: { value: 3 } },
    ]);

    assert.equal(response.blocks[0].type, "future_meter");
    assert.equal(response.blocks[0].status, "complete");
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("preserves bounded pre-normalized output with sensitive values redacted", () => {
    const raw = {
      structuredOutput: {
        blocks: [
          {
            type: "custom",
            component: "InfoCard",
            props: {
              title: "Safe title",
              body: "Safe body",
              password: "do-not-expose",
              extra: { values: ["first", "second"] },
            },
          },
        ],
      },
      rawProviderResponse: {
        choices: [
          {
            message: {
              content: "Safe title",
              arguments: { values: ["first", "second"] },
            },
          },
        ],
        credentials: { password: "do-not-expose" },
      },
    };
    const response = normalizeAIResponse(raw, {
      messageId: "raw-output",
      requestId: "raw-output-request",
      includeRawOutput: true,
    });

    assert.equal(response.blocks[0].status, "complete");
    const rawOutput = JSON.stringify(response.metadata.extensions.rawOutput);
    assert.ok(rawOutput.includes("Safe title"));
    assert.ok(rawOutput.includes("first"));
    assert.ok(!rawOutput.includes("do-not-expose"));
    assert.ok(
      JSON.stringify(response.blocks[0].metadata.diagnostics).includes(
        "first",
      ),
    );
    assert.ok(rawOutput.length <= 8_100);
    assert.deepEqual(validateAIResponse(response), []);
  });

  it("validates the shared full wire-message fixtures", () => {
    assert.deepEqual(
      validateAIResponse(contractCases.wireMessages.valid),
      [],
    );
    for (const invalidMessage of contractCases.wireMessages.invalid) {
      assert.ok(validateAIResponse(invalidMessage).length > 0);
    }
  });

  it("rejects unsupported versions and malformed response envelopes", () => {
    const response = normalize([contractCases.validBlocks[0]]);
    response.schemaVersion = "2.0";
    assert.ok(
      validateAIResponse(response).some(
        (issue) => issue.code === "UNSUPPORTED_SCHEMA_VERSION",
      ),
    );

    const strictResponse = normalize([contractCases.validBlocks[0]]);
    strictResponse.unexpected = true;
    assert.ok(
      validateAIResponse(strictResponse).some(
        (issue) => issue.code === "UNKNOWN_FIELD",
      ),
    );

    const invalidError = {
      schemaVersion: "1.0",
      requestId: "request",
      status: "error",
      error: { code: "FAILED", message: "Failed", retryable: true },
    };
    assert.deepEqual(validateAIResponseError(invalidError), []);
    assert.ok(
      validateAIResponseError({
        ...invalidError,
        schemaVersion: "2.0",
      }).some((issue) => issue.code === "UNSUPPORTED_SCHEMA_VERSION"),
    );
  });

  it("accepts v1.0 input during the additive v1.1 rollout", () => {
    const response = normalizeAIResponse(
      {
        schemaVersion: "1.0",
        blocks: [{ type: "form", title: "Legacy", fields: [{ fieldType: "text", name: "name", label: "Name" }] }],
      },
      { messageId: "legacy-message", requestId: "legacy-request" },
    );
    assert.equal(response.schemaVersion, "1.1");
    assert.deepEqual(validateAIResponse(response), []);
  });
});
