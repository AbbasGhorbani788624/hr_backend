# Phase 7.1 — PositionJobLink Historical Interval Round-Trip Audit (read-only)

**Workflow under test:** Live → `from-live` Snapshot → Draft (optional) → Publish → Activation → Live.

**Constraints:** Code/schema/DB/tests not modified.

**Policy context (Phase 9 — Model A approved):** Behaviors below are **current-state snapshot semantics**, not defects, unless multi-interval rows in snapshot are corrupted by pair-level draft upsert (future hardening backlog).

---

## Executive summary

Under **Model A**, **full historical interval round-trip through the version artifact is not a product goal.** Capture keeps position–job intervals **valid on `captureAsOfDate`**; expired intervals stay on **Live**, not in each new snapshot. Draft link API models **one current requirement per position–job pair**. Activation syncs snapshot intent to Live; it does not replay every expired interval that was never captured.

**Compare** can detect missing interval rows **between two snapshots** (per-interval keys), not automatically against Live DB.

---

## Investigation answers (1–8)

### 1. Can Live contain multiple historical intervals for the same position–job pair?

**Yes (structural).** `PositionJobRequirement` has no unique constraint on `(companyId, positionId, jobId)` alone; multiple rows differ by `validFrom` / `validTo` (`schema.prisma` ~1141–1160, index on `(companyId, positionId, jobId, validFrom)`).

**Derived (assignments):** `listDerivedPositionJobLinks` can emit **multiple merged intervals per pair** when `asOfDate` is `null` (all assignment history). With a non-null `asOfDate`, only intervals **active on that date** are returned (`position-job-derived-links.service.js` ~147–161).

### 2. Can snapshot capture preserve all those intervals?

**No for the default `from-live` path.**

Capture calls (`live-structure-snapshot.capture.js` ~54–61):

- `listDerivedPositionJobLinks({ asOfDate: captureAsOfDate })` — skips non-active intervals on that date.
- `listStructuralPositionJobLinksOnDate({ asOfDate: captureAsOfDate })` — loads all company requirements then **filters** with `isIntervalValidOnDate(row, asOf)` (`position-job-requirement-query.service.js` ~27–49).

`listCompanyPositionJobRequirements` (all intervals, ordered) exists but is **not used** in capture.

Merge (`mergeStructuralAndDerivedPositionJobLinks`) dedupes by `(positionId, jobId, validFrom, validTo)`; structural wins. **No `source` field** is stored on snapshot rows.

**Result:** Only intervals overlapping `captureAsOfDate` enter `positionJobLinks` in the persisted snapshot.

### 3. Does Draft CRUD preserve multiple intervals or collapse to one per pair?

**Collapses to one row per pair** for API-driven edits.

- `upsertDraftPositionJobLink`: `findFirst` where `(versionId, companyId, positionEntityId, jobEntityId)` — **ignores `validFrom`**; updates that row or creates one (`org-structure-version-draft.service.js` ~1029–1064).
- `deleteDraftPositionJobLink`: `deleteMany` on the same pair key — removes **all** snapshot rows for that pair (~1092–1094).
- Deleting a draft **position** deletes all links with that `positionEntityId` (~143–148).

The snapshot **table** allows multiple rows per pair (no unique on pair; `createMany` in `snapshot-persist.js` ~168–182). Multiple intervals can exist only if inserted by initial capture/restore without a subsequent pair-level upsert.

### 4. Does snapshot persistence retain all intervals?

**Yes — whatever is in the capture payload.** `persistOrgStructureSnapshot` writes one DB row per interval in the array with distinct UUIDs. There is no merge at persist time. If capture omitted expired intervals, they are **never persisted**.

`loadOrgStructureVersionSnapshotContent` loads **all** rows via `findMany` (~291) and maps each interval into content (~250–258).

### 5. Does comparison detect missing historical intervals?

**Between two version snapshots: yes, per interval.**

`positionJobLinkKey` = `(positionEntityId, jobEntityId, validFrom, validTo)` (`org-structure-version-compare.service.js` ~363–370; comment: multiple intervals per pair allowed). `compareLinkCollections` reports **added / removed / changed** per key (`compare.util.js` ~209–255).

**Against Live:** compare only reads snapshot tables (`org-structure-version-compare.md`). Missing Live history vs snapshot is **not** a built-in compare mode.

