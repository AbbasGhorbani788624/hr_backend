import assert from "node:assert/strict";
import test from "node:test";
import { parseDate } from "../src/utils/dates.js";
import {
  normalizeIncomingDraftPositionRelations,
  validateDraftPositionRelationRows,
} from "../src/modules/org-structure-version/org-structure-version-draft-position-relations.validation.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const asOf = parseDate("2026-12-27");

const row = (parentId, childId, overrides = {}) => ({
  entityId: overrides.entityId ?? `rel-${parentId}-${childId}`,
  parentPositionEntityId: parentId,
  childPositionEntityId: childId,
  parentPositionTitle: "P",
  childPositionTitle: "C",
  relationType: "MANAGERIAL",
  isPrimary: true,
  startDate: asOf,
  endDate: null,
  status: "ACTIVE",
  ...overrides,
});

test("normalizeIncoming rejects REPORTING relations", () => {
  assert.throws(
    () =>
      normalizeIncomingDraftPositionRelations([
        {
          parentPositionEntityId: "a",
          childPositionEntityId: "b",
          relationType: "REPORTING",
          isPrimary: true,
        },
      ]),
    (error) => error.code === "DRAFT_POSITION_RELATION_NOT_ALLOWED",
  );
});

test("normalizeIncoming defaults omitted type to MANAGERIAL primary", () => {
  const normalized = normalizeIncomingDraftPositionRelations([
    { parentPositionEntityId: "a", childPositionEntityId: "b" },
  ]);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].relationType, "MANAGERIAL");
  assert.equal(normalized[0].isPrimary, true);
});

test("validate accepts valid managerial hierarchy", () => {
  const rows = [row("ceo", "mgr"), row("mgr", "staff")];
  assert.doesNotThrow(() => validateDraftPositionRelationRows(rows, { asOfDate: asOf }));
});

test("validate rejects self-reference", () => {
  assert.throws(
    () => validateDraftPositionRelationRows([row("p1", "p1")], { asOfDate: asOf }),
    (error) => error.code === "DRAFT_POSITION_RELATION_SELF_REFERENCE",
  );
});

test("validate rejects duplicate primary manager for same child", () => {
  const rows = [row("p1", "child"), row("p2", "child")];
  assert.throws(
    () => validateDraftPositionRelationRows(rows, { asOfDate: asOf }),
    (error) => error.code === "DRAFT_POSITION_MANAGERIAL_PRIMARY_CONFLICT",
  );
});

test("validate rejects circular managerial hierarchy", () => {
  const rows = [row("p1", "p2"), row("p2", "p1")];
  assert.throws(
    () => validateDraftPositionRelationRows(rows, { asOfDate: asOf }),
    (error) => error.code === "DRAFT_POSITION_MANAGERIAL_CYCLE",
  );
});

test("validate rejects duplicate active edge with same parent and child", () => {
  const rows = [row("p1", "p2"), row("p1", "p2", { entityId: "rel-dup" })];
  assert.throws(
    () => validateDraftPositionRelationRows(rows, { asOfDate: asOf }),
    (error) => error.code === "DRAFT_POSITION_RELATION_DUPLICATE_EDGE",
  );
});

test("replaceDraftPositionRelations validates before deleteMany (ordering)", () => {
  const servicePath = join(
    dirname(fileURLToPath(import.meta.url)),
    "../src/modules/org-structure-version/org-structure-version-draft.service.js",
  );
  const source = readFileSync(servicePath, "utf8");
  const validatePos = source.indexOf("validateDraftPositionRelationRows(rows");
  const deletePos = source.indexOf("orgStructureVersionPositionRelation.deleteMany", validatePos);
  assert.ok(validatePos > 0);
  assert.ok(deletePos > validatePos);
});