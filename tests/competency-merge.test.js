import assert from "node:assert/strict";
import { test } from "node:test";
import { mergeCompetencyContributions } from "../src/modules/competency-effective/competency-merge.js";

const base = (overrides) => ({
  lineId: "line-1",
  competencyId: "cmp-1",
  competencyName: "Skill",
  competencyCode: "S1",
  levelId: "lvl-1",
  levelRank: 1,
  source: "ADMIN",
  scope: "COMPANY",
  ownerId: "company-1",
  profileId: "prof-1",
  profileVersion: 1,
  relationshipType: "INHERITED",
  propagationId: null,
  sourceEntity: "COMPANY",
  sourceEntityId: "company-1",
  ...overrides,
});

test("mergeCompetencyContributions dedupes by competency and picks max level", () => {
  const merged = mergeCompetencyContributions([
    base({ lineId: "l1", levelId: "lvl-1", levelRank: 2, relationshipType: "INHERITED" }),
    base({
      lineId: "l2",
      levelId: "lvl-2",
      levelRank: 4,
      scope: "POSITION",
      sourceEntity: "POSITION",
      ownerId: "pos-1",
      relationshipType: "DIRECT",
    }),
  ]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].data.levelId, "lvl-2");
  assert.equal(merged[0].relationshipType, "MERGED");
  assert.equal(merged[0].provenance.contributions.length, 2);
  assert.equal(merged[0].provenance.mergeRule, "MAX_LEVEL");
});

test("mergeCompetencyContributions preserves deterministic order", () => {
  const merged = mergeCompetencyContributions([
    base({ competencyId: "b-cmp", lineId: "l-b" }),
    base({ competencyId: "a-cmp", lineId: "l-a" }),
  ]);
  assert.deepEqual(
    merged.map((row) => row.data.competencyId),
    ["a-cmp", "b-cmp"],
  );
});