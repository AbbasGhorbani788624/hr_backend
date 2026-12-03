# Phase 4 — Versioned Competency Profiles (plan)

**Status:** Pre-implementation design (per `text.txt` §254–316, §503–614, §590–599).  
**Prerequisite:** Phase 3.1 complete (`READY FOR PHASE 4` — see `docs/PHASE_3.1_CHANGE_REPORT.md`).

**Out of scope:** Phase 5+ (`workDepartmentId`, department API), `ProfileResolutionService` (Phase 6), changing `EmployeeCompetency`, merging `EmployeeProfile`.

---

## 0. Decision table (audit / docs vs action)

| Topic | text.txt | BUSINESS_RULES §7 | Deferred elsewhere | Conflict? | Phase 4 action |
|-------|----------|-------------------|--------------------|-----------|----------------|
| Keep 5 junctions | §256–262 **Yes** | §7.1 **Yes** | — | None | Extend models in place |
| Fields profileId, source, status, aiRunId | §267–271 **Yes** | §7.2 **Yes** | — | None | Add to all five |
| Version rules 1–5 | §275–280 **Yes** | §7.2 **Yes** | — | None | Enforce in services + DB |
| Unique (owner, competencyId, profileId) | §283–284 **Yes** | §15.4 **Yes** | — | Replaces current owner+competency unique | Migration + partial legacy handling |
| Partial unique “one active approved per owner” | §286–288 **Yes** | §15.4 **Yes** | — | Needs product pin on status values | Partial indexes in migration SQL |
| Transactional Apply | §291–297 **Yes** | §6.3 **Yes** | Phase 2 Apply design | Overlaps EntityProfile Apply | **New** `applyCompetencyProfile` service (competency section only) |
| Draft / approve / reject / compare | §301–302 **Yes** | — | SM open items | Partial overlap entity-profile | New module or extend `entity-profile` **without** goal-definition scope creep |
| replaceJob/PositionCompetencies | §305–307 **Yes** | §7.3 **Yes** | — | **Incompatible** with history | **Keep routes**; behavior migrates to “write DRAFT lines” or deprecated flag (see §5) |
| EmployeeCompetency untouched | §264 | §7.1 | — | None | No change |
| §15.5 AI input vs resolve | — | Open | — | None | Document in `PHASE_4_OPEN_ISSUES.md`; no invented resolve rules |

---

## 1. Structure review (dependencies)

### Models (`prisma/schema.prisma` ~984–1078)

| Junction | Owner key | Current `@@unique` | Route/service |
|----------|-----------|-------------------|---------------|
| `JobCompetency` | `jobId` + `companyId` | `[jobId, competencyId]` | `PUT /api/company/jobs/:jobId/competencies` → `replaceJobCompetencies` |
| `PositionCompetency` | `positionId` | `[positionId, competencyId]` | `PUT .../positions/:id/competencies` → `replacePositionCompetencies` |
| `CompanyCompetency` | `companyId` | `[companyId, competencyId]` | No dedicated replace API (catalog only) |
| `DepartmentCompetency` | `departmentId` | `[departmentId, competencyId]` | No HTTP module |
| `PersonCompetency` | `employeeId` | `[employeeId, competencyId]` | `person-competencies` (person profile) |

**Replace semantics today:** `deleteMany` owner scope → `createMany` (`job.service.js` ~523–543, `position.service.js` analogous). **Violates** `text.txt` §9 / Phase 1 §7.3 once versioning is live.

### Entity profile (Phase 2)

- `EntityProfile` + `EntityProfileSection` (`COMPETENCY` / `PERFORMANCE`) — `createDraftEntityProfile` creates both sections; **no HTTP** for profiles yet.
- `AiRun` — service only; Apply → `APPLIED` required in Phase 4 Apply (`text.txt` §297).

### Tests

| File | Relevance |
|------|-----------|
| `tests/catalog-management.test.js` | Calls `replaceJobCompetencies` / `replacePositionCompetencies` |
| `test/jobCompetencies.test.js` | PUT job competencies |
| `tests/competencies.test.js` | Catalog |
| Position/job route tests | Regression if replace changes |

