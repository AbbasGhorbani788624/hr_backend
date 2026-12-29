import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ProviderAdapterError } from "../src/modules/ai-core/provider-adapters/index.js";
import { mapEvaluationProviderError } from "../src/modules/evaluations/evaluation-ai-provider-errors.js";

describe("mapEvaluationProviderError", () => {
  it("maps goal rate_limit and timeout", () => {
    const rate = mapEvaluationProviderError(
      new ProviderAdapterError("rate_limit", "limit"),
      "goal",
    );
    assert.equal(rate.statusCode, 429);
    assert.equal(rate.code, "AI_RATE_LIMIT");

    const timeout = mapEvaluationProviderError(
      new ProviderAdapterError("timeout", "slow"),
      "goal",
    );
    assert.equal(timeout.statusCode, 504);
    assert.equal(timeout.code, "AI_TIMEOUT");
  });

  it("maps configuration for each profile", () => {
    for (const profile of [
      "goal",
      "developmentPlan",
      "selfAssessmentForm",
      "selfAssessmentAnalysis",
      "finalForm",
      "analysisAgents",
      "formalization",
    ]) {
      const err = mapEvaluationProviderError(
        new ProviderAdapterError("configuration", "cfg"),
        profile,
      );
      assert.equal(err.statusCode, 503);
      assert.equal(err.code, "AI_SERVICE_NOT_CONFIGURED");
    }
  });

  it("maps developmentPlan rate_limit and timeout", () => {
    const rate = mapEvaluationProviderError(
      new ProviderAdapterError("rate_limit", "limit"),
      "developmentPlan",
    );
    assert.equal(rate.statusCode, 429);
    assert.equal(rate.code, "AI_RATE_LIMIT");

    const timeout = mapEvaluationProviderError(
      new ProviderAdapterError("timeout", "slow"),
      "developmentPlan",
    );
    assert.equal(timeout.statusCode, 504);
    assert.equal(timeout.code, "AI_TIMEOUT");
  });

  it("preserves domain error codes for generic provider failures", () => {
    const err = mapEvaluationProviderError(
      new ProviderAdapterError("provider", "boom"),
      "finalForm",
    );
    assert.equal(err.statusCode, 502);
    assert.equal(err.code, "FINAL_FORM_AI_ERROR");
  });
});