Comparing **post-activate Live** to **pre-capture Live** via compare is indirect (would need two versions or external diff).

### 6. Does activation preserve all historical intervals?

**Partial — depends what reached the snapshot.**

`applySnapshotPositionJobLinksToLive` (`org-structure-version-apply-position-job-links.service.js`):

- Upserts each snapshot row by `(positionId, jobId, validFrom)`; updates `validTo` only.
- For pairs **present in snapshot**: closes Live rows **active on activation date** whose full interval key is **not** in the snapshot set (`validTo = activationDate - 1`).
- Does **not** `delete` requirement rows.
- Pairs **absent from snapshot** entirely: **no changes** to Live (unmanaged).

Implications:

| Live state | Snapshot content | After activation |
|------------|------------------|------------------|
| Expired historical rows, pair in snapshot with only current interval | Current interval only | Expired rows **unchanged** (not active on activation day → not closed) |
| Expired rows, pair **not** in snapshot | — | **Unchanged** (unmanaged) |
| Active row not in snapshot keys but pair managed | Missing that interval | **Closed** at activation−1 |
| Intervals never captured | — | Live **retains** them; snapshot/activate **do not round-trip** them |

Activation **does not backfill** intervals lost at capture.

### 7. Can Draft modification unintentionally remove historical information?

**Yes.**

| Action | Effect |
|--------|--------|
| Upsert link for pair | Updates **one** row (`findFirst`); other interval rows for same pair remain **orphaned** in DB (still in `content` API until cleaned) |
| Delete link for pair | Removes **all** interval rows for that pair from snapshot |
| Delete draft position | Removes all links for that position |
| Upsert sets `employeeCountAtCapture: 0` | Loses capture-time signal that link was assignment-derived |

Publish/activate without draft edits still lose history **at capture**, before draft.

### 8. Structural vs assignment-derived — distinguishable throughout?

| Stage | Distinguishable? |
|-------|------------------|
| Live structural | `PositionJobRequirement` rows; query tags `source: "STRUCTURAL"` (`position-job-requirement-query.service.js`) |
| Live derived | No separate table; computed from assignments; `listDerivedPositionJobLinks` has no `source` field (synthetic `id`) |
| Capture merge | Structural wins on same interval key; **not persisted** in snapshot |
| Snapshot row | Only `employeeCountAtCapture` hints derivation at capture time |
| Draft upsert | Forces `employeeCountAtCapture: 0` |
| Content / compare / activate | No `source` / `linkKind` field |
| Org structure API (post Phase 7) | Merged view sets `source: "STRUCTURAL"` on structural rows; derived rows lack STRUCTURAL tag (`org-structure.service.js`) |

Throughout versioning workflow, **structural vs derived is not reliably preserved**.

---

## Required scenarios (preserved / transformed / lost)

Legend: **P** preserved in snapshot through activate and reflected on Live structural table | **T** transformed | **L** lost from snapshot chain | **L\*** lost from round-trip fidelity (Live may still hold orphan rows).

Assume `from-live` with default `captureAsOfDate` = capture day, activate on a later day unless noted.

### S1 — One active interval (structural or derived-on-date)

| Step | Outcome |
|------|---------|
| Live | One row valid on capture date **P** |
| Capture | One snapshot interval **P** (derived may become sole row; `employeeCountAtCapture` from employees) |
| Draft | No edit **P** |
| Publish / persist | **P** |
| Activate | One upsert/create; Live matches snapshot interval **P** |

**Round-trip:** **Preserved** for the active interval. Derived-only link becomes structural Live row on activate ( **T** — semantic shift, not interval dates).

---

### S2 — One active plus multiple expired intervals (same pair)

| Step | Outcome |
|------|---------|
| Live | N structural rows (1 active, k expired) **P** on Live |
| Capture | **Only the active interval** (valid on `captureAsOfDate`) **L** for all expired |
| Snapshot DB | 1 row **L\*** vs original N |
| Draft upsert (if used) | Still at most one row per pair **L** if user replaces dates |
| Compare (old Live export vs new version) | Not automatic; snapshot vs older version with full history would show **removed** for each missing interval key |
| Activate | Snapshot has 1 interval; expired Live rows remain (not active on activation date) **P** on Live but **L\*** vs full history in snapshot |

**Round-trip:** **Lost** in snapshot chain for expired intervals; **Live orphan history may survive** unmanaged.

