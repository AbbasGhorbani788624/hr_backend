import assert from "node:assert/strict";
import test from "node:test";
import { assertPublishPreflightAllowsPublish } from "../src/modules/org-structure-version/org-structure-version-publish-preflight.service.js";

test("assertPublishPreflightAllowsPublish throws ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED with details", () => {
  const preflight = {
    hasBlockingConflicts: true,
    critical: [{ kind: "TEST", severity: "critical", message: "blocked" }],
    warnings: [{ kind: "WARN", severity: "warning", message: "warn" }],
    applyPlan: { positions: { upsert: 1 } },
  };
  try {
    assertPublishPreflightAllowsPublish(preflight);
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error.code, "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED");
    assert.equal(error.statusCode, 409);
    assert.ok(error.details?.critical?.length === 1);
    assert.ok(error.details?.warnings?.length === 1);
    assert.ok(error.details?.applyPlan);
  }
});

test("assertPublishPreflightAllowsPublish passes when no blocking conflicts", () => {
  assertPublishPreflightAllowsPublish({
    hasBlockingConflicts: false,
    critical: [],
    warnings: [{ kind: "WARN", severity: "warning", message: "ok" }],
  });
});