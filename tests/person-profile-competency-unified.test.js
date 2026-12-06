import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeLevelGap,
  mergeExpectedRows,
} from "../src/modules/person-profile/person-profile-competency-unified.service.js";

test("computeLevelGap returns null when either rank missing", () => {
  assert.equal(computeLevelGap(null, 4), null);
  assert.equal(computeLevelGap(2, null), null);
  assert.equal(computeLevelGap(null, null), null);
});

test("computeLevelGap returns signed difference", () => {
  assert.equal(computeLevelGap(2, 4), -2);
  assert.equal(computeLevelGap(4, 3), 1);
  assert.equal(computeLevelGap(3, 3), 0);
});

test("mergeExpectedRows keeps one row per competency with sources", () => {
  const map = mergeExpectedRows([
    {
      data: { competencyId: "c1", competencyName: "تحلیل داده" },
      provenance: {
        mergeRule: "MAX_LEVEL",
        finalLevelRank: 4,
        contributions: [
          { scope: "COMPANY", levelRank: 3 },
          { scope: "JOB", levelRank: 4, sourceEntityId: "job-1" },
        ],
      },
    },
    {
      data: { competencyId: "c1", competencyName: "تحلیل داده" },
      provenance: {
        finalLevelRank: 4,
        contributions: [{ scope: "POSITION", levelRank: 4 }],
      },
    },
  ]);

  assert.equal(map.size, 1);
  const row = map.get("c1");
  assert.equal(row.expected.rank, 4);
  assert.equal(row.expected.sources.length, 2);
});