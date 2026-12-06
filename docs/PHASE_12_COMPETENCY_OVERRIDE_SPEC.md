# Phase 12 — Competency Override Architecture (Specification Only)

**Status:** Stage A–G complete — **awaiting explicit approval before Stage H (implementation)**  
**Constraint:** No schema, migration, API, or resolution code changes in this deliverable.

---

## 1. Executive summary

The HR matrix needs **explicit, auditable exceptions** to inherited or merged competency expectations (especially after PD-INH propagation + `MAX_LEVEL` merge). Today, contributions are merged in `mergeCompetencyContributions` with no way to **exclude** an inherited line or **replace** the merged level without editing junction/propagation source data.

This specification defines:

- Where overrides plug into existing resolution (post-contribution, pre-output).
- A dedicated `CompetencyExpectationOverride` model (not a duplicate of junction tables or `EmployeeCompetency` assessments).
- Permissions, lifecycle, temporal rules aligned with Phase 10/11.
- API and test strategy for Stage H.

---

## 2. Stage A — Existing architecture audit

### 2.1 Competency definitions and junction lines

| Mechanism | Location | Role in resolution |
|-----------|----------|-------------------|
| Junction tables | `CompanyCompetency`, `DepartmentCompetency`, `JobCompetency`, `PositionCompetency`, `PersonCompetency` | **Direct** contributions per `EntityProfile` scope |
| `effectiveCompetencyLineWhere` | `competency-profile.service.js` | Only `ACTIVE` lines; profile `ACTIVE` or legacy `profileId: null` |
| `EntityProfile` + sections | Phase 2–4 | Versioned org profiles; competency via draft/submit/approve/apply |
| `PersonCompetency` | Prisma comment: “override on top of expectations” | **Misleading name:** used as **EMPLOYEE-scope junction** (`competency-profile.junction.js`), loaded as **DIRECT** contribution — **not** EXCLUDE/exception semantics |

**Gap:** No row type that means “this employee/position is **not** required to meet competency X from inheritance.”

### 2.2 Propagation (PD-INH-1)

- `DepartmentCompetencyPropagation` + position match → lines from department profile marked `relationshipType: INHERITED`, `propagationId` set.
- Temporal: `isPropagationEffectiveOnDate` (inclusive `effectiveFrom`, inclusive `effectiveTo` in current code — **differs** from P–J exclusive `validTo`; override spec should use **`date-interval.js`** for new entities).

### 2.3 Merge (`competency-merge.js`)

- Input: flat `contributions[]` with `competencyId`, `levelRank`, `relationshipType`, provenance fields.
- Rule: **one output row per `competencyId`**, `finalLevelRank = max(levelRank)`.
- Output: `provenance.contributions[]` preserved; `mergeRule: "MAX_LEVEL"`.
- **No suppression channel:** all merged competencies appear in effective output.

**Correct integration point for overrides:** **After** `mergeCompetencyContributions`, in `buildEffectiveCompetenciesFromContext` (and any caller), apply **`applyCompetencyExpectationOverrides(premerged, overrides, context)`** — do **not** fork merge logic inside junction loaders.

### 2.4 Profile resolution & effective APIs

| Entry | Module | `asOfDate` |
|-------|--------|------------|
| Employee resolve | `profile-resolution.service.js` → `buildEffectiveCompetenciesFromContext` | Yes |
| Position / employee effective | `competency-effective-resolution.service.js` | Yes |

Owner descriptors: COMPANY, work DEPARTMENT, POSITION, JOB, EMPLOYEE (`profile-resolution.shared.js`).

### 2.5 Provenance today

```json
"provenance": {
  "finalLevelId": "...",
  "finalLevelRank": 4,
  "mergeRule": "MAX_LEVEL",
  "contributions": [ /* all sources */ ]
}
```

Override design must **append** `overridesApplied[]` and optional `excluded: true` without removing `contributions`.

### 2.6 Workflows & auth

- Entity competency: DRAFT → PENDING_APPROVAL → ACTIVE (apply); `assertGoalDefinitionActor` pattern.
- Propagation: `competency.propagation.read/write`; cancel → `AuditLog`.
- Phase 11: `organization.audit.read`; `writeAuditLog` helper.
- **No** `competency.override.*` permissions yet.

### 2.7 Temporal conventions (reuse)

| Domain | Policy | Module |
|--------|--------|--------|
| P–J links | `validFrom` inclusive, `validTo` exclusive | `shared/date-interval.js` |
| Assignments | `startDate`/`endDate` inclusive end | `assignment-resolution.js` |
| Propagation | `effectiveFrom`/`effectiveTo` (inclusive both in loader today) | `competency-effective-resolution.service.js` |

