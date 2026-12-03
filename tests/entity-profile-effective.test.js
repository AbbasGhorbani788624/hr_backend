import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isEntityProfileEffectiveOnDate,
  selectEntityProfileForAsOfDate,
} from "../src/modules/profile-resolution/entity-profile-effective.js";

test("isEntityProfileEffectiveOnDate honors effectiveFrom and effectiveTo", () => {
  const profile = {
    status: "ACTIVE",
    effectiveFrom: new Date("2024-01-01"),
    effectiveTo: new Date("2024-06-30"),
    activatedAt: new Date("2024-01-01"),
  };
  assert.equal(isEntityProfileEffectiveOnDate(profile, "2023-12-31"), false);
  assert.equal(isEntityProfileEffectiveOnDate(profile, "2024-03-01"), true);
  assert.equal(isEntityProfileEffectiveOnDate(profile, "2024-07-01"), false);
});

test("selectEntityProfileForAsOfDate picks superseded row before successor activation", () => {
  const oldProfile = {
    id: "p-old",
    version: 1,
    status: "SUPERSEDED",
    activatedAt: new Date("2024-01-01"),
    effectiveFrom: null,
    effectiveTo: null,
  };
  const newProfile = {
    id: "p-new",
    version: 2,
    status: "ACTIVE",
    activatedAt: new Date("2024-07-01"),
    effectiveFrom: null,
    effectiveTo: null,
  };

  const early = selectEntityProfileForAsOfDate(
    [oldProfile, newProfile],
    "2024-03-01",
  );
  assert.equal(early?.id, "p-old");

  const later = selectEntityProfileForAsOfDate(
    [oldProfile, newProfile],
    "2024-08-01",
  );
  assert.equal(later?.id, "p-new");
});