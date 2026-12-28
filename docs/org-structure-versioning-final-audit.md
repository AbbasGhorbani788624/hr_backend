# Organization Structure Versioning — Final Integrity Audit (Read-Only)

**Date:** 2025-12-27  
**Scope:** Post Phase 7 (position–job link apply) and Phase 8A (Policy A effective dates)  
**Method:** Static code inspection only — no tests, DB, migrations executed.

---

## Executive verdict

## **NOT READY FOR CONTROLLED TESTING**

Controlled testing may proceed only after **deployment prerequisites** (migrations + Prisma Client generate) and with explicit acceptance of **documented P1 integrity limits** (position–job and relation history in snapshots). Code inspection alone does not validate runtime behavior; **written tests were not executed** in these phases.

---

## What was verified (implementation present in code)

| Area | Verdict | Evidence |
|------|---------|----------|
| Draft CRUD touches only `org_structure_version_*` | **Verified** | Draft services use `requireEditableDraftVersion` + snapshot tables; no imports of `applyOrgStructureSnapshotToLive` in draft module |
| Draft code allocation isolated from Live | **Verified** | `org-structure-version-draft-code-allocation.service.js` — comment and implementation: snapshot codes only, no `company_code_sequences` |
| Draft validation read-only | **Verified** | `runOrgStructureVersionDraftValidation` → `runOrgStructurePublishPreflight` (reads Live for checks only) |
| Publish does not apply Live | **Verified** | `org-structure-version-workflow.service.js` `publishOrgStructureVersion` — status/supersede/company pointer only; no apply |
| Activate apply order | **Verified** | `applyOrgStructureSnapshotToLive`: orgLevels → jobFamilies → jobLevels → jobs → departments (2-pass) → positions (+facets) → relations → positionJobLinks |
| Company advisory lock + Serializable tx | **Verified** | `withOrgStructureActivationLock` + `prisma.$transaction({ isolationLevel: "Serializable" })` in `activateOrgStructureVersionOperational` |
| Assignments not mutated on activate | **Verified** | No `employeePositionAssignment` / `employeeJobAssignment` writes in apply-snapshot |
| Policy A: activate uses today | **Verified** | `activate.service.js`: `structuralEffectiveFrom = parseDate(calendarTodayIso())` passed to preflight + apply |
| Policy A: future decree rejected | **Verified** | `assertDecreeValidFromNotFuture` in approve, publish (tx), publish-preflight, activate-preflight, activate |
| Policy A: publish preflight uses today | **Verified** | `resolveVersionPreflightStructuralDate(PUBLISH)` → operational today; `publishOrgStructureVersion` uses `operationalPreflightDate = calendarTodayIso()` |
| Policy A: timezone | **Verified** | `calendarTodayIso(timeZone = "Asia/Tehran")` in `utils/dates.js`; frontend `utils/calendarToday.ts` matches |
| PositionJobLinks apply wired | **Verified** | Phase 7: `applySnapshotPositionJobLinksToLive` after relations |
| Frontend publish/activate gating | **Verified** | `orgStructureVersionWorkflowUi.ts` — preflight success + no blocking + confirm |
| Frontend draft entry gate | **Verified** | `canEditDraft` / `canCreate` from workflow capabilities |
| Snapshot load error UI | **Verified** | `OrgStructureVersionsPanel.tsx` `contentQuery.isError` |

---

## Unverified (requires test execution or DB)

- Serializable transaction rollback on partial failure (integration test exists, **not run**).
- Concurrent activation lock under load.
- Preflight `applyPlan` counts vs actual row changes after activate (logic mirrored in code, not measured).
- Supersede backfill migration outcome on real data (`20261227103000`).
- Behavior when `position_job_requirements` table missing (expected hard failure — not observed in CI).

---

## 1. Snapshot isolation

### Verified

- **Draft mutations** run in `$transaction` per operation in `org-structure-version-draft.service.js`; failures roll back that transaction.
- **Version isolation:** Snapshot rows keyed by `versionId`; `createOrgStructureVersionFromBase` copies one base version’s content only.
- **Publish** updates `publishedOrgStructureVersionId`, supersede metadata, version status — not structural Live tables.

### Findings

#### F-ISO-1 — P2 — Optional `validFrom` on version create without future guard