**Recommendation for overrides:** adopt **`isIntervalValidOnDate`** (Phase 10) for override rows; document propagation alignment as separate cleanup (out of Stage H scope unless approved).

### 2.8 What must not be duplicated

- Do **not** store exceptions as junction line deletes.
- Do **not** use `EmployeeCompetency` (assessed **actual** level) for **expected** overrides.
- Do **not** add a second merge engine; extend provenance on the existing merge output.

---

## 3. Stage B — Product decisions (recommendations)

### 3.1 Override scope

| Option | Recommendation | Consequence |
|--------|----------------|-------------|
| **EMPLOYEE only** | **Phase H MVP — required** | Exceptions for one person; does not change position-wide catalog. |
| **POSITION** | **Phase H MVP — required** | Seat-level policy (e.g. “this post exempt from unit propagation X”); affects position effective API and employees on that primary post. |
| **DEPARTMENT** | **Defer Phase H+1** | Rare; overlaps propagation admin; higher governance risk. |
| **COMPANY / JOB** | **Exclude** | Use junction/profile edits instead; overrides are for **exception** not baseline definition. |

**Decision:** Implement **EMPLOYEE + POSITION** in Stage H; schema may use generic `targetType` enum for future DEPARTMENT without enabling API day one.

### 3.2 Override effects

| Effect | Support | Business meaning |
|--------|---------|-------------------|
| **EXCLUDE** | **Yes (MVP)** | Inherited/direct merged expectation **hidden** from effective output for the target; sources remain in provenance. |
| **LEVEL** | **Yes (MVP)** | Replace merged `finalLevelId` with `overrideLevelId` for the target context only. |
| **IMPORTANCE / WEIGHT** | **No (defer)** | Junction already carries weight; override explosion. |

**EXCLUDE** must require non-empty `reason` (text, max length e.g. 500).

### 3.3 Precedence (deterministic)

Apply **after** `MAX_LEVEL` merge, scoped by resolution context:

1. Collect **ACTIVE** overrides valid on `asOfDate` for:
   - `EMPLOYEE` + `employeeId` (employee resolution),
   - `POSITION` + `positionId` (when resolving with that primary position or position effective API),
   - (future) `DEPARTMENT` + `workDepartmentId`.

2. **Specificity** (same `competencyId`, multiple targets):  
   **EMPLOYEE > POSITION > DEPARTMENT** (employee wins over seat over unit).

3. **Effect strength** (same target, same competency, multiple rows — should be prevented by DB):  
   If ever present, **EXCLUDE > LEVEL**; tie-breaker `updatedAt` desc, then `id`.

4. **Interaction with contributions:**
   - **Contributions unchanged** in storage and in `provenance.contributions`.
   - **EXCLUDE:** competency **omitted** from top-level `competencies[]`; include `provenance.overridesApplied: [{ effect: "EXCLUDE", ... }]` in a shadow record or in resolution meta list `suppressedExpectations[]` (see §4).
   - **LEVEL:** `data.levelId` = override level; `provenance.finalLevelId` updated; `provenance.mergeRule` becomes `MAX_LEVEL_WITH_OVERRIDE`; contributions array intact.

5. **Direct-only competency:** EXCLUDE still valid (removes employee expectation). LEVEL on direct-only sets level without deleting other scopes’ contributions in provenance (employee output still one merged row).

### 3.4 Lifecycle

**Do not** attach overrides to `EntityProfile` draft/apply.

Recommended status enum (align naming with `CompetencyExpectationStatus` where possible):

| Status | Meaning |
|--------|---------|
| `DRAFT` | Editable by writer |
| `PENDING_APPROVAL` | Awaiting approver |
| `ACTIVE` | Participates in resolution |
| `REJECTED` | Terminal; never applied |
| `SUPERSEDED` | Replaced by newer ACTIVE row for same (target, competency, effect) |
| `CANCELLED` | Revoked early; optional `cancelledAt` |

Transitions mirror goal/competency section patterns: `submit` → `PENDING_APPROVAL`; `approve` → `ACTIVE`; `reject` → `REJECTED`; new version **supersedes** prior ACTIVE.

**Consequence:** Resolution only reads **`ACTIVE`** overrides; audit captures approve/reject.

### 3.5 Temporal behavior

- Fields: `validFrom` (required, inclusive), `validTo` (optional, **exclusive**, Phase 10 semantics).
- Resolution: load overrides where `isIntervalValidOnDate(override, asOfDate)`.
- Historical snapshot: frozen JSON unaffected; live resolve at past `asOfDate` applies overrides valid then.
- **Future-dated** override must not affect earlier `asOfDate`.

---

## 4. Stage C — Proposed data model

### 4.1 Table: `competency_expectation_overrides`

