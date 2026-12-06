# Performance & competency redesign — Phase 0 SPEC

**Status:** Implemented; additive migrations are applied to the local database. Current implementation details are summarized in
[`EXPECTED_COMPETENCIES.md`](./EXPECTED_COMPETENCIES.md); this document began as a
pre-implementation specification and its rollout notes below are historical where
they conflict with that implementation summary.
**Scope:** Admin hub, employee read-only grouped view, APIs, data rules. **Out of scope:** evaluation cycles, scoring, 360, manager assessment UI, Phase 12 overrides.

**Approved product principles (2025-12-05):**

1. Competency sources are **مدیر شرکت (`MANAGER`)** and **AI (`AI`)**. Performance goals are manager-defined. Employee does not self-report goals or competencies.
2. **Triple identity** on every displayed goal/competency line: **owner**, **source**, **validity** (status + temporal rules at `asOfDate`).
3. Employee lists use **real owners** — no merge across levels, no `MAX_LEVEL` merge, no re-homing propagated lines to position.
4. **Org structure** (graphs) is separate from goals/competencies (`GET /api/me/profile/org-placement` and related org APIs only).
5. **Basic info** (company, department, position, job) is edited on master models — **not** stored in `EntityProfile`.

---

## 1. Surfaces

### 1.1 Admin — single hub

**Route (UI):** `/expectations` → «مدیریت عملکرد و شایستگی».

**Owners (`EntityProfileScope`):** `COMPANY` | `DEPARTMENT` | `POSITION` | `JOB` | `EMPLOYEE`.

**Per owner, three tabs:**

| Tab | Data source | Notes |
|-----|-------------|--------|
| اطلاعات پایه | `Company`, `Department`, `Position`, `Job`, `Employee` (+ person) APIs | No `EntityProfile` fields for master attributes |
| اهداف عملکردی | `EntityProfile` + `PerformanceGoalDefinition` | Versioned draft/submit/approve/apply (existing goal-definition flows) |
| شایستگی‌ها | `EntityProfile` + junction lines | Sub-sections: **مدیر شرکت** (`MANAGER`) / **AI** (`AI`) — never merged in UI |

**Architecture vs rollout:**

- **Component contract and backend owner APIs** must support all five owners from day one (`PerformanceCompetencyHub` already lists all scopes in `hubScopes`).
- **UI rollout** may ship company + department first, then position, job, employee — without changing route shapes or junction scope config (`competency-profile.junction.js`).

**Goal source rules (admin):**

| Owner | Manager goals | AI goals |
|-------|---------------|-----------|
| COMPANY | Yes | Not generated |
| DEPARTMENT | Yes | Not generated |
| POSITION | Yes | Not generated |
| JOB | Yes | Not generated |
| EMPLOYEE | Yes | Not generated |

**Competency source rules:** `MANAGER` + `AI` for all five owners.

**AI behaviour:** No synthetic data. Empty AI subsection until an `AiRun` is applied; applied lines get `source = AI` and an associated run.

### 1.2 Employee profile

Three **independent** sections:

1. **جایگاه سازمانی و روابط داخل واحد** — existing `GET /api/me/profile/org-placement` (React Flow). Built from `Department.parentId`, `PositionRelation`, active assignments. Goals/competencies do not feed this graph.
2. **اهداف عملکردی** — grouped by owner (read-only).
3. **شایستگی‌ها** — grouped by owner; within each group split **مدیر شرکت** / **AI** (read-only).

Self-service performance and competency editing is disabled; personal HR data and experience/education/training remain separate.

---

## 2. Core invariant: triple identity

Every item in employee (and admin list) views MUST expose:

```ts
type OwnerRef = {
  type: "COMPANY" | "DEPARTMENT" | "POSITION" | "JOB" | "EMPLOYEE";
  id: string;           // companyId for COMPANY
  title: string | null; // display label
};

type SourceRef = "MANAGER" | "AI";
// Legacy enum values may remain in the database, but are not used by this UI.

type ValidityRef = {
  status: string;              // definition/line status enum value
  validFrom: string | null;    // ISO date — see §4
  validTo: string | null;      // ISO date — see §4
  effectiveOnAsOfDate: boolean; // computed for response
  profileId: string | null;    // EntityProfile version when applicable
  propagationId?: string | null; // only when line is included via propagation visibility
};
```

