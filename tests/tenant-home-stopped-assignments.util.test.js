import assert from "node:assert/strict";
import { test } from "node:test";
import { stoppedAssignmentsWhere } from "../src/modules/tenant-home/tenant-home-evaluation-insights.service.js";

test("stoppedAssignmentsWhere only includes CLOSED in active cycle scope", () => {
  const where = stoppedAssignmentsWhere({
    companyId: "cid",
    cycleId: "cycle-id",
  });
  assert.equal(where.companyId, "cid");
  assert.equal(where.cycleId, "cycle-id");
  assert.equal(where.status, "CLOSED");
});