# Organization Structure Snapshot — History Semantics Policy (Phase 9)

**Status:** **Approved** — Model A (Phase 9, stakeholder confirmation). Documentation updates in progress; capture/activation logic **unchanged**; API hardening deferred.

### Formal approval (Phase 9 scope)

**Decision:** **Model A — Current-state snapshot.**

**Three architectural invariants:**

1. **Snapshot remains independent and immutable** once published — subsequent Live changes must not alter rows in `org_structure_version_*` for older versions.
2. **Live is the operational history reference** — reconstructing what *actually* held on a past calendar date requires Live interval tables and temporal as-of views, not the snapshot alone.
3. **Snapshot meaning is explicit** — a version is **not** a full archive of every expired relationship from prior eras; it is the **intended organizational structure at a reference time** (`captureAsOfDate`, draft edits, then frozen at publish).

**Approved work in Phase 9:**

| Item | Status |
|------|--------|
| Architectural decision | **Approved (Model A)** |
| Schema change | **Out of scope** |
| Capture logic change | **Out of scope** |
| Activation logic change | **Out of scope** |
| Document version semantics | **Required** (see §7.1) |
| Hardening (orphan/multi-interval draft links) | **Future backlog** |
| Model B (full-history snapshot) | **Out of scope** |

**Original analysis** (read-only phase) below remains valid as rationale.

**Context:** Final audit ([`org-structure-versioning-final-audit.md`](./org-structure-versioning-final-audit.md)) flagged as-of capture and one-row-per-pair draft links. This document decides whether those behaviors are **defects** or **intentional semantics**.

---

## 1. Problem statement

When a company creates a new **organization structure version**, should the snapshot include:

- **Model A — Current-state:** relationships and attributes that represent the **intended organizational structure at a reference date** (typically `captureAsOfDate`, with Policy A operational apply on activation day), or  
- **Model B — Full-history:** **every** historical interval of every versioned relationship, including relationships that had already ended before capture?

The answer must be consistent for:

| Relationship / data | Live storage | Snapshot today | Draft pattern |
|---------------------|--------------|----------------|---------------|
| Position ↔ Job links | `position_job_requirements` (interval rows) | As-of active intervals only | One upsert per position–job **pair** |
| Position managerial relations (primary) | `position_relations` (`startDate`/`endDate`) | Active on `captureAsOfDate` only (`includeHistory: false`) | `replaceDraftPositionRelations` (set replacement) |
| Departments / positions / jobs | Master + `*_structure_interval` SCD2 | `build*AsOfView` at capture date | Entity CRUD (current snapshot row per entity) |
| Position facets (resp/auth/cond) | Interval tables | `listCompanyPositionFacetsOnDate` at capture | Embedded in position JSON on snapshot |
| Version metadata | `org_structure_versions` | `captureAsOfDate`, decree `validFrom` | N/A |

**Live** remains the **system of record for operational interval history** (rows are closed, not deleted, on activate). **Versions** are **immutable snapshots of intent** once published.

---

## 2. Model A — Current-state snapshot

### Definition

A published version is a **frozen picture of what the organization should look like** for versioning purposes at:

- **Capture reference:** `captureAsOfDate` (from-live / from-blank default), and  
- **Operational readiness / apply:** calendar **today** at preflight and activation (Policy A).

Historical intervals that are **not active on the reference date** are **out of scope** for the version. They may still exist on Live tables from past operations.

### Evidence in current implementation (not asserted as accidental)

| Mechanism | File / behavior |
|-----------|-----------------|
| Departments, positions, jobs | `live-structure-snapshot.capture.js` → `buildDepartmentsAsOfView`, `buildPositionsAsOfView`, `buildJobsAsOfView` |
| Managerial relations | `includeHistory: false` + `listManagerialRelations` filter `isRelationActiveOnDate` |
| Position–job links | `listStructuralPositionJobLinksOnDate` + derived links with `asOfDate: captureAsOfDate` |
| Facets | `listCompanyPositionFacetsOnDate(..., statusFilter: "ACTIVE")` |
| Activate | Opens/closes Live intervals at **activation day**; does not import expired snapshot rows that were never captured |