**Example (intent):** competency X **belongs to** unit «توسعه» (`DEPARTMENT`), **set by** مدیر شرکت (`MANAGER`), **valid** on `asOfDate`.

---

## 3. Employee grouping order

Visible employee groups in the current self view:

| displayOrder | ownerType | Group title (fa) |
|--------------|-----------|------------------|
| 10 | DEPARTMENT | واحد سازمانی من |
| 20 | POSITION | پست من |
| 30 | JOB | شغل من |
| 40 | EMPLOYEE | شخص من |

Company profile data is not returned to employees. Empty manager/AI groups remain distinct.

**Within each group:** partition items by `source`:

- `manager[]` — `source === "MANAGER"`
- `ai[]` — `source === "AI"`

Same competency id at two owners or two sources → **two rows** in two buckets; never dedupe.

---

## 4. Display eligibility (`asOfDate`)

Query: `GET ...?asOfDate=YYYY-MM-DD` (optional; default server local date, same pattern as `person-profile-insights.routes.js`).

**Context resolution (v1):** primary position and primary job via `resolvePrimaryPositionAssignment` / `resolvePrimaryJobAssignment` (`assignment-resolution.js`). Response must include assignment ids (§6).

An item is **included** only if **all** of the following hold:

1. **Company scope:** `companyId` matches the authenticated employee’s company.
2. **Assignment scope:** primary position/job assignments are active on `asOfDate` (`isAssignmentActiveOnDate`) and `workDepartmentId` resolved for department-owned content.
3. **Status:** goal definition / competency line status is display-eligible (see below).
4. **Temporal validity** at `asOfDate` (unified **contract**; implementation may layer existing helpers).

### 4.1 Goals (`PerformanceGoalDefinition`)

| Check | Implementation reference |
|-------|---------------------------|
| Status | `ACTIVE` only for employee read view |
| Interval | `isIntervalValidOnDate({ validFrom, validTo }, asOfDate)` — inclusive start, **exclusive** end (`date-interval.js`) |
| Profile | Definition’s `profileId` belongs to an `EntityProfile` effective on `asOfDate` for that owner (`selectEntityProfileForAsOfDate` / `isEntityProfileEffectiveOnDate`) |

**Null `validFrom`/`validTo`:** Treat as open-ended on that side for display (document in Phase 4 service; align with goal CRUD validation rules).

### 4.2 Competency junction lines

| Check | Implementation reference |
|-------|---------------------------|
| Line status | `ACTIVE` (`effectiveCompetencyLineWhere`) |
| Profile version | Line’s `profileId` null **or** linked profile effective on `asOfDate` |
| EntityProfile window | Parent profile `effectiveFrom`/`effectiveTo`/`activatedAt` rules (`entity-profile-effective.js`) |
| Propagation (department lines visible because employee’s position is in scope) | `DepartmentCompetencyPropagation.status === ACTIVE` and `isPropagationEffectiveOnDate` |

**Gap (Phase 1 optional migration):** Junction tables have **no** `validFrom`/`validTo` on the line row. Temporal display for competencies is therefore:

- profile version window + line status + propagation window;

not the same fields as goals until Phase 1 adds line-level dates **or** product accepts profile-level timing only. SPEC **contract** still exposes `validFrom`/`validTo` on `ValidityRef` (nullable) for goals; for competencies use profile/propagation dates in those slots when line dates are absent.

### 4.3 Propagation date policy (documented inconsistency)

| Mechanism | End date rule (current code) |
|-----------|------------------------------|
| Goals | `validTo` **exclusive** (`date-interval.js`) |
| Propagation | `effectiveTo` **inclusive** (`isPropagationEffectiveOnDate`: fails when `effectiveTo < asOf`) |

Phase 4 implementation must use **existing** functions per mechanism; Phase 1+ may align propagation to half-open intervals in a dedicated migration (out of Phase 0).

---

## 5. Propagation (`DepartmentCompetencyPropagation`)

**Verified behaviour (PD-INH-1 + code):**

- Lines remain on **`DepartmentCompetency`**; **no copy** to `position_competencies`.
- Resolution for **effective/merge APIs** re-labels contributions as `INHERITED` with owner still **`DEPARTMENT`** (`competency-effective-resolution.service.js`).

**Rules for `assigned-performance-competency-view`:**

