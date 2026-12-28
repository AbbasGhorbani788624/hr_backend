# Phase 8 — Organization Structure Effective-Date Policy Audit

**Scope:** Read-only audit and policy recommendation. **No implementation** in this phase.

**Date:** 2025-12-27 (audit performed against current `E:\hr\backend` + `E:\hr\frontend` tree).

---

## 1. Current verified behavior (with file references)

### 1.1 Schema and field meanings

| Field / table | Role | Constraints / notes |
|---------------|------|----------------------|
| `OrgStructureVersion.captureAsOfDate` | Date live structure was captured into the snapshot | Required on create; used as draft-validation fallback when `validFrom` absent (`schema.prisma` ~1409–1410; `org-structure-version.service.js` create paths). |
| `OrgStructureVersion.validFrom` | Set on **approve** from request body `effectiveFrom`; documented as **official decree validity start**, not structural apply date | Nullable until approve; `validTo` set on **SUPERSEDED** = new version’s `validFrom` (exclusive end) (`workflow.service.js` approve; `supersede.service.js` comments + `assertSupersedeInterval`). |
| `OrgStructureVersion.validTo` | End of **legal** validity for superseded published versions | Not used for Live interval rollover. |
| `OrgStructureVersion.publishedAt` | Wall-clock publish timestamp | Independent of `validFrom`. |
| `OrgStructureVersion.operationalAppliedAt` | Wall-clock last successful activate/reapply | Independent of `validFrom` (`activate.service.js` ~145–148). |
| Live `*_structure_interval` tables | SCD2 snapshots for dept/job/position attributes | `validFrom` inclusive, `validTo` exclusive (`date-interval.js`). Rollover driven by apply’s `effectiveFrom` (`structure-intervals.service.js` `rolloverInterval` / `closeOpenInterval`). |
| `PositionRelation` | `startDate` / `endDate` (not named `validFrom`) | Apply **copies snapshot dates**; only **closing** orphan managed relations uses activation date − 1 day (`apply-snapshot.service.js` `applyPositionRelations`). |
| `PositionJobRequirement` | `validFrom` / `validTo` on structural position–job links | Apply upserts snapshot intervals; removals close with activation date − 1 (`apply-position-job-links.service.js`). |
| Snapshot `OrgStructureVersionPositionJobLink` | Denormalized link rows | Preflight uses preflight `effectiveDate` as `asOfDate` (`publish-preflight.service.js` + `snapshot-position-job-links.validation.js`). |

**Approve** requires `effectiveFrom`, validates interval bounds only (no “not in future/past” rule):

```71:93:backend/src/modules/org-structure-version/org-structure-version-workflow.service.js
export const approveOrgStructureVersion = async (
  ...
  if (!effectiveFrom) {
    throw createError(..., "ORG_STRUCTURE_VERSION_EFFECTIVE_FROM_REQUIRED");
  }
  const effectiveFromDate = parseDate(effectiveFrom);
  assertValidIntervalBounds({ validFrom: effectiveFromDate, validTo: null });
  ...
  validFrom: effectiveFromDate,
```

**Publish** does not touch Live tables; runs preflight with **`version.validFrom`** (can be in the future); supersedes other `PUBLISHED` rows (`workflow.service.js` ~228–260). `operationalOrgStructureVersionId` unchanged.

**Activate** always uses **calendar today** for preflight and apply:

```92:142:backend/src/modules/org-structure-version/org-structure-version-activate.service.js
  const structuralEffectiveFrom = parseDate(calendarTodayIso());
  ...
  const preflight = await runOrgStructurePublishPreflight(tx, {
    ...
    effectiveFrom: structuralEffectiveFrom,
    ...
  });
  ...
  const applyResult = await applyOrgStructureSnapshotToLive(tx, {
    ...
    effectiveFrom: structuralEffectiveFrom,
```

