import assert from "node:assert/strict";
import test from "node:test";
import {
  assertOrgStructureVersionDraftEditable,
  isOrgStructureVersionDraftEditable,
} from "../src/modules/org-structure-version/org-structure-version-lock.util.js";

test("PROPOSED is draft-editable", () => {
  assert.equal(isOrgStructureVersionDraftEditable("PROPOSED"), true);
  assert.doesNotThrow(() => assertOrgStructureVersionDraftEditable("PROPOSED"));
});

test("APPROVED is not draft-editable", () => {
  assert.equal(isOrgStructureVersionDraftEditable("APPROVED"), false);
  try {
    assertOrgStructureVersionDraftEditable("APPROVED");
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error.code, "ORG_STRUCTURE_VERSION_DRAFT_LOCKED");
    assert.equal(error.statusCode, 409);
  }
});

test("PUBLISHED is not draft-editable", () => {
  try {
    assertOrgStructureVersionDraftEditable("PUBLISHED");
    assert.fail("expected throw");
  } catch (error) {
    assert.equal(error.code, "ORG_STRUCTURE_VERSION_DRAFT_LOCKED");
  }
});