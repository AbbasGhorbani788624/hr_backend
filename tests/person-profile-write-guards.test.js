import assert from "node:assert/strict";
import { test } from "node:test";
import { forbidSelfPerformanceWrite } from "../src/modules/person-profile/person-profile-assignment.guard.js";

test("employees cannot submit personal performance", async () => {
  await assert.rejects(forbidSelfPerformanceWrite(), {
    code: "PERSONAL_PERFORMANCE_INPUT_FORBIDDEN",
  });
});