| Content | Owner group | Notes |
|---------|-------------|--------|
| Direct `DepartmentCompetency` | DEPARTMENT | `propagationId: null` |
| Same lines included because propagation matches employee’s primary `positionId` | **DEPARTMENT** (not POSITION) | Set `validity.propagationId`; optional `delivery: "PROPAGATION"` flag on DTO |
| `PositionCompetency` | POSITION | Never include propagated department lines here |

Do **not** use `buildEffectiveCompetenciesFromContext` / `mergeCompetencyContributions` for this endpoint.

**References:** `docs/PD_INH_1_COMPETENCY_PROPAGATION.md`, `department-competency-propagation.service.js`.

---

## 6. API: employee assigned view

### 6.1 Endpoint

```
GET /api/me/profile/assigned-content?asOfDate=YYYY-MM-DD
```

**Auth:** authenticated employee; company from tenant context.

The endpoint derives company and employee identity from the authenticated user's employee record; it does not accept an arbitrary owner ID.

### 6.2 Response shape (top level)

```json
{
  "success": true,
  "data": {
    "asOfDate": "YYYY-MM-DD",
    "department": { "id": "...", "positions": [], "people": [], "positionRelations": [] },
    "goals": [{ "scope": "JOB", "ownerId": "...", "items": [] }],
    "competencies": [
      { "source": "MANAGER", "owners": [{ "scope": "JOB", "ownerId": "...", "items": [] }] },
      { "source": "AI", "owners": [{ "scope": "JOB", "ownerId": "...", "items": [] }] }
    ]
  }
}
```

Not a flat `groups` root — `context` is sibling to `goals` and `competencies`.

### 6.3 `context` object

Reuse field names from `buildEmployeeOrgContext` / `getEmployeeOrgPlacement` where possible.

| Field | Type | Source |
|-------|------|--------|
| `asOfDate` | date | query or default |
| `company` | `{ id, name }` | `Company` |
| `employee` | `{ id, employeeCode, displayName }` | `Employee` + person |
| `workDepartmentId` | uuid \| null | primary position assignment |
| `department` | `{ id, name, code }` \| null | work department |
| `positionAssignmentId` | uuid \| null | primary assignment row id |
| `position` | `{ id, title, positionCode }` \| null | |
| `jobAssignmentId` | uuid \| null | primary job assignment row id |
| `job` | `{ id, title, code }` \| null | |

If primary position or job cannot be resolved unambiguously, return **409** with existing assignment error codes (`assignment-resolution.js`) — same as org-placement.

### 6.4 Group object

```ts
type PerformanceGroup = {
  ownerType: "COMPANY" | "DEPARTMENT" | "POSITION" | "JOB" | "EMPLOYEE";
  ownerId: string;
  title: string;
  displayOrder: number;
  manager: GoalItem[];  // goals only in goals
  ai: GoalItem[];
};

type CompetencyGroup = {
  ownerType: ...;
  ownerId: string;
  title: string;
  displayOrder: number;
  manager: CompetencyItem[];
  ai: CompetencyItem[];
};
```

### 6.5 Goal item DTO (align `mapDefinition` in `goal-definition.service.js`)

Include at minimum:

- `id`, `profileId`, `title`, `description`, `kpi`, `measurementType`, `measurementDirection`, `targetValue`, `unit`, `weight`, `priority`, `sortOrder`, `measurementFrequency`, `source`
- `validity`: triple block (§2)
- `qualitativeCriteria[]` when `measurementType === "QUALITATIVE"`

Decimal fields as **strings** in JSON (existing API convention).

### 6.6 Competency item DTO

Align junction list selects used in `competency-profile.service.js` / position-job services:

- `id` (junction row id), `profileId`, `competencyId`, `competency: { id, name, code? }`
- `expectedLevelId`, `expectedLevel: { id, level, title }` (POSITION/JOB use `requiredLevel` in DB — map to `expectedLevel` in DTO for employee UI consistency)
- `importance`, `weight`, `description` when present on junction (see §7 — `PersonCompetency` gap)
- `source`, `aiRunId`
- `validity` (§2)
- optional `delivery`: `"DIRECT" | "PROPAGATION"`

---

## 7. Phase 0 — codebase gap report

### 7.1 API status

| Item | Status |
|------|--------|
| `GET /api/me/profile/assigned-content` | Implemented for the signed-in employee |
| Company basic profile content and manager/AI competency profile groups | Implemented in profile views |
| AI generation service | Not implemented; no AI test output is fabricated |

### 7.2 Endpoints to **stop using** for employee display