### Evaluation

| Criterion | Assessment |
|-----------|------------|
| **1. Snapshot schema** | **Compatible.** Tables allow multiple interval rows per pair, but product can **choose** to store only current-intent rows. No migration required for Model A. |
| **2. Draft CRUD** | **Compatible.** One link per pair and relation **replace** match editing **current intent**, not a full interval editor. |
| **3. Publish / activation** | **Compatible.** Publish is legal freeze; activate reconciles Live **current** managed relationships to snapshot; expired Live rows outside snapshot keys often **untouched** (by design). |
| **4. Historical reconstruction** | **Partial.** A published version reconstructs **intended structure at its reference frame**, not full Live interval archive. **Live** + interval tables reconstruct operational history. |
| **5. Compare** | **Compatible.** Compares two **intended** snapshots; missing expired intervals in both versions are symmetric. Per-interval keys work when multiple rows exist (from-base, edge cases). |
| **6. Integrity / rollback** | **Strong.** Smaller snapshots; less risk of activate closing/deleting the wrong historical row. Rollback = activate another published version, not replay full interval log. |
| **7. UI / API complexity** | **Low.** Draft editors reason about “who reports to whom now” and “which job fits this position now.” |
| **8. Accidental history edit** | **Lower.** Users do not delete ancient interval rows from a version they thought was “current only.” |
| **9. P–J vs relations consistency** | **Alignable.** Both are as-of at capture; both use activation-day semantics for managed Live reconciliation. |

### Model A — Concrete scenarios

**S1 — Relationship ended before capture date**

- Live: expired `position_job_requirements` row and/or ended managerial relation.  
- **Capture:** Row **absent** from snapshot (not active on `captureAsOfDate`).  
- **Draft:** No row unless author adds new intent.  
- **Activate:** Pair may be **unmanaged** if absent from snapshot → **Live history preserved**.  
- **New from-live after prior activation:** New snapshot reflects **current** Live only; ended relationship not re-copied into version.

**S2 — Relationship active at capture date**

- **Capture:** Present with current `validFrom`/`validTo` or relation `startDate`/`endDate`.  
- **Activate:** Upsert/update; close other **active** managed Live intervals for that key not in snapshot.

**S3 — Relationship added in Draft**

- New snapshot row (link upsert or relation in replace set).  
- **Activate:** Creates Live row or relation; interval opens on activation day for structural SCD2 fields.

**S4 — Relationship removed in Draft**

- Link: `deleteDraftPositionJobLink` removes pair from snapshot.  
- **Activate:** If pair not in snapshot → **unmanaged**; Live structural history may remain (may or may not match “removal” intent — see risks).  
- Relation: removed from snapshot set → active managed relation may be **closed** at activation−1.

**S5 — Repeated activation (reapply)**

- Same snapshot; apply idempotency for unchanged keys; structural intervals may roll again at new activation day (Policy A).

**S6 — New version from Live after previous activation**

- Capture reads **current** Live + as-of relationships; prior version’s snapshot is unchanged archive; Live holds cumulative history.

---

## 3. Model B — Full-history snapshot

### Definition

Each version embeds a **complete copy** of all interval rows (active and expired) for every versioned relationship, so that the snapshot alone is sufficient to reconstruct **all** relationship history without reading Live.

### Evaluation

| Criterion | Assessment |
|-----------|------------|
| **1. Snapshot schema** | **Physically capable** (multiple rows per pair already allowed). **Semantically underspecified** (no `linkSource`, interval identity on draft delete). |
| **2. Draft CRUD** | **Incompatible today.** Pair-level upsert/delete **collapses or wipes** history; relations use replace, not interval editor. |
| **3. Publish / activation** | **Requires redesign.** Apply must not close Live intervals that exist historically but are absent from snapshot; must merge/reconcile full sets; high risk of double-close or gaps. |
| **4. Historical reconstruction** | **Strong from snapshot alone** — if capture and activate are perfect. |
| **5. Compare** | **Heavier** but already per-interval keys; noise from large interval sets. |
| **6. Integrity / rollback** | **Higher risk.** Editing draft could drop historical rows; activate could mis-close intervals; rollback semantics ambiguous (which historical row is authoritative?). |
| **7. UI / API complexity** | **High.** Interval timelines per pair, overlap validation, primary manager history, etc. |
| **8. Accidental history modification** | **High.** One delete pair = all intervals gone from version. |
| **9. P–J vs relations consistency** | **Requires unified interval CRUD** for both; facets and SCD2 entity intervals need a coherent rule (snapshot all facet intervals too?). |