### Authorization pattern (Phase 3.1)

Reuse `goal-definition.authorization.js` patterns where owner = `EntityProfile.scope` (or duplicate thin helper in `competency-profile.authorization.js` to avoid coupling goals ↔ competencies).

---

## 2. Proposed schema (incremental)

### New enum (proposed name)

`CompetencyExpectationStatus`: `DRAFT`, `PENDING_APPROVAL`, `ACTIVE`, `SUPERSEDED`  
(Align with `EntityProfileSectionStatus`; no `ARCHIVED` on line unless product adds — **open**.)

### Columns (all five junctions)

| Column | Type | Notes |
|--------|------|--------|
| `profileId` | UUID? → FK `(id, companyId)` | Nullable during legacy backfill |
| `source` | `EntityProfileContentSource` | Reuse enum |
| `status` | `CompetencyExpectationStatus` | Default `DRAFT` for new rows; legacy migration → see §4 |
| `aiRunId` | UUID? | Composite FK to `ai_runs(id, company_id)` when set |

**Unchanged:** existing level/weight/importance fields per model.

### Prisma / SQL uniques

1. **Per profile version (no duplicate competency in same version):**  
   - `@@unique([jobId, competencyId, profileId])` (and analogues per owner column) — NULLS NOT DISTINCT only where PostgreSQL 15+ supports; legacy `profileId` null rows need migration strategy.

2. **One active approved line per owner + competency:** partial unique indexes, e.g.  
   `CREATE UNIQUE INDEX job_competencies_active_key ON job_competencies (company_id, job_id, competency_id) WHERE status = 'ACTIVE' AND profile_id IS NOT NULL;`  
   Exact predicate = **Open Issue P4-D1** (ACTIVE vs APPROVED wording in `text.txt` §280).

3. **Drop or replace** old `@@unique([jobId, competencyId])` after backfill — **blocking** for 15.4.

### `database_constraints.sql`

Mirror migration indexes + catalog rows; idempotent DO blocks for CHECKs if any.

---

## 3. Services (logical components)

| Service | Responsibility |
|---------|----------------|
| `createDraftCompetencyProfile` | Wrapper: `createDraftEntityProfile` + ensure COMPETENCY section `DRAFT` (exists from Phase 2). |
| `upsertDraftJunctionLines` | Insert/update lines with `profileId`, `status=DRAFT`, tenant checks. |
| `approveCompetencyProfile` | Profile/section → `PENDING_APPROVAL` / line validation (no Apply). |
| `rejectCompetencyProfile` | Roll section/profile back to `DRAFT` per state machine doc. |
| **`applyCompetencyProfile`** | Single `$transaction`: profile ACTIVE, prior ACTIVE→SUPERSEDED, section statuses, supersede prior junction ACTIVE lines, promote draft lines, `AiRun`→`APPLIED`. |
| `listProfileVersions` / `compareProfileVersions` | Read-only by owner + scope. |
| `listEffectiveCompetencyLines` | For future resolve; filters `status IN (ACTIVE)` and profile `ACTIVE` (§280). |

**No** change to `EmployeeCompetency` services.

---

## 4. Legacy data migration (must be designed before DDL)

| Strategy | Pros | Cons |
|----------|------|------|
| **A. Synthetic profile v1 per owner** | Clean uniques; full history forward | Heavy backfill script |
| **B. `profileId` null + `status=ACTIVE` legacy** | Simple | Partial uniques must exclude null profile rows |
| **C. Keep replace API on “virtual” current snapshot** | Backward compatible | Still deletes unless reimplemented as new version |

**Recommendation for implementation gate:** agree **B short-term** + synthetic profiles in Phase 4.1 data migration script, or **A** if product accepts one-time backfill. **Do not guess** — record in `PHASE_4_OPEN_ISSUES.md`.

---

## 5. API design (before coding)

Prefix proposal: `/api/companies/:companyId` (consistent with Phase 3).

