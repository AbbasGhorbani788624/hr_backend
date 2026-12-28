import assert from "node:assert/strict";
import test from "node:test";
import { createError } from "../src/errors/error.js";
import { rethrowOrgStructureActivationLockError } from "../src/modules/org-structure-version/org-structure-version-activate.service.js";

test("rethrowOrgStructureActivationLockError preserves preflight 409", () => {
  const original = createError(
    "انتشار به‌دلیل تعارض‌های بحرانی ممکن نیست",
    409,
    "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED",
    { critical: [{ kind: "TEST" }] },
  );
  try {
    rethrowOrgStructureActivationLockError(original);
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error, original);
    assert.equal(error.statusCode, 409);
    assert.equal(error.code, "ORG_STRUCTURE_PUBLISH_PREFLIGHT_BLOCKED");
    assert.ok(error.details?.critical);
  }
});

test("rethrowOrgStructureActivationLockError preserves other known app errors", () => {
  const original = createError("نسخه پیدا نشد", 404, "ORG_STRUCTURE_VERSION_NOT_FOUND");
  try {
    rethrowOrgStructureActivationLockError(original);
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error, original);
    assert.equal(error.statusCode, 404);
  }
});

test("rethrowOrgStructureActivationLockError wraps unknown errors as 500", () => {
  try {
    rethrowOrgStructureActivationLockError(new Error("db exploded"));
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error.statusCode, 500);
    assert.equal(error.code, "ORG_STRUCTURE_ACTIVATION_FAILED");
    assert.match(error.message, /db exploded/);
  }
});