| | |
|--|--|
| **Files** | `org-structure-version.service.js` (`createOrgStructureVersionFromLive/FromBlank/FromBase`), `org-structure-version.routes.js` `createBody.validFrom` |
| **Scenario** | Client passes future `validFrom` on `POST from-live` while `PROPOSED`; stored on row before approve. |
| **Impact** | Draft validation adds critical `DECREE_VALID_FROM_IN_FUTURE`; approve/publish still blocked later. Confusing metadata only until corrected. |
| **Blocks rollout** | No |
| **Fix** | Call `assertDecreeValidFromNotFuture` on optional create `validFrom` or reject field until approve. |

#### F-ISO-2 — P3 — Draft validation not auto-run in editor

| | |
|--|--|
| **Files** | `VersionDraftEditorPanel.tsx` — `validationQuery` `enabled: false` until user triggers |
| **Impact** | User may edit without seeing validation until manual refresh (refresh after mutations is implemented). |
| **Blocks rollout** | No |

**Remaining Live side effects:** None identified on draft/publish paths beyond **intentional reads** in preflight (assignments, Live entities for conflict detection).

---

## 2. PositionJobLinks historical integrity

*(Cross-reference: `docs/org-structure-position-job-link-round-trip-audit-phase7-1.md` — findings reconfirmed.)*

### Verified

- Live allows **multiple** `PositionJobRequirement` rows per pair (schema).
- Snapshot table allows **multiple** rows per pair (no unique on pair).
- Compare uses per-interval key (`positionEntityId`, `jobEntityId`, `validFrom`, `validTo`).
- Activate: upsert by `(positionId, jobId, validFrom)`; close active managed-pair rows not in snapshot; **no hard delete**.
- Unmanaged pairs (absent from snapshot) **unchanged** on Live.

### Findings

#### F-PJL-1 — P1 — Capture drops non-active intervals

| | |
|--|--|
| **Files** | `live-structure-snapshot.capture.js` (`listStructuralPositionJobLinksOnDate`, `listDerivedPositionJobLinks` with `asOfDate`); `position-job-requirement-query.service.js` |
| **Scenario** | Live has active + expired structural intervals → from-live snapshot contains **only** interval(s) valid on `captureAsOfDate`. |
| **Impact** | Version does not represent full link history; activate cannot restore uncaptured intervals; compare snapshot vs older Live is incomplete. |
| **Blocks rollout** | **Yes** if product requires historical link fidelity in versions; **No** if only “current effective” structure is in scope. |
| **Fix** | Capture via `listCompanyPositionJobRequirements` (+ explicit derived policy); see Phase 7.1 recommendation. |

#### F-PJL-2 — P1 — Draft API one row per pair

| | |
|--|--|
| **Files** | `org-structure-version-draft.service.js` `upsertDraftPositionJobLink` (`findFirst` by pair only), `deleteDraftPositionJobLink` (`deleteMany` by pair) |
| **Scenario** | Snapshot loaded with multiple intervals (e.g. from-base) → upsert updates one row, orphans others; delete removes all intervals for pair. |
| **Impact** | Historical interval loss in **draft** snapshot when editors use link API. |
| **Blocks rollout** | **Yes** for multi-interval editing; **No** if links only edited via capture + activate without draft link API. |
| **Fix** | Key upsert/delete by `(position, job, validFrom)`; list endpoint per pair. |

#### F-PJL-3 — P2 — Structural vs derived not stored in snapshot

| | |
|--|--|
| **Files** | Capture merge; snapshot schema; draft upsert sets `employeeCountAtCapture: 0` |
| **Impact** | Cannot audit whether link was structural or assignment-derived at capture after draft edit. |
| **Blocks rollout** | No |

#### F-PJL-4 — P2 — No frontend draft UI for position–job links

| | |
|--|--|
| **Files** | Backend routes exist; no `VersionDraftEditorPanel` integration |
| **Impact** | API-only link edits; reduces accidental multi-interval draft corruption but limits operators. |
| **Blocks rollout** | No |

**Round-trip summary**

| Scenario | Snapshot chain | Live after activate |
|----------|----------------|---------------------|
| One active interval | Preserved | Aligned |
| Active + expired | Expired **lost** at capture | Expired Live rows often **remain** (unmanaged close rules) |
| Pair only in historical Live | Often **absent** from snapshot | Live **unchanged** |
| Draft upsert on pair | **Collapse / orphan** risk | Depends on snapshot content |

---

## 3. Effective-date Policy A

### Verified enforcement points