Prisma model name: **`CompetencyExpectationOverride`**

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `id` | UUID | yes | PK |
| `companyId` | UUID | yes | Tenant |
| `targetType` | enum | yes | `EMPLOYEE` \| `POSITION` \| (`DEPARTMENT` future) |
| `targetId` | UUID | yes | FK shape per target (composite with `companyId`) |
| `competencyId` | UUID | yes | `(competencyId, companyId)` FK |
| `effect` | enum | yes | `EXCLUDE` \| `LEVEL` |
| `overrideLevelId` | UUID | conditional | Required if `effect = LEVEL`; FK to `CompetencyLevel` |
| `reason` | text | yes | Business justification |
| `status` | enum | yes | Lifecycle §3.4 |
| `validFrom` | date | yes | |
| `validTo` | date | no | Exclusive end |
| `createdById` | UUID | yes | |
| `approvedById` | UUID | no | Set on approve |
| `approvedAt` | timestamp | no | |
| `createdAt` | timestamp | yes | Recorded time |
| `updatedAt` | timestamp | yes | |
| `cancelledAt` | timestamp | no | |
| `cancelledById` | UUID | no | |

**Omitted (optional later):** `propagationId` filter (“only exclude from this propagation”) — reduces complexity; specify in unresolved decisions.

### 4.2 Integrity rules (migration proposal)

- Composite FKs: `(employeeId, companyId)`, `(positionId, companyId)`, `(competencyId, companyId)`, `(overrideLevelId, competencyId)` as per schema patterns.
- CHECK: `effect = LEVEL` ⇒ `overrideLevelId` not null.
- CHECK: `validTo` null or `validTo > validFrom`.
- Partial unique (proposal): at most one **ACTIVE** row per `(companyId, targetType, targetId, competencyId)` — supersede on new approval.
- Exclusion constraint (optional): no overlapping **ACTIVE** intervals for same key (Phase 10 style) — or enforce in service + DB.

### 4.3 Distinction from `PersonCompetency`

| | PersonCompetency (junction) | CompetencyExpectationOverride |
|---|---------------------------|-------------------------------|
| Purpose | Define/add **expected** line on employee profile | **Exception** to merged expectations |
| Resolution | DIRECT contribution | Post-merge filter/level replace |
| Workflow | EntityProfile competency section | Standalone override workflow |

Long-term: document in API that employee **additional** expectations remain junction; **exceptions** use override API.

---

## 5. Stage D — Resolution and provenance design

### 5.1 Pipeline (employee / position effective)

```text
loadDirectContributions(descriptors)
loadPropagatedDepartmentContributions(position, asOfDate)
mergeCompetencyContributions([...])     // unchanged
loadCompetencyExpectationOverrides(context, asOfDate)
applyCompetencyExpectationOverrides(merged, overrides)   // NEW
return competencies[]
```

### 5.2 `applyCompetencyExpectationOverrides` behavior

For each merged bucket (by `competencyId`):

1. Resolve applicable override (precedence §3.3).
2. If **EXCLUDE:** do not add to output array; push to `resolution.suppressedExpectations[]` (or keep internal-only meta) with full provenance copy + `overridesApplied`.
3. If **LEVEL:** emit row with updated `data.levelId` / `provenance.finalLevelId`; set `provenance.mergeRule = "MAX_LEVEL_WITH_OVERRIDE"`; append to `provenance.overridesApplied[]`.

### 5.3 Provenance extensions (backward compatible)

```json
"provenance": {
  "finalLevelId": "...",
  "finalLevelRank": 3,
  "mergeRule": "MAX_LEVEL_WITH_OVERRIDE",
  "contributions": [ "... unchanged ..." ],
  "overridesApplied": [
    {
      "overrideId": "...",
      "effect": "EXCLUDE",
      "targetType": "EMPLOYEE",
      "targetId": "...",
      "reason": "...",
      "validFrom": "2024-01-01",
      "validTo": null
    }
  ]
}
```

For excluded items, mirror structure under `suppressedExpectations[]` at resolution root so UIs can explain “why not listed.”

### 5.4 Snapshot immutability

Evaluation snapshot stores resolved JSON at capture time — overrides active at `asOfDate` are **frozen** in snapshot. No retroactive change.

### 5.5 Tenant isolation

All queries: `companyId` from route + composite FKs; cross-tenant override IDs rejected at create.

---

## 6. Stage E — Authorization design

New catalog entries (assignable):

| Permission | Use |
|------------|-----|
| `competency.override.read` | List/get overrides |
| `competency.override.write` | Create/edit DRAFT, submit, cancel own draft |
| `competency.override.approve` | Approve/reject PENDING_APPROVAL |

Enforcement:

- Tenant gate: `requireGoalDefinitionTenantGate` / `assertTenantCompanyGate`.
- **EMPLOYEE** overrides: `goals.definitions.scope.employee` write **or** approver permission **or** employee-self read-only for own ACTIVE overrides (read only — **not** write unless product expands).
- **POSITION** overrides: `positions.write` or dedicated override write (recommend **override permissions** primarily to avoid conflating org structure edits).

`COMPANY_ADMIN` implicit grant via `userHasPermission`.

**Audit:** on create, submit, approve, reject, cancel, end validity → `AuditLog` actions e.g. `COMPETENCY_EXPECTATION_OVERRIDE_APPROVED` (Phase 11 writer).

No hardcoded `HR_MANAGER` role.

---

## 7. Stage F — Testing strategy (Stage H)

| # | Scenario | Type |
|---|----------|------|
| 1 | Direct + inherited merge unchanged without override | Unit |
| 2 | EXCLUDE removes output but keeps contributions in provenance | Unit |
| 3 | LEVEL overrides MAX_LEVEL result | Unit |
| 4 | EMPLOYEE override beats POSITION on same competency | Unit |
| 5 | Conflicting ACTIVE rejected at create | Unit + DB |
| 6 | Non-ACTIVE override ignored | Unit |
| 7 | `asOfDate` before `validFrom` / on `validTo` (exclusive) | Unit |
| 8 | Approval lifecycle | Route/service |
| 9 | Tenant 403 cross-company | Route |
| 10 | Unauthorized role 403 | Auth |
| 11 | Profile resolution integration regression | Existing suite + new cases |
| 12 | PostgreSQL: unique ACTIVE + interval overlap | DB integration |

---

## 8. Stage G — API proposal (Stage H)

Prefix: `/api/companies/:companyId`

| Method | Path | Notes |
|--------|------|-------|
| GET | `/employees/:employeeId/competency-expectation-overrides` | Filters: status, competencyId, asOfDate (validity) |
| POST | `/employees/:employeeId/competency-expectation-overrides` | Create DRAFT |
| PATCH | `/competency-expectation-overrides/:overrideId` | DRAFT only |
| POST | `/competency-expectation-overrides/:overrideId/submit` | |
| POST | `/competency-expectation-overrides/:overrideId/approve` | |
| POST | `/competency-expectation-overrides/:overrideId/reject` | |
| POST | `/competency-expectation-overrides/:overrideId/cancel` | ACTIVE → CANCELLED |
| POST | `/competency-expectation-overrides/:overrideId/end` | Set `validTo` |
| GET | `/positions/:positionId/competency-expectation-overrides` | Same pattern |

List default: **current** validity (today) unless `asOfDate` or `includeHistory=true` (align Phase 10 list pattern).

---

## 9. Migration proposal (Stage H — not executed)

1. Prisma enum: `CompetencyExpectationOverrideTargetType`, `CompetencyExpectationOverrideEffect`, `CompetencyExpectationOverrideStatus`.
2. Table `competency_expectation_overrides` + indexes `(companyId, targetType, targetId, status)`, `(companyId, competencyId, status)`.
3. Permission seeds + `COMPANY_ADMIN` grant migration.
4. Optional PostgreSQL exclusion for overlapping ACTIVE intervals.

---

## 10. Risks and unresolved decisions

| ID | Topic | Options |
|----|--------|---------|
| R-1 | Propagation-specific EXCLUDE (“only hide inherited via propagation P”) | Defer vs add optional `propagationId` |
| R-2 | `PersonCompetency` naming / convergence | Rename doc only vs migrate junction semantics |
| R-3 | Department-level overrides | Defer vs Phase H |
| R-4 | LEVEL vs MAX when override level **lower** than merge | Policy: override always wins vs min/max rule |
| R-5 | Align propagation `effectiveTo` with exclusive semantics | Separate hygiene task |
| R-6 | `suppressedExpectations` in resolution JSON contract | Breaking for clients vs extension field |

---

## 11. Approval gate — Stage H checklist

Implementation may start **only after explicit product approval** of:

- [ ] Scope: EMPLOYEE + POSITION (MVP)
- [ ] Effects: EXCLUDE + LEVEL
- [ ] Precedence policy (§3.3)
- [ ] Lifecycle (§3.4)
- [ ] Temporal: Phase 10 `date-interval.js`
- [ ] Provenance shape (§5.3)
- [ ] Permissions (§6)
- [ ] Unresolved items R-1, R-4, R-6

**Stage H deliverables:** schema, migration, services, routes, merge integration, audit, tests, update `PD_INH_2` limitations section.

---

*End of Phase 12 specification (Stages A–G). No implementation in this phase.*