---

### S3 — Multiple non-overlapping historical intervals (only one active on capture day)

Same as S2: capture keeps **at most** intervals valid on capture date → typically **one** row. Older non-overlapping expired segments **L** in snapshot.

If **all** intervals are expired (none valid on capture day): capture may store **zero** rows for that pair **L** while Live still has history **L\*** (pair unmanaged on activate).

---

### S4 — Pair removed from current structure but present in historical Live records

Interpretation A: **No active link on capture day** (positions/jobs may still exist).

- Capture: pair absent from `positionJobLinks` **L** in snapshot.
- Activate: pair not in `pairsInSnapshot` → **no Live changes** **P** for historical `position_job_requirements` rows.
- **Round-trip:** Snapshot **does not contain** history; Live history **preserved** but **not represented** in version.

Interpretation B: User **deletes** link in Draft (`deleteDraftPositionJobLink`).

- Snapshot: all rows for pair removed **L**.
- Activate: unmanaged → Live structural history **unchanged** **P** (may contradict intent to “remove” link from approved structure).

---

### S5 — Current interval changes while historical intervals unchanged (on Live)

| Step | Outcome |
|------|---------|
| Live | Historical expired rows + one active row **P** |
| Capture | Only active interval (current bounds) **P** for current; expired **L** |
| Draft upsert new `validFrom`/`validTo` for pair | Updates single snapshot row **T**; orphan multi-row DB state possible |
| Activate | Upsert current key; close Live **active** rows for managed pair not in snapshot keys **T**; expired Live rows **P** |

**Round-trip:** **Current interval** can be **preserved/transformed** per snapshot; **unchanged historical intervals on Live** are **not copied** into snapshot (**L**). History on Live **may remain** but is **outside** version contract.

---

## Smallest safe architectural correction (recommendation only — not implemented)

**Goal:** Make snapshot ↔ activate round-trip **explicit** about interval history without silent loss.

1. **Capture (minimal fix):** In `captureLiveOrgStructureSnapshot`, load structural links via `listCompanyPositionJobRequirements` (all intervals), not `listStructuralPositionJobLinksOnDate`. For derived, either:
   - omit from version snapshot (structural-only versioning), or
   - call `listDerivedPositionJobLinks` with `asOfDate: null` when policy requires assignment history, with clear merge rules.

2. **Draft API (minimal fix):** Change upsert/delete keys to **`(positionEntityId, jobEntityId, validFrom)`** (and delete optional `validTo` in key if needed). Add `GET` list by pair; deprecate pair-only upsert. Prevent `findFirst` collapse.

3. **Optional one column:** `linkSource` enum (`STRUCTURAL` | `DERIVED_CAPTURE`) on `OrgStructureVersionPositionJobLink` for audit—not required if snapshots are structural-only.

4. **Document product rule:** Versioned links are **structural** `position_job_requirements` history; assignment-derived intervals are **informational at capture** unless copy policy says otherwise.

5. **Compare / preflight:** Already interval-keyed; no change required once capture and draft retain multiple rows.

**Do not** fix by activate-time “pull from Live” backfill without snapshot source of truth—that would violate version immutability.

---

## File references (verified)

| Topic | Path |
|-------|------|
| Capture + merge | `src/modules/org-structure-version/live-structure-snapshot.capture.js` |
| Structural as-of vs all | `src/modules/position-job-requirements/position-job-requirement-query.service.js` |
| Derived intervals + asOf filter | `src/modules/org-structure/position-job-derived-links.service.js` |
| Persist / load | `snapshot-persist.js`, `org-structure-version.service.js` |
| Draft upsert/delete | `org-structure-version-draft.service.js` |
| Compare keys | `org-structure-version-compare.service.js` |
| Activate sync | `org-structure-version-apply-position-job-links.service.js` |
| Snapshot model | `prisma/schema.prisma` `OrgStructureVersionPositionJobLink` |
| Live model | `prisma/schema.prisma` `PositionJobRequirement` |

---

## Phase 7.1 checklist

- [x] Live multi-interval capability documented  
- [x] Capture limitation documented  
- [x] Draft collapse documented  
- [x] Persist/load/compare/activate behavior documented  
- [x] Structural vs derived documented  
- [x] Five scenarios assessed  
- [x] Smallest correction outlined  
- [x] No implementation  

**End of audit.**