| Step | Check |
|------|--------|
| Approve | `assertDecreeValidFromNotFuture(effectiveFromDate)` — `workflow.service.js` |
| Publish preflight GET | `assertDecreeValidFromNotFuture(version.validFrom)` — `publish-preflight.service.js` |
| Publish POST | Re-assert in tx + preflight with `calendarTodayIso()` |
| Activate preflight GET | `assertDecreeValidFromNotFuture` |
| Activate POST | `assertDecreeValidFromNotFuture` + apply uses `calendarTodayIso()` |
| Draft validation | Critical if decree or `?effectiveFrom` in future |
| Apply | `effectiveFrom` parameter = activation day only (never `version.validFrom`) |

### Findings

#### F-DATE-1 — P2 — Stale preflight across calendar day

| | |
|--|--|
| **Scenario** | User opens publish UI before midnight, submits after midnight. |
| **Impact** | Final tx recomputes `calendarTodayIso()` and preflight; counts may change vs cached UI. |
| **Blocks rollout** | No |
| **Fix** | Invalidate preflight on action or show “today” timestamp on button. |

#### F-DATE-2 — P2 — Legacy rows with future `validFrom`

| | |
|--|--|
| **Scenario** | Versions approved before Phase 8A with future decree date. |
| **Impact** | Publish/activate permanently blocked until metadata fixed (intended). |
| **Blocks rollout** | Data migration / manual fix needed if such rows exist (**unverified**). |

#### F-DATE-3 — P3 — Past decree vs compliance copy

| | |
|--|--|
| **Impact** | Legal date may precede structural interval open on activate day — documented in UI/API policy notes. |
| **Blocks rollout** | No (by design). |

---

## 4. Activation integrity

### Verified

- **Lock:** `pg_try_advisory_lock` per company (`org-structure-version-activation-lock.service.js`).
- **Source of truth:** `loadOrgStructureVersionSnapshotContent` in activate tx.
- **Idempotency:** Skip if already operational version (unless `forceReapply`).
- **History:** `recordOperationalActivationHistory` stores `structuralEffectiveFrom`, `applyResult`, `applyPlan`, warnings.
- **Relations:** Snapshot `startDate`/`endDate` copied; orphans closed at activation−1 for managed primary managerial relations.
- **Position facets:** Applied inside `applyPositions` via `applyPositionFacets`.

### Findings

#### F-ACT-1 — P1 — Runtime depends on restored `position_job_requirements` table

| | |
|--|--|
| **Files** | `org-structure-version-apply-position-job-links.service.js` (`tx.positionJobRequirement`); migration `20261227180000_restore_position_job_requirements` |
| **Scenario** | Deploy code without running migration after `20261224193000_drop`. |
| **Impact** | Activate fails at apply step; partial activate rolled back only if failure inside tx (**unverified**). |
| **Blocks rollout** | **Yes** |

#### F-ACT-2 — P2 — Position relations capture is as-of only

| | |
|--|--|
| **Files** | `live-structure-snapshot.capture.js` `includeHistory: false`; `listManagerialRelations` filters active on `captureAsOfDate` |
| **Impact** | Historical managerial intervals not in snapshot (parallel to F-PJL-1). |
| **Blocks rollout** | No unless history required in versions |

#### F-ACT-3 — P2 — Job levels never deactivated when omitted from snapshot

| | |
|--|--|
| **Files** | `apply-snapshot.service.js` / preflight `applyPlan.jobLevels` policy |
| **Impact** | Live catalog divergence (documented). |
| **Blocks rollout** | No |

#### F-ACT-4 — P3 — Apply-plan vs apply drift

| | |
|--|--|
| **Impact** | Preflight simulates counts; rare race if Live changes between preflight GET and activate POST. Final preflight in activate tx mitigates. |
| **Blocks rollout** | No |

**Employee assignments:** Preflight may **block** activate on conflicts; apply does not remap or delete assignments — **verified**.

---

## 5. Frontend and API contract

### Verified

- Draft mutations require `canCreate` / `departments.write` backend (`assertOrgStructureVersionCreate` on draft util).
- Publish/activate buttons use `canEnablePublishAction` / `canEnableActivateAction` (preflight error disables action).
- Policy A copy and decree `max` date on approve (`VersionWorkflowSection.tsx`, `PublishPreflightDisplay.tsx`).
- API error code `ORG_STRUCTURE_VERSION_VALID_FROM_IN_FUTURE` surfaced via `getApiErrorMessage` on mutations.

### Findings

#### F-FE-1 — P2 — Read-only users

| | |
|--|--|
| **Impact** | Backend enforces permissions; UI hides actions without capabilities. Direct API still blocked server-side — **verified pattern**, role matrix **unverified**. |
| **Blocks rollout** | No |