### Model B — Same scenarios (summary)

| Scenario | Model B expectation |
|----------|---------------------|
| Ended before capture | Rows **must** be in snapshot (capture loads full history) |
| Active at capture | Row present |
| Added in Draft | New interval row with explicit bounds |
| Removed in Draft | Specific interval retired or removed from snapshot with explicit rule |
| Repeated activation | Idempotent replay of **all** intervals — complex |
| From-live after activation | Snapshot duplicates **entire** Live link/relation history |

---

## 4. Three layers (required distinction)

| Layer | Role | Model A | Model B |
|-------|------|---------|---------|
| **Live operational tables** | Authoritative **running** history (SCD2, closed intervals) | Source of truth for **past** operational facts | Same |
| **Published snapshot** | **Immutable intended structure** for a version | **Current-state** at reference / policy | **Full interval archive** |
| **Reconstruction “as of” past** | What did we intend / what was live on date D? | Intended: **published snapshot** + `captureAsOfDate` / decree metadata; operational past: **Live intervals** + temporal views | Intended + relationship history: **snapshot** if complete |

**Model A does not “lose” history** when history is defined as **Live operational data**. It **does not copy** all historical relationship rows into every new version — that is a **product choice**, not an implementation bug.

**Model B** would make the **snapshot** the archival system of record for relationship history, duplicating Live.

---

## 5. Other interval-based structures

Under **Model A** (current code):

- **Entity attributes** (department name, job title, position capacity): snapshot stores **as-of values**; Live keeps `*_structure_interval` history; activate rolls at activation day.  
- **Position facets:** captured **active on date**, not full facet interval history.  
- **Assignments (employees):** never in snapshot; preflight reads Live; activate does not mutate assignments.

Extending **Model B** would require a policy for **each** of these (facet intervals, job structure intervals, etc.) or an explicit exclusion list — otherwise the model is inconsistent.

---

## 6. Recommendation

### **Adopt Model A — Current-state snapshot** as the official product semantics for the current release.

**Rationale (aligned with priorities):**

| Priority | Model A |
|----------|---------|
| Reliable operational history | **Live** interval tables remain authoritative; activate closes/opens without requiring snapshot to list every past row |
| Simple draft editing | Matches pair-level link and relation replace |
| Immutable published versions | Smaller, clear “intent at capture/reference” artifact |
| No silent loss of **operational** history | Expired Live rows not in snapshot are **not deleted** by activate when unmanaged; risk is **misinterpretation**, not silent DB wipe |
| Consistent P–J and relations | Both as-of capture, both reconciled on activation day |

**Model B** is deferred unless the business requires **legal/audit export of full relationship timelines inside each version artifact** without querying Live.

**Reclassify final audit items:**

- F-PJL-1 / F-ACT-2 (as-of capture) → **Expected under Model A**; document, do not “fix” by full capture without product sign-off.  
- F-PJL-2 (draft one per pair) → **Expected under Model A** for **current intent**; defect only if multi-interval rows are stored in snapshot and then corrupted by upsert (edge case: from-base with multiple rows — **harden** with validation or interval-keyed API).

---

## 7. Required changes if Model A is approved (documentation + hardening only)

**No schema change strictly required.** Implementation work is **clarification and guardrails**, not full-history capture.

### 7.1 Documentation (mandatory)

- Update [`org-structure-versioning.md`](./org-structure-versioning.md) with a **Snapshot history policy** section: Model A definition, three layers table, what from-live includes/excludes.
- Update [`org-structure-apply-snapshot.md`](./org-structure-apply-snapshot.md): unmanaged pairs vs managed pairs; historical Live rows not in snapshot.
- Update [`org-structure-position-job-link-round-trip-audit-phase7-1.md`](./org-structure-position-job-link-round-trip-audit-phase7-1.md) preamble: behaviors classified as **by design** under Model A.
- User-facing copy (already partly done in Phase 8A): version = decree + snapshot intent; Live history = operational store.

### 7.2 API / validation (recommended)

| Change | Purpose |
|--------|---------|
| Document draft position–job link as **“current requirement for pair”** not interval timeline editor | Sets expectations |
| On draft link upsert, **reject or merge** if snapshot already has **multiple** interval rows for same pair (409 + list rows) | Prevents silent orphan intervals from from-base |
| Optional: `GET draft/position-job-links?positionId&jobId` returning **single** effective row for Model A | Clear contract |
| Document `replaceDraftPositionRelations` as full **current** managerial primary set | Parity with links |

### 7.3 Capture (optional clarifications — not full history)

| Change | Purpose |
|--------|---------|
| Persist `captureAsOfDate` prominently in API responses (already on version) | Reference date explicit |
| Do **not** switch to `listCompanyPositionJobRequirements` without product approval | That would be Model B |

### 7.4 Activation / preflight (optional)

| Change | Purpose |
|--------|---------|
| When snapshot removes a pair from managed set, document that **removal intent** may require explicit “close active structural link” policy vs unmanaged preservation | Close gap on S4 removal semantics for links |
| Preflight warning if Live has **active** structural link for pair absent from snapshot (informational under Model A) | Surfaces removal vs preserve |

### 7.5 What **not** to do under Model A

- Do not require full interval capture for controlled testing of versioning **unless** scope changes to Model B.  
- Do not treat compare “removed” interval vs Live as defect when Live retains expired rows by design.

---

## 8. Required changes if Model B were approved later (reference only)

1. **Capture:** Full structural link history (`listCompanyPositionJobRequirements`); managerial relations `includeHistory: true`; policy for derived links; facet intervals.  
2. **Draft:** Interval-keyed CRUD `(position, job, validFrom)` and relation interval editor; list/history endpoints.  
3. **Snapshot schema:** Optional `linkSource`, interval identity, constraints preventing overlap per pair.  
4. **Activate:** Reconcile algorithm that never drops uncaptured Live history; idempotent multi-interval sync; extensive tests.  
5. **Compare / UI:** Timeline views, overlap validation, bulk interval management.  
6. **Migration / data:** Backfill not applicable to snapshots; forward-only from approval date.

**Effort:** Large cross-cutting program — not a Phase 7.1 patch.

---

## 9. Decision summary

| Question | Decision |
|----------|----------|
| Should a new version preserve **all** historical relationship intervals? | **No** (Model A). |
| Should it preserve **structure and relationships active at the version reference frame**? | **Yes**. |
| Where is full operational history? | **Live** interval tables and temporal views. |
| What does an old published version reconstruct? | **Intended organizational structure** frozen at publish time, referenced from `captureAsOfDate` and snapshot content — **not** a full archive of every past link/relation interval unless Live is consulted. |

**Approved recommendation:** **Model A — Current-state snapshot.**

**Implementation:** Proceed with §7 documentation and recommended guardrails when authorized. **Do not** implement Model B or full-history capture without a new product phase.

---

## 10. References (code inspected)

- `live-structure-snapshot.capture.js` — as-of views, `includeHistory: false`, facet on date  
- `position-job-requirement-query.service.js` — `listStructuralPositionJobLinksOnDate` vs `listCompanyPositionJobRequirements`  
- `position-job-derived-links.service.js` — as-of filter  
- `position-relation.service.js` — `listManagerialRelations`  
- `org-structure-version-draft.service.js` — link upsert/delete by pair  
- `org-structure-version-apply-position-job-links.service.js` — managed pairs, close active only  
- `org-structure-version-apply-snapshot.service.js` — `applyPositionRelations`  
- [`org-structure-versioning-final-audit.md`](./org-structure-versioning-final-audit.md)  
- [`org-structure-position-job-link-round-trip-audit-phase7-1.md`](./org-structure-position-job-link-round-trip-audit-phase7-1.md)