import assert from "node:assert/strict";
import test from "node:test";
import { parseDate } from "../src/utils/dates.js";
import {
  PREFLIGHT_PHASE,
  buildPreflightDatePolicyNotes,
  resolveVersionPreflightStructuralDate,
} from "../src/modules/org-structure-version/org-structure-version-preflight-effective-dates.js";

const versionBase = {
  validFrom: null,
  captureAsOfDate: parseDate("2026-06-01"),
};

test("DRAFT phase uses captureAsOfDate when validFrom absent and no query override", () => {
  const resolved = resolveVersionPreflightStructuralDate(versionBase, {
    phase: PREFLIGHT_PHASE.DRAFT,
  });
  assert.equal(resolved.dateIso, "2026-06-01");
  assert.equal(resolved.source, "CAPTURE_AS_OF_DATE");
});

test("DRAFT phase prefers query effectiveFrom over capture", () => {
  const resolved = resolveVersionPreflightStructuralDate(versionBase, {
    phase: PREFLIGHT_PHASE.DRAFT,
    queryEffectiveFrom: "2026-12-01",
  });
  assert.equal(resolved.dateIso, "2026-12-01");
  assert.equal(resolved.source, "QUERY_EFFECTIVE_FROM");
});

test("DRAFT phase uses version validFrom when set and no query", () => {
  const resolved = resolveVersionPreflightStructuralDate(
    { ...versionBase, validFrom: parseDate("2027-01-15") },
    { phase: PREFLIGHT_PHASE.DRAFT },
  );
  assert.equal(resolved.dateIso, "2027-01-15");
  assert.equal(resolved.source, "VERSION_VALID_FROM");
  assert.equal(resolved.isFutureValidFrom, true);
});

test("PUBLISH phase requires validFrom and uses calendar today for operational preflight (Policy A)", () => {
  const resolved = resolveVersionPreflightStructuralDate(
    { ...versionBase, validFrom: parseDate("2020-02-01") },
    { phase: PREFLIGHT_PHASE.PUBLISH },
  );
  assert.notEqual(resolved.dateIso, "2020-02-01");
  assert.equal(resolved.decreeValidFromIso, "2020-02-01");
  assert.match(resolved.source, /PUBLISH_OPERATIONAL_READINESS_CALENDAR_TODAY/);
});

test("PUBLISH phase throws when validFrom missing", () => {
  assert.throws(
    () =>
      resolveVersionPreflightStructuralDate(versionBase, {
        phase: PREFLIGHT_PHASE.PUBLISH,
      }),
    (error) => error.code === "ORG_STRUCTURE_VERSION_MISSING_VALID_FROM",
  );
});

test("ACTIVATE phase always uses calendar today source", () => {
  const resolved = resolveVersionPreflightStructuralDate(
    { ...versionBase, validFrom: parseDate("2020-01-01") },
    { phase: PREFLIGHT_PHASE.ACTIVATE },
  );
  assert.equal(resolved.source, "ACTIVATION_CALENDAR_TODAY");
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(resolved.dateIso));
});

test("buildPreflightDatePolicyNotes documents decree metadata vs operational readiness", () => {
  const operational = {
    dateIso: "2026-12-27",
    source: "PUBLISH_OPERATIONAL_READINESS_CALENDAR_TODAY",
  };
  const notes = buildPreflightDatePolicyNotes({
    draftStructural: operational,
    activationStructural: {
      dateIso: "2026-12-27",
      source: "ACTIVATION_CALENDAR_TODAY",
    },
    versionValidFromIso: "2020-03-01",
  });
  assert.equal(notes.draftStructuralCheck.applyEffectiveAsOf, "2026-12-27");
  assert.equal(notes.activationReadinessCheck.applyEffectiveAsOf, "2026-12-27");
  assert.equal(notes.decreeValidFrom?.dateIso, "2020-03-01");
  assert.equal(notes.futureValidFromNote, null);
});