| Method | Endpoint | Purpose | Access | Service |
|--------|----------|---------|--------|---------|
| GET | `/entity-profiles/:profileId/competency-lines` | List lines for one profile version | Tenant + scope RBAC | `listJunctionLinesByProfile` |
| PUT | `/entity-profiles/:profileId/competency-lines` | Replace **DRAFT** lines for owner (no delete history) | Write scope | `replaceDraftJunctionLines` |
| POST | `/entity-profiles/:profileId/competency-section/submit` | Section → PENDING_APPROVAL | Write | `submitCompetencySection` |
| POST | `/entity-profiles/:profileId/apply` | Transactional Apply (+ optional `aiRunId`) | Approve/Admin | `applyCompetencyProfile` |
| GET | `/entity-profiles` | List versions by owner query params | Read | `listEntityProfiles` |
| GET | `/entity-profiles/compare?left=&right=` | Diff two versions | Read | `compareEntityProfiles` |

**Existing (unchanged path, behavior evolution):**

| Method | Endpoint | Phase 4 behavior |
|--------|----------|------------------|
| PUT | `/api/company/jobs/:jobId/competencies` | **Option 1 (recommended):** delegate to “ensure DRAFT profile + replace draft lines”; **Option 2:** deprecated, 409 if ACTIVE profile exists — **P4-D2** |
| PUT | `/api/company/positions/:id/competencies` | Same |

**New HTTP for EntityProfile:** required for Phase 4 usability (Phase 2 was service-only). Minimal CRUD/list in `entity-profile` module or `competency-profile` submodule.

---

## 6. Apply transaction outline (`text.txt` §291–297)

```text
BEGIN
  -- lock profile row + owner
  validate profile DRAFT/PENDING_APPROVAL, section COMPETENCY
  validate AiRun APPROVED (if aiRunId set)
  supersede prior ACTIVE EntityProfile for same owner
  set profile ACTIVE + activatedAt
  supersede prior ACTIVE junction lines (same owner, competency junction table)
  promote current profile lines DRAFT→ACTIVE (or APPROVED→ACTIVE per P4-D1)
  set COMPETENCY section ACTIVE
  set AiRun APPLIED + appliedAt
COMMIT
-- any failure → rollback
```

Cross-machine rules: `docs/ENTITY_PROFILE_STATE_MACHINES.md` — gaps flagged, not invented.

---

## 7. Tests required (`text.txt` §309–316, §590–599)

| Area | Tests |
|------|--------|
| Regenerate without deleting old version | Integration: two `EntityProfile.version` rows, both junction histories present |
| Approve / reject | Service unit |
| Apply success | All status transitions in one tx |
| Apply failure mid-way | Forced error → no partial ACTIVE |
| Version unique | DB or service violation |
| Partial active unique | Two ACTIVE same competency → reject |
| Tenant isolation | Cross-company profileId |
| Draft excluded from resolve | `listEffectiveCompetencyLines` / filter unit |
| Regression | `catalog-management.test.js`, `jobCompetencies.test.js` |

---

## 8. Implementation order (suggested)

1. `docs/PHASE_4_OPEN_ISSUES.md` — P4-D1 (status predicate), P4-D2 (replace API), P4-D3 (backfill).
2. Prisma + migration (enums, columns, uniques, backfill SQL).
3. `database_constraints.sql` + catalog.
4. `competency-profile.*` services (draft lines → Apply).
5. Minimal `entity-profile` routes (if not done).
6. Adapt `replaceJobCompetencies` / `replacePositionCompetencies` per §5 decision.
7. Tests + `docs/PHASE_4_CHANGE_REPORT.md`.

---

## 9. Risks

| Risk | Mitigation |
|------|------------|
| 15.4 migration breaks prod data | Backfill plan + staged migration |
| Dual write (replace + Apply) | Single decision P4-D2 |
| No ProfileResolution yet | Only list/filter “effective” lines; no Phase 6 |
| AiRun without COMPLETED path | Apply validates allowed AiRun states explicitly |

---

**Gate:** Confirm backfill strategy (§4) and replace API behavior (§5) before migration DDL.