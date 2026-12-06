import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BLOCKING_COMPETENCY_EXPECTATION_STATUSES,
  competencyHasBlockingReferences,
  DEPENDENCY_CATEGORY,
} from "../src/modules/competencies/competencyDependencies.js";

test("competencyHasBlockingReferences ignores level counts only", () => {
  assert.equal(
    competencyHasBlockingReferences({ levels: 3, companyCompetencies: 0 }),
    false,
  );
  assert.equal(
    competencyHasBlockingReferences({ levels: 0, jobCareerPathCompetencies: 1 }),
    true,
  );
});

test("superseded expectation lines do not block competency bank delete", () => {
  assert.equal(BLOCKING_COMPETENCY_EXPECTATION_STATUSES.includes("SUPERSEDED"), false);
  assert.equal(BLOCKING_COMPETENCY_EXPECTATION_STATUSES.includes("ACTIVE"), true);
});

test("dependency categories cover resolvable, review, and protected flows", () => {
  assert.equal(DEPENDENCY_CATEGORY.RESOLVABLE, "RESOLVABLE");
  assert.equal(DEPENDENCY_CATEGORY.REVIEW_REQUIRED, "REVIEW_REQUIRED");
  assert.equal(DEPENDENCY_CATEGORY.PROTECTED_HISTORICAL, "PROTECTED_HISTORICAL");
});