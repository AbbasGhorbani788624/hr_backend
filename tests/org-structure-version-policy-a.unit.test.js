import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";
import { parseDate } from "../src/utils/dates.js";
import {
  PREFLIGHT_PHASE,
  resolveVersionPreflightStructuralDate,
} from "../src/modules/org-structure-version/org-structure-version-preflight-effective-dates.js";
import { ORG_STRUCTURE_VERSION_VALID_FROM_FUTURE } from "../src/modules/org-structure-version/org-structure-version-decree-valid-from.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const backendSrc = join(__dirname, "../src/modules/org-structure-version");

test("Policy A: PUBLISH and ACTIVATE preflight use calendar today (same dateIso)", () => {
  const version = {
    validFrom: parseDate("2020-03-01"),
    captureAsOfDate: parseDate("2026-01-01"),
  };
  const publish = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.PUBLISH,
  });
  const activate = resolveVersionPreflightStructuralDate(version, {
    phase: PREFLIGHT_PHASE.ACTIVATE,
  });
  assert.equal(publish.dateIso, activate.dateIso);
  assert.equal(publish.decreeValidFromIso, "2020-03-01");
  assert.match(publish.source, /CALENDAR_TODAY/);
  assert.equal(activate.source, "ACTIVATION_CALENDAR_TODAY");
});

test("Policy A: past decree validFrom does not change operational preflight date", () => {
  const past = resolveVersionPreflightStructuralDate(
    { validFrom: parseDate("2019-01-01"), captureAsOfDate: parseDate("2026-06-01") },
    { phase: PREFLIGHT_PHASE.PUBLISH },
  );
  assert.notEqual(past.dateIso, "2019-01-01");
  assert.equal(past.decreeValidFromIso, "2019-01-01");
});

test("Policy A: activate service uses calendar today for apply, not version.validFrom", () => {
  const activateSrc = readFileSync(join(backendSrc, "org-structure-version-activate.service.js"), "utf8");
  assert.match(activateSrc, /structuralEffectiveFrom = parseDate\(calendarTodayIso\(\)\)/);
  assert.doesNotMatch(activateSrc, /effectiveFrom:\s*version\.validFrom/);
});

test("Policy A: publish workflow does not apply snapshot to Live", () => {
  const workflowSrc = readFileSync(join(backendSrc, "org-structure-version-workflow.service.js"), "utf8");
  assert.doesNotMatch(workflowSrc, /applyOrgStructureSnapshotToLive/);
});

test("Policy A: publish uses operational preflight date (today) in transaction", () => {
  const workflowSrc = readFileSync(join(backendSrc, "org-structure-version-workflow.service.js"), "utf8");
  assert.match(workflowSrc, /operationalPreflightDate = parseDate\(calendarTodayIso\(\)\)/);
  assert.match(workflowSrc, /assertDecreeValidFromNotFuture/);
});

test("Policy A: future validFrom error code documented for publish/approve path", () => {
  const workflowSrc = readFileSync(join(backendSrc, "org-structure-version-workflow.service.js"), "utf8");
  const activateSrc = readFileSync(join(backendSrc, "org-structure-version-activate.service.js"), "utf8");
  const decreeSrc = readFileSync(
    join(backendSrc, "org-structure-version-decree-valid-from.js"),
    "utf8",
  );
  assert.match(workflowSrc, /assertDecreeValidFromNotFuture/);
  assert.match(activateSrc, /assertDecreeValidFromNotFuture/);
  assert.match(decreeSrc, new RegExp(ORG_STRUCTURE_VERSION_VALID_FROM_FUTURE));
});