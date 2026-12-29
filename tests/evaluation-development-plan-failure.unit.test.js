import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createError } from "../src/errors/error.js";
import { ProviderAdapterError } from "../src/modules/ai-core/provider-adapters/index.js";
import { userFacingDevelopmentPlanErrorMessage } from "../src/modules/evaluations/evaluation-development-plan-failure.js";

describe("userFacingDevelopmentPlanErrorMessage", () => {
  it("passes safe Persian business errors", () => {
    const err = createError("اقدامات تولیدشده خالی بود", 502, "DEVELOPMENT_ACTIONS_EMPTY");
    assert.equal(
      userFacingDevelopmentPlanErrorMessage(err, "actions"),
      "اقدامات تولیدشده خالی بود",
    );
  });

  it("maps provider errors to developmentPlan profile", () => {
    const err = new ProviderAdapterError("timeout", "timed out");
    const message = userFacingDevelopmentPlanErrorMessage(err, "narrative");
    assert.match(message, /زمان پاسخ/);
    assert.doesNotMatch(message, /timed out/i);
  });

  it("does not expose raw English provider text", () => {
    const err = new Error("Provider authentication failed.");
    const message = userFacingDevelopmentPlanErrorMessage(err, "narrative");
    assert.doesNotMatch(message, /authentication failed/i);
    assert.match(message, /[\u0600-\u06FF]/);
  });
});