Response exposes both dates: `structuralEffectiveFrom` (today) and `versionValidFrom` (decree date) (`activate.service.js` ~171–176). History stores `structuralEffectiveFrom` in activation metadata (`operational-activation-history.service.js`).

### 1.2 Central preflight date resolution

Documented in code (`org-structure-version-preflight-effective-dates.js`):

| Phase | Structural / preflight `effectiveFrom` |
|-------|----------------------------------------|
| **DRAFT** validation | `?effectiveFrom` query → else `version.validFrom` → else `captureAsOfDate` (never silent default to today) |
| **PUBLISH** preflight | Always `version.validFrom` (required; future allowed; `isFutureValidFrom` flagged) |
| **ACTIVATE** preflight + apply | Always **calendar today** (`ACTIVATION_CALENDAR_TODAY`) |

`buildPreflightDatePolicyNotes` explicitly warns that future `validFrom` makes publish vs activate preflight **diverge** (`futureValidFromNote`).

Unit tests lock this behavior: `tests/org-structure-version-preflight-effective-dates.unit.test.js`.

### 1.3 Draft creation

- **From live:** `captureAsOfDate` = capture day (or param); optional `validFrom` on create usually null until approve (`org-structure-version.service.js` `createOrgStructureVersionFromLive`).
- **From blank:** `captureAsOfDate` defaults to today; empty snapshot (`createOrgStructureVersionFromBlank`).
- **From base:** copies base `captureAsOfDate` and snapshot content; restore preflight separate (`createOrgStructureVersionFromBase`).

Draft **validation** runs preflight **twice**: once at draft structural date, once at **activation today** (`org-structure-version-draft.validation.js` ~83–95). Live assignment conflicts are **warnings** in draft, **critical** at activate. Future draft reference date → warning `DRAFT_FUTURE_STRUCTURAL_EFFECTIVE_DATE`.

### 1.4 Publish / activate preflight (shared engine)

`runOrgStructurePublishPreflight(prisma, { effectiveFrom, content })` uses `effectiveDate = toDateOnly(effectiveFrom)` for:

- Managerial cycle / primary-parent conflicts on that date (`detectOperationalManagerialCycle`, `detectSnapshotOperationalPrimaryManagerConflicts`).
- Position-job link critical issues (`asOfDate: effectiveDate`).
- Live relation ids **active on** `effectiveDate` for apply-plan close counts (`isRelationActiveOnDate`).
- Derived position–job links as of `effectiveDate` (`listDerivedPositionJobLinks`).
- Position-job requirement apply-plan `activeOnEffectiveDate` (`isIntervalValidOnDate`).

Employee **ACTIVE** assignments are **not** temporally filtered by `effectiveDate`—only current active primary assignments (`status: "ACTIVE"`).

**Publish API** returns `applyPlanScope` text when `validFrom > today` noting activate will re-run preflight on today (`publish-preflight.service.js` ~878–881).

**No code path blocks activate or publish solely because `validFrom` is in the future.**

### 1.5 `applyOrgStructureSnapshotToLive` interval semantics (verified)

Single parameter `effectiveFrom` (activate: **today**):

| Entity | On apply |
|--------|----------|
| Org levels, job families/levels, jobs, departments, positions, position facets | Update master row + **structure interval rollover** at `effectiveFrom` (`sync*StructureInterval`, `sync*Facet*` in `apply-snapshot.service.js` + `structure-intervals.service.js`). |
| Position relations | Upsert with snapshot `startDate`/`endDate`; close unmanaged snapshot-owned relations active on **`effectiveFrom`** with `endDate = effectiveFrom - 1 day`. |
| Position–job requirements | Upsert snapshot `validFrom`/`validTo`; close missing managed intervals active on **`effectiveFrom`** with `validTo = effectiveFrom - 1 day`. |

**Important:** Decree `validFrom` does **not** drive structure-interval rollover; only the activation date does. Snapshot link/relation **start** dates can precede activation day and are written as-is.