#### F-FE-2 — P3 — No draft UI for jobs/links/facets

| | |
|--|--|
| **Impact** | Partial workflow coverage in UI; APIs exist. |
| **Blocks rollout** | No |

---

## 6. Migration and deployment readiness

### Required migrations (org-structure versioning stack — chronological)

| Migration | Purpose |
|-----------|---------|
| `20261225120000_org_structure_temporal_intervals` | Structure interval tables |
| `20261225140000_org_structure_versions` | Version + snapshot tables |
| `20261225150000_org_structure_version_workflow` | Workflow columns |
| `20261225160000_position_facet_interval_fields` | Facet intervals |
| `20261225180000_org_structure_publish_vs_operational` | Published vs operational pointers |
| `20261227103000_org_structure_version_supersede_backfill` | Data backfill supersede |
| `20261227140000_org_structure_version_source_blank` | Enum `BLANK` for from-blank |
| `20261224193000_drop_position_job_requirements` | **Dropped** P–J table |
| `20261227180000_restore_position_job_requirements` | **Restores** P–J table (Phase 7) |

### Deployment requirements

1. Run `prisma migrate deploy` through **`20261227180000`** at minimum for Phase 7 activate.
2. Run **`prisma generate`** so client exposes `positionJobRequirement`.
3. **Ordering:** Restore migration must run **after** drop migration (timestamp order satisfies this).
4. **Enum `BLANK`:** Required for `from-blank` API (`20261227140000`).
5. **Conflict risk:** If production manually recreated `position_job_requirements` with different shape, `CREATE TABLE IF NOT EXISTS` may skip — **unverified**.

### Runtime code assuming undeployed schema

- `tx.positionJobRequirement.*` in apply and preflight — **hard dependency** on restore migration.

---

## 7. Risk register (classified)

| ID | P | Title | Blocks controlled testing? |
|----|---|-------|----------------------------|
| F-ACT-1 | **P1** | `position_job_requirements` migration not deployed | **Yes** |
| F-PJL-1 | **P1** | Capture omits expired/historical P–J intervals | **Yes** (if history in scope) |
| F-PJL-2 | **P1** | Draft link API collapses multi-interval pairs | **Yes** (if draft link edits in scope) |
| F-ACT-2 | P2 | Managerial relation history not captured | Conditional |
| F-DATE-2 | P2 | Legacy future `validFrom` rows | Conditional (data) |
| F-ISO-1 | P2 | Future `validFrom` on create body | No |
| F-ACT-3 | P2 | Job level orphan policy | No |
| F-PJL-3 | P2 | No link source in snapshot | No |
| F-DATE-1 | P2 | Midnight preflight staleness | No |
| F-FE-1 | P2 | Permission matrix unverified in QA | No |
| F-ISO-2 | P3 | Manual validation in draft editor | No |
| F-FE-2 | P3 | Incomplete draft UI surface | No |
| F-DATE-3 | P3 | Past decree vs operational day semantics | No |
| F-ACT-4 | P3 | Preflight/apply race | No |

**P0:** None identified from static analysis (no silent assignment deletion path; activate behind auth + lock).

---

## 8. Lifecycle consistency diagram

```mermaid
flowchart LR
  subgraph isolated [Snapshot only]
    D[Draft CRUD]
    V[Validation reads Live]
  end
  subgraph legal [Metadata]
    A[Approve validFrom decree]
    P[Publish supersede]
  end
  subgraph live [Live tables]
    X[Activate Apply]
  end
  D --> V
  A --> P
  P -->|no write| live
  P --> X
  V -.->|read| live
```

**Policy A:** `validFrom` flows to **legal** `validTo` on supersede only; **Apply** uses **Tehran calendar today** at activate.

---

## 9. Recommended order before controlled testing

1. Deploy migrations through `20261227180000` + `prisma generate` on test environment.
2. Run backend test suite (especially activation integration + Policy A unit tests).
3. Accept or fix F-PJL-1 / F-PJL-2 product scope.
4. Smoke: from-live → approve (today) → publish → activate → verify `position_job_requirements` and `operationalOrgStructureVersionId`.
5. Audit DB for future `validFrom` on published versions (F-DATE-2).

---

## 10. Document status

| Section | Inspection | Runtime proof |
|---------|------------|---------------|
| Snapshot isolation | Complete | Partial |
| PositionJobLinks | Complete | None |
| Policy A | Complete | None |
| Activation | Complete | Partial |
| Frontend contract | Complete | None |
| Migrations | Complete | N/A |

**No source code was modified for this audit.**