| Endpoint | Reason |
|----------|--------|
| `GET /api/me/profile/resolution` | Merged/effective model |
| `GET /api/me/profile/competency-unified` | Self vs expected merge / assessment |
| `buildEffectiveCompetenciesFromContext` | MAX_LEVEL merge + propagation re-home for effective list |

Keep for **future evaluation cycles** and audits until explicitly deprecated.

### 7.3 Endpoints to **reuse** (admin / implementation)

| Area | Routes / modules |
|------|------------------|
| Entity profiles | `/api/companies/:companyId/entity-profiles/*` |
| Goal definitions | `/api/companies/:companyId/entity-profiles/:profileId/goal-definitions` |
| Competency lines | `/api/companies/:companyId/entity-profiles/:profileId/competency-lines` |
| Propagation | `/api/companies/:companyId/departments/:departmentId/competency-propagations` |
| Org placement | `/api/me/profile/org-placement` |

### 7.4 Schema / product gaps (Phase 1 migrations)

| Gap | Detail |
|-----|--------|
| `Department.mission`, `process`, `supplementaryDescription` | Present in the current schema |
| `assessmentMethod` on junction lines | Present in the competency junction schema |
| `PersonCompetency` | Retains the existing individual-level field shape |
| `EMPLOYEE_INPUT` / `ADMIN` | Legacy enum values may remain; new manager records use `MANAGER` |

### 7.5 Frontend

| Item | Location |
|------|----------|
| Hub scopes (5 owners) | `PerformanceCompetencyHub.tsx` |
| Legacy employee self-report forms | Removed from profile UI; associated write APIs reject performance and competency self-input |
| Org graphs | `ProfileOrgPlacementSection` — keep |

### 7.6 Self-service API status

The following writes are disabled/403:

- person competency self-level fields on `person-competencies.routes.js`
- position/job profile performance and competency mutations
- person performance self-report mutations under `/api/me/profile/person`

(Exact route list to be frozen in Phase 6 task; not changed in Phase 0.)

---

## 8. Admin hub — implementation notes (Phase 2–3)

**Single component:** `OwnerPerformanceHub` (evolution of `PerformanceCompetencyHub` + `ExpectationsOwnerPanel`).

**Owner parameterization:**

```ts
type OwnerKey =
  | { scope: "COMPANY"; companyId: string }
  | { scope: "DEPARTMENT"; departmentId: string }
  | { scope: "POSITION"; positionId: string }
  | { scope: "JOB"; jobId: string }
  | { scope: "EMPLOYEE"; employeeId: string };
```

**Competency tab:** list draft/active profile lines filtered by `source` for display only (two lists). Apply/submit flows unchanged.

**Goals tab:** manager-defined goals are available at all five owners, including EMPLOYEE; employees cannot write them.

---

## 9. Execution phases

| Phase | Work | DB/code |
|-------|------|---------|
| **0** | This SPEC + sample JSON + approval | None |
| **1** | Migrations (§7.4), basic-info forms on master models | Yes |
| **2** | Admin hub architecture (5 owners); UI company + department | Yes |
| **3** | Hub UI position, job, employee | Yes |
| **4** | `assigned-performance-competency-view` + employee profile panels | Yes |
| **5** | Integrate org structure section (already built) with profile layout | UI |
| **6** | Disable self-assessment APIs, dashboard cleanup, tests | Yes |

---

## 10. Sample payload

See **[`docs/samples/assigned-performance-competency-view.sample.json`](./samples/assigned-performance-competency-view.sample.json)** — fictional UUIDs, realistic field names for implementation review.

---

## 11. Approval checklist

- [x] Group order and company-last confirmed  
- [x] Triple identity on every item confirmed  
- [x] Propagation ownership (DEPARTMENT group only) confirmed  
- [x] Temporal rules §4 accepted (including competency vs goal field gap)  
- [x] Sample JSON accepted as contract reference  
- [x] Phase 1 migration list §7.4 accepted  

**After all boxes:** proceed to Phase 1 migrations.

---

## 12. Related documents

- `docs/PD_INH_1_COMPETENCY_PROPAGATION.md`
- `docs/COMPETENCY_RESOLUTION_ARCHITECTURE.md` (effective merge — **not** employee list)
- `docs/ENTITY_PROFILE_STATE_MACHINES.md`
- `docs/PHASE_12_COMPETENCY_OVERRIDE_SPEC.md` (future; separate from this redesign)