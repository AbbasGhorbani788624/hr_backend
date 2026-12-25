import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS } from "../src/modules/departments/department-organizational-level.defaults.js";

test("default department organizational levels include operational ranks", () => {
  const names = new Set(
    DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS.map((row) => row.name),
  );
  for (const name of [
    "کارشناس مسئول",
    "مشاور",
    "کارمند",
    "کارگر",
  ]) {
    assert.ok(names.has(name), `missing default level: ${name}`);
  }
});

test("lead specialist ranks above specialist (lower rank number)", () => {
  const byCode = new Map(
    DEFAULT_DEPARTMENT_ORGANIZATIONAL_LEVELS.map((row) => [row.code, row.rank]),
  );
  assert.ok(
    byCode.get("LEAD_SPECIALIST") < byCode.get("SPECIALIST"),
    "کارشناس مسئول باید بالاتر از کارشناس باشد",
  );
});