### 1.6 Historical records

- `org_structure_version_status_history` — publish metadata includes `effectiveFrom`, `applyEffectiveAsOf`; activate stores `OPERATIONAL_ACTIVATION` payload with `structuralEffectiveFrom`, `applyResult`, `applyPlan` (`operational-activation-history.service.js`).
- `versionValidFrom` included in operational activation history list items (~134).
- Supersede writes `validTo` on old published versions at new version’s `validFrom` (legal interval only).

**No DB access was performed in this audit**; behavior above is from write paths and schema only.

### 1.7 Frontend

- Approve UI: user picks `effectiveFrom` (defaults to `version.validFrom` or today) (`VersionWorkflowSection.tsx` ~60, ~360).
- Activate UI: states structural intervals use **today**; decree `validFrom` is **informational only** (~465–468)—matches backend.
- Publish/activate preflight displays `applyEffectiveAsOf` / `structuralEffectiveFrom` by phase (`PublishPreflightDisplay.tsx`).
- `isOrgStructureEffectiveFromFuture` helper exists (`orgStructureVersionLabels.ts`) but is not a global gate on activate.
- Operational history shows `structuralEffectiveFrom` (`VersionOperationalActivationsSection.tsx`).

### 1.8 Schedulers / background jobs

**None found** that activate org-structure versions or roll Live structure by `validFrom`. Activation is **API-driven** only (grep across `backend/src` for org-structure + schedule/cron).

### 1.9 Documentation alignment

`docs/org-structure-versioning.md` §5 matches implementation (publish uses `validFrom`, activate uses today, `operationalAppliedAt` vs `validFrom`). Phase 3 intentional split is product-visible via `effectiveDatePolicy` in API responses.

---

## 2. Date flows and interval semantics (summary diagram)

```mermaid
flowchart LR
  subgraph decree [Decree / version metadata]
    VF[version.validFrom at approve]
    VT[version.validTo on SUPERSEDED]
    PA[publishedAt]
    OA[operationalAppliedAt]
  end
  subgraph preflight [Preflight effective date]
    DP[Draft: query or validFrom or capture]
    PP[Publish: validFrom]
    AP[Activate: calendar today]
  end
  subgraph apply [applyOrgStructureSnapshotToLive]
    SI[Structure intervals rollover at AP]
    PR[Relations: snapshot dates + close at AP-1]
    PJ[Pos-job links: snapshot dates + close at AP-1]
  end
  VF --> PP
  VF -.-> DP
  AP --> SI
  AP --> PR
  AP --> PJ
  VF -.->|not used| apply
```

**Interval policy (system-wide):** half-open `[validFrom, validTo)`; null `validTo` = open (`date-interval.js`).

**Two parallel timelines:**

1. **Legal / versioning:** `validFrom`–`validTo` on `OrgStructureVersion` (supersede chain, UI labels).
2. **Operational / structural:** day passed to apply + activation preflight (today on activate) and snapshot-encoded dates on relations/links.

When `validFrom` ≠ activation calendar day, legal and operational timelines **diverge by design today**, with UI only partly explaining this.

---

## 3. Policy comparison (A, B, C)

### Policy A — Immediate activation (apply = activation calendar day)

| Dimension | Assessment |
|-----------|------------|
| **Business meaning** | “What you activate today becomes live today.” Decree date either equals today or is purely documentary / compliance text. |
| **User experience** | Matches current activate copy. Admins must approve with an effective date ≤ today (if enforced). Publish preflight should match activate day to avoid surprises. |
| **Backend changes** | (1) Reject `validFrom > today` on approve/publish/activate (or auto-clamp with audit). (2) Optionally run publish readiness preflight on **today** for assignment conflicts while keeping decree date field. (3) Document that structure intervals always anchor to activation day. Small changes; locking unchanged. |
| **Frontend** | Approve date picker max = today (or warning). Surface single “operational effective date” on activate. Align publish preflight messaging when decree date is past. |
| **Live intervals / history** | Same as now: SCD2 at activation day; relations/links keep snapshot dates unless closed at activation−1. No retroactive gap filling. |
| **Overlapping versions** | Unchanged: many `PUBLISHED`/`SUPERSEDED` snapshots; one operational pointer. Supersede still legal-only until activate. |
| **Locking / transactions** | Fully compatible. |
| **Migration** | Optional: flag existing rows where `validFrom > operationalAppliedAt` date or `validFrom` ≪ `structuralEffectiveFrom` in history for admin review. |
| **Current architecture** | **Already implemented** for apply path; gaps are **future `validFrom` allowed** and **publish preflight on future date**. |

### Policy B — Scheduled effective date (apply = `version.validFrom`)

| Dimension | Assessment |
|-----------|------------|
| **Business meaning** | Approved reorganization **legally effective** on `validFrom`; Live must not reflect it until that date; early publish is a “pending decree” state. |
| **User experience** | Clear for HR: publish now, structure flips on the decree date. Requires visible “scheduled” state and what Live shows until then. |
| **Backend changes** | (1) `activate` blocked while `today < validFrom`. (2) `applyOrgStructureSnapshotToLive` and activation preflight use **`validFrom`** (or `max(validFrom, today)` on allowed window), not today. (3) **Scheduler or dated job** (or mandatory manual activate on/after that date)—none exists today. (4) Revisit assignment preflight: compare as of `validFrom`, not “who is active today” if activate is delayed. (5) Structure interval rollover must align with chosen apply date. |
| **Frontend** | Disable activate until date; show countdown; distinguish published vs operational vs scheduled. Publish preflight and activate preflight merge to one date. |
| **Live intervals / history** | Intervals align with decree; historical views become coherent with `validFrom`. |
| **Overlapping versions** | Risk: version B `validFrom` before version A activated—needs ordering rules (see examples). Supersede `validTo` already uses decree dates. |
| **Locking / transactions** | Compatible if scheduler triggers same activate path; need idempotent scheduled runs. |
| **Migration** | Versions published with future `validFrom` but already activated “early” under old policy need data review. |
| **Current architecture** | **Not supported** without new scheduling + changing activate date source + unified apply date. |

### Policy C — Immediate activation with historical effective date (apply = `validFrom` when activating later)

| Dimension | Assessment |
|-----------|------------|
| **Business meaning** | Decree backdated or delayed activation: Live should reflect changes **as of** `validFrom`, even if activate button pressed later. |
| **User experience** | Powerful for corrections, dangerous if admins do not understand retroactive interval surgery. |
| **Backend changes** | (1) Use `version.validFrom` as apply `effectiveFrom` when `validFrom <= today`. (2) **Retroactive** structure-interval rollover: close/open intervals in the past; detect overlaps with edits made **after** `validFrom` on Live. (3) Heavy preflight: “intervening operational changes since validFrom.” (4) Position relations/links may need re-basing or synthetic closures between `validFrom` and today. (5) Reapply semantics when today > validFrom. |
| **Frontend** | Strong warnings; diff of intervening live changes; possibly require reapply-only from clean state. |
| **Live intervals / history** | Rewrites historical SCD2—reporting “as of” dates can change for past days. |
| **Overlapping versions** | High risk if operational version changed between decree date and activation. |
| **Locking / transactions** | Serializable tx still OK; complexity is **correctness**, not concurrency. |
| **Migration** | Existing activations used “today” as structural date—would not match recomputed history under Policy C. |
| **Current architecture** | **Unsafe without major interval engine work** and conflict detection; partial snapshot dates make retroactive apply inconsistent. |

---

## 4. Concrete scenarios (current behavior vs policies)

Assume company has operational version **V1** unless noted.

### Example 1 — `validFrom` = today; activate today

| | Current | Policy A | Policy B | Policy C |
|---|---------|----------|----------|----------|
| Publish preflight | As of today (`validFrom`) | Same | Same | Same |
| Activate preflight / apply | Today | Today | Today (allowed) | Today or `validFrom` (same) |
| Outcome | Coherent | Coherent | Coherent | Coherent |

### Example 2 — `validFrom` = next month; activate attempted today

| | Current | Policy A | Policy B | Policy C |
|---|---------|----------|----------|----------|
| Publish | **Allowed**; preflight uses **next month** (assignments/relations as-of future) | **Reject** or force `validFrom` = today at approve | **Allowed**; Live unchanged | Allowed with warnings |
| Activate today | **Allowed** if critical checks pass **as of today**; apply rolls intervals **today**; decree date still next month | **Blocked** (future decree) | **Blocked** until next month | Apply might use next month → **Live changes not visible until that date** unless intervals backdated incorrectly |
| Risk | Publish “green” on future assumptions; activate **different** reality today | Eliminates mismatch | Intended behavior | N/A without full retro engine |

### Example 3 — `validFrom` = last week; activate today

| | Current | Policy A | Policy C |
|---|---------|----------|----------|
| Legal metadata | Decree effective last week | Same (documentary or must re-approve date) | Decree last week |
| Structural intervals | Open/close at **today** | **Today** | **Last week** (retro rollover) |
| Admin perception | UI says decree is last week but structure “starts” today | Align copy: operational = activation day | Reporting shows change last week; needs intervening-change checks |

### Example 4 — Previous version **V2** activated after new version **V3**’s `validFrom`

Example: V3 `validFrom` = 2026-01-01; V2 still operational until someone activates V3 on 2026-02-01.

| | Current |
|---|---------|
| Legal | V3 may be `PUBLISHED` and supersede V1’s published rows with `validTo` = 2026-01-01 while **V2 remains operational** until activate |
| Live | Reflects **V2** until activate; no automatic cutover at V3 `validFrom` |
| Policy B | Would block activate before 2026-01-01 but still need rule: if V2 activated after V3 `validFrom`, activating V3 must detect **V2 operational period** overlapping decree window |
| Policy C | Retroactive apply of V3 could conflict with V2’s operational interval changes in January |

### Example 5 — Published never activated

| | Current |
|---|---------|
| State | `publishedOrgStructureVersionId` points to new version; `operationalOrgStructureVersionId` may still be older **SUPERSEDED** version |
| Live | Unchanged until activate |
| `validFrom` | Legal start of decree; **does not** auto-apply |
| Policy B | Same until scheduler/manual activate on/after `validFrom` |
| Policy A | Same; admin must activate manually when ready |

---

## 5. Recommendation

### Recommended policy: **Policy A (Immediate Activation), tightened**

**Rationale (against stated priorities):**

1. **Consistent historical data:** The implementation **already** applies structural SCD2 at activation calendar day (`activate.service.js`, `structure-intervals.service.js`). Trying to make Live reflect an earlier or future `validFrom` without a full retro/projection engine (Policy C / B) **creates inconsistent** legal vs structural history—the problem described in the user objective.

2. **Predictable admin behavior:** The activate UI already promises “today” for structural intervals. Tightening Policy A (block **future** `validFrom` at approve/publish/activate; clarify **past** `validFrom` as decree-only vs operational day) matches what operators see when they click activate.

3. **No silent overwrite of intervening Live changes:** Activation preflight on **today** compares against **current** assignments and Live entities—appropriate for “apply now.” Policy C would require explicit detection of edits between `validFrom` and today; Policy B delays apply but does not remove intervening-edit risk if manual Live edits are allowed before activate.

4. **Publish vs activate separation:** Keep publish as legal snapshot freeze + supersede; activate as sole Live mutator. Policy A should **align publish “operational readiness”** with today (or show both decree-date and today readiness), not only future-decree simulation.

5. **Future/past dates:** **Future `validFrom` should not be activatable** (and ideally not publishable without an explicit “scheduled” product). **Past `validFrom`** should not trigger retroactive apply without Policy C machinery—which this audit does **not** recommend for v1.

**Policy B** is the right long-term choice if the product **must** support “effective next quarter” without applying early—but it requires a **scheduled activation** subsystem and using **`validFrom` as apply date**, which is a larger program than tightening Policy A.

**Policy C** is **not** recommended: current apply mixes activation-day rollover with snapshot-encoded relation/link dates; retroactive apply would corrupt or confuse interval history without a dedicated reconciliation model.

---

## 6. Required implementation phases (if Policy A tightened is approved)

**Phase 8a — Policy gates (backend)**  
- Reject approve/publish when `validFrom > calendarTodayIso()` (or configurable company timezone).  
- Reject activate when `version.validFrom > today` (defense in depth).  
- Optional: critical warning when `validFrom < today` on activate (“decree predates apply”).  
- Files: `workflow.service.js`, `activate.service.js`, possibly `approve` only.

**Phase 8b — Preflight alignment**  
- On publish preflight response, include **activation-day readiness** (`runOrgStructurePublishPreflight` with today) alongside decree-date preflight, or switch publish blocking checks to today for Live dependencies while keeping decree date for supersede only.  
- Files: `publish-preflight.service.js`, `getOrgStructurePublishPreflight`.

**Phase 8c — Frontend**  
- Date picker constraints + copy for decree vs operational date.  
- Show `effectiveDatePolicy.futureValidFromNote` prominently; gate activate when future.  
- Files: `VersionWorkflowSection.tsx`, `PublishPreflightDisplay.tsx`.

**Phase 8d — Data hygiene (optional)**  
- Report-only script: versions where `validFrom > date(operationalAppliedAt)` or published with future `validFrom` never activated.

**Future program (only if Policy B adopted later)**  
- New states or flags: `scheduledActivationAt` / worker; activate uses `validFrom`; block early activate; unify all preflight/apply on decree date; tests for timezone and missed scheduler runs.

---

## 7. Risks and unresolved questions

| Risk | Notes |
|------|--------|
| **Future `validFrom` today** | Publish can pass on future as-of; activate uses today—**verified mismatch** (`preflight-effective-dates.js` `futureValidFromNote`). |
| **Past `validFrom` today** | Decree says earlier; structure intervals start **today**—legal/compliance may disagree with BI “as-of” queries. |
| **Hybrid apply model** | Relations/links use snapshot dates; SCD2 uses activation day—reports spanning boundaries need documented rules. |
| **Assignments not temporal in preflight** | Only current ACTIVE primary assignments; no “who will be assigned on validFrom” (hurts Policy B planning). |
| **SUPERSEDED still activatable** | Old published content can be pushed operational after newer publish—ordering is admin-driven, not date-driven. |
| **Reapply** | Uses same “today” structural date; repeated apply can shift intervals again (`forceReapply`). |
| **Timezone** | `calendarTodayIso()` server-local—multi-timezone companies may need explicit policy. |

**Unresolved product questions:**

1. Should `validFrom` remain **legally binding** in UI if it does not drive apply (Policy A), or should approve default `effectiveFrom` to “expected activation day”?  
2. Is **scheduled** reorganization a mandated requirement (→ Policy B later)?  
3. Are **manual Live edits** allowed while a published-but-not-operational version exists? (Affects all policies.)  
4. Should **past** decree dates ever drive reporting, or only PDF/archive?  

---

## 8. Deliverable checklist (Phase 8)

- [x] Current behavior verified in code  
- [x] Date flows documented  
- [x] Policies A/B/C compared with examples  
- [x] Recommendation with rationale  
- [x] Implementation phases outlined  
- [x] Risks and open questions listed  

**No code, schema, migrations, tests, or DB changes were made in this phase.**