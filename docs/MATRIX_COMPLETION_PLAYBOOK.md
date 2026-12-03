# Phase 8 Preparation — Matrix Completion Playbook

**Status:** Documentation only (no code changes).  
**Baseline:** Through Phase 7.2 (`docs/POST_PHASE_7_2_ARCHITECTURE_BACKLOG_REPORT.md`).  
**Sources:** `src/app.js`, route schemas, authorization modules, `permissions.catalog.js`, services.

**Scope:** Complete a five-level HR matrix **without calling external AI**. Manual data must use existing draft/submit/apply and goal-approval workflows. For goal/competency content, use `source: "ADMIN"` (or `EMPLOYEE_INPUT` where appropriate on goals). **Do not** use `source: "AI"` for hand-entered data.

**Future AI (out of scope here):** Send one section → JSON contract → validate → store on section as draft → existing submit/approve/apply. No AI HTTP surface is registered in `app.js` today (`createAiRun` exists only in `entity-profile.service.js`).

---

## Response envelope (all JSON APIs)

Successful handlers use `src/utils/response.js`:

```json
{
  "success": true,
  "message": "<Persian user message>",
  "data": { }
}
```

Errors use `success: false`, `message`, `code`, optional `details` (`app.js` error handler).

---

## Authentication and tenant context

| Mechanism | Routes | Rule |
|-----------|--------|------|
| `fastify.authenticate` | Nearly all `/api/*` except some auth | Sets `request.auth.userId` |
| `requireGoalDefinitionTenantGate` | `/api/companies/:companyId/*` (goals, entity-profile, departments, evaluations, profile-resolution, employee-competencies, employees, competencies) | Requires `UserCompanyRole` **or** `UserPositionScope` for `params.companyId` (`assertTenantCompanyGate`) |
| `resolveCompanyTenantContext` | `/api/company/*` (via `companyContext.js`) | Single company: `COMPANY_ADMIN` **or** one tenant from roles/scopes; sets `request.auth.companyId` |
| `requireOrganizationPermission(code)` | Legacy company routes (read/write per module) | `COMPANY_ADMIN` **or** `userHasPermission` for that code |
| Service-level RBAC | Goals, departments, entity-profile competency, evaluations snapshot | `goal-definition.authorization.js`, `department.authorization.js`, `evaluation.authorization.js`, etc. |

`COMPANY_ADMIN` for a company implicitly passes all **assignable** permissions (`rbac.service.js`).

---

## Part 1 — API catalog (verified routes)

Prefixes from `src/app.js`. Fine-grained auth is enforced in **services** unless noted.

### 1.1 Foundation (catalog & org)

| Method | Full path | Route permission (middleware) | Service auth | Params / query / body (from schema) | DB prerequisites |
|--------|-----------|------------------------------|--------------|--------------------------------------|------------------|
| GET | `/health` | None | None | — | — |
| POST | `/api/auth/login` | None | — | See `auth.route.js` | User, company role |
| GET | `/api/company/profile` | `company_profile.read` | Same in service | — | Company row |
| PATCH | `/api/company/profile` | `company_profile.write` | Same | Body: name, industry, … (`companyProfile.route.js`) | — |
| GET | `/api/company/competency-categories` | `competency_categories.read` | — | — | — |
| POST | `/api/company/competency-categories` | `competency_categories.write` | — | name, … | — |
| GET | `/api/companies/:companyId/competencies` | Tenant + `competencies.read` | — | `companyId` | — |
| POST | `/api/companies/:companyId/competencies` | Tenant + `competencies.write` | — | name, categoryId, … | Category in tenant |
| POST | `/api/company/competencies/:id/levels` | Legacy tenant + levels route | — | level fields | Competency exists |
| GET | `/api/company/positions` | `positions.read` | — | pagination query | — |
| POST | `/api/company/positions` | `positions.write` | — | title, departmentId, … | Department if set |
| GET | `/api/company/jobs` | `jobs.read` | — | — | — |
| POST | `/api/company/jobs` | `jobs.write` | — | title, … | — |
| GET | `/api/companies/:companyId/departments` | Tenant gate | `departments.read` or admin or dept scope (by-id) | page, pageSize, status, parentId, search | — |
| POST | `/api/companies/:companyId/departments` | Tenant gate | `departments.write` or admin | name required; optional parentId, managerPositionId, … | Parent dept if set |
| PUT | `/api/companies/:companyId/departments/:id/manager` | Tenant gate | `departments.manager` or admin | managerPositionId | Position in company |

### 1.2 People

| Method | Full path | Middleware | Service | Body highlights | Prerequisites |
|--------|-----------|------------|---------|-----------------|---------------|
| GET | `/api/companies/:companyId/employees` | Tenant + `employees.read` | Same | page, limit, search | — |
| POST | `/api/companies/:companyId/employees` | Tenant + `employees.write` | Same | person, user, optional employee | Unique user fields |
| POST | `/api/me/profile/person/positions` | Authenticated employee | Person context | positionId, assignmentType, startDate, optional workDepartmentId | Position in employee’s company |
| POST | `/api/me/profile/person/jobs` | Authenticated employee | — | jobId, startDate, … | Job in company |
| PATCH | `/api/me/profile/person/positions/:assignmentId` | Authenticated employee | — | workDepartmentId, … | Own assignment |
| PATCH | `/api/company/position-assignments/:assignmentId/work-department` | Tenant + `position_assignments.write` | Same | `workDepartmentId` uuid\|null | Assignment in admin company context |

**Admin assignments (8.1 + 8.2.2):** `GET/POST/PATCH .../position-assignments`, `POST .../position-assignments/:id/end`, same pattern for `job-assignments`. Permissions: `position_assignments.write`, `employees.write`. Self-service: `/api/me/profile/person/*`.

### 1.3 Entity profile & competency (matrix “expected competency”)

Base: `/api/companies/:companyId` + `requireGoalDefinitionTenantGate`.  
Service: `assertGoalDefinitionActor` (read/write/approve by scope).

| Method | Path suffix | Body / query | Workflow state |
|--------|-------------|--------------|----------------|
| POST | `/entity-profiles` | `scope` enum; owner fields per scope (see below) | Creates profile `DRAFT` + sections PERFORMANCE (`source` ADMIN), COMPETENCY (`source` AI on **section metadata** only) |
| GET | `/entity-profiles` | query: `scope`, owner ids | Lists versions |
| GET | `/entity-profiles/compare` | `left`, `right` profile UUIDs | Compare competency versions |
| GET | `/entity-profiles/:profileId/competency-lines` | — | Lists lines on profile |
| PUT | `/entity-profiles/:profileId/competency-lines` | `competencies[]`: competencyId, requiredLevelId\|expectedLevelId, importance, weight, … | Replaces **DRAFT** lines; junction `source` default **`ADMIN`** in service (`replaceCompetencyLinesForProfile`) |
| POST | `/entity-profiles/:profileId/competency-section/submit` | — | Profile → `PENDING_APPROVAL`; competency section & DRAFT lines → `PENDING_APPROVAL` |
| POST | `/entity-profiles/:profileId/competency-section/reject` | — | Approver; back to `DRAFT` |
| POST | `/entity-profiles/:profileId/apply` | optional `aiRunId` | Profile → `ACTIVE`; prior ACTIVE same owner → `SUPERSEDED`; promotes lines; **do not pass `aiRunId` in manual playbook** |

**Owner shape** (`entity-profile.validation.js`):

| scope | Required in POST body | Forbidden |
|-------|------------------------|-----------|
| COMPANY | — (only `scope`) | departmentId, positionId, jobId, employeeId |
| DEPARTMENT | `departmentId` | positionId, jobId, employeeId |
| POSITION | `positionId` | departmentId, jobId, employeeId |
| JOB | `jobId` | departmentId, positionId, employeeId |
| EMPLOYEE | `employeeId` | departmentId, positionId, jobId |

**Alternate path (same versioning logic, legacy URL):**

- `PUT /api/company/positions/:id/competencies` — `positions.write`; creates/uses draft entity profile + apply in transaction (`position.service.js`).
- `PUT /api/company/jobs/:jobId/competencies` — `jobs.write`; same for job.

### 1.4 Performance goal definitions

| Method | Path suffix | Body | Workflow |
|--------|-------------|------|----------|
| GET | `/entity-profiles/:profileId/goal-definitions` | — | List |
| POST | `/entity-profiles/:profileId/goal-definitions` | `title`, `source` required; enum `ADMIN` \| `AI` \| `EMPLOYEE_INPUT` | Definition `DRAFT`; profile must be `DRAFT` or `PENDING_APPROVAL` |
| GET | `/goal-definitions/:id` | — | Read |
| PATCH | `/goal-definitions/:id` | patch fields | Editable if definition `DRAFT`/`PENDING_APPROVAL` |
| DELETE | `/goal-definitions/:id` | — | Per validation |
| POST | `/goal-definitions/:id/approve` | — | Definition → `ACTIVE` |
| GET | `/goal-definitions/:id/alignments` | — | List edges |
| POST | `/goal-alignments` | fromDefinitionId, toDefinitionId, `alignmentType` `VERTICAL`\|`HORIZONTAL` | Creates alignment |
| DELETE | `/goal-alignments/:id` | — | — |
| PATCH | `/performance-goals/:id` | optional `goalDefinitionId` | `goals.definitions.link_operational` or admin; definition must be `ACTIVE` |

**Manual matrix rule:** use `"source": "ADMIN"` for company/dept/position/job goals; for employee-level manual data use `"ADMIN"` or `"EMPLOYEE_INPUT"`, not `"AI"`.

**Coexistence with competency on same profile:** Add and **approve goals while profile is still `DRAFT`**, then run competency submit/apply. After profile `ACTIVE`, new goal writes require a **new draft profile version** (`POST /entity-profiles` with incremented `version`).

### 1.5 Profile resolution & compare

| Method | Path | Query | Auth (service) |
|--------|------|-------|----------------|
| GET | `/api/companies/:companyId/employees/:employeeId/profile-resolution` | `asOfDate` optional (default today UTC date) | Tenant + admin or `goals.definitions.read` or self employee |
| GET | `/api/companies/:companyId/employees/:employeeId/profile-org-alignment` | `asOfDate` | Tenant + admin or goals read or `profile.ai_compare.read` or self |

**Resolve output (high level):** `context`, `entityProfiles[]`, `goals[]` (with `relationshipType` DIRECT or from alignment), `competencies[]` (COMPETENCY_EXPECTATION), `employeeHumanInput` (sections from `EmployeeProfile`).

**Owners in resolve** (`buildOwnerDescriptors`): COMPANY, DEPARTMENT ( **`workDepartmentId`** from primary position assignment), POSITION, JOB, EMPLOYEE — **not** position’s structural `departmentId` unless used as work dept fallback.

### 1.6 Employee assessed competency (separate from expected)

| Method | Path | Auth (service) |
|--------|------|----------------|
| GET | `/api/companies/:companyId/employee-competencies` | Tenant + `employee_competencies.read` or `goals.definitions.read` or admin |
| POST | `/api/companies/:companyId/employee-competencies/assessments` | `employee_competencies.approve` or `employees.write` or admin; body: employeeId, competencyId, currentLevelId; `source` enum — use **`ASSESSMENT`** for manual, not **`AI`** unless truly from AI |
| POST | `.../:employeeCompetencyId/approve` | approve permission |
| POST | `.../:employeeCompetencyId/reject` | approve permission; status stays `PENDING`, audit only |

### 1.7 Evaluation (Phase 7.1 + 8.2.1 RBAC + 8.2.3 lifecycle)

| Method | Path | Auth (service) | Notes |
|--------|------|----------------|-------|
| GET | `/api/companies/:companyId/evaluation-cycles` | **`evaluation.cycles.read`** | فیلتر query: `status` |
| GET | `/api/companies/:companyId/evaluation-cycles/:cycleId` | **`evaluation.cycles.read`** | |
| POST | `/api/companies/:companyId/evaluation-cycles` | **`evaluation.cycles.write`** | ایجاد |
| PATCH | `/api/companies/:companyId/evaluation-cycles/:cycleId` | **`evaluation.cycles.write`** | State machine + قفل snapshot |
| POST | `/api/companies/:companyId/evaluation-cycles/:cycleId/cancel` | **`evaluation.cycles.write`** | بدون حذف فیزیکی |
| POST | `/api/companies/:companyId/evaluation-cycles/:cycleId/assignments` | **`evaluation.assignments.write`** | چرخه COMPLETED/CANCELLED ممنوع |
| GET | `/api/companies/:companyId/evaluation-assignments/:assignmentId` | **`evaluation.assignments.read`** or evaluator/evaluatee | بدون تغییر |
| PATCH | `/api/companies/:companyId/evaluation-assignments/:assignmentId` | **`evaluation.assignments.write`** | عمدتاً `weight` / وضعیت باز |
| POST | `/api/companies/:companyId/evaluation-assignments/:assignmentId/cancel` | **`evaluation.assignments.write`** | |
| POST | `.../profile-snapshot` | **`evaluation.snapshot.capture`** | بدون تغییر قرارداد |

**Custom HR role (no `COMPANY_ADMIN`):** grant assignable permissions on the company role, e.g. `evaluation.cycles.write`, `evaluation.assignments.write`, `evaluation.assignments.read`, `evaluation.snapshot.capture` (as needed). Catalog codes in `permissions.catalog.js`; DB rows via migration `20261204100000_phase821_evaluation_rbac` or `seed.js` sync for admin role only.

Snapshot shape: `buildEvaluationProfileSnapshot` embeds full `profileResolution` + `schemaVersion`, `warnings` for legacy competency lines without profileId.

### 1.8 Missing HTTP API (verified)

| Need | Model | Status |
|------|--------|--------|
| Position ↔ Job link | `PositionJobRequirement` | **Phase 8.1:** `/api/companies/:companyId/position-job-requirements` (CRUD); used in `profile-resolution.service.js` and snapshot validation |
| AI run lifecycle | `AiRun` | **No route**; service `createAiRun` only |
| Admin creates position/job assignment for employee | `EmployeePositionAssignment` | **Phase 8.1:** `POST .../employees/:employeeId/position-assignments` and `.../job-assignments` |

For playbook execution: use `POST .../position-job-requirements` (8.1); no SQL required for P–J link.

---

## Part 2 — Sample scenario (one company, manual data)

Use placeholders `{companyId}`, `{deptId}`, `{positionId}`, `{jobId}`, `{employeeId}`, `{competencyId}`, `{levelId}`, `{profileId}`, tokens.

### Phase 0 — Auth & admin

1. `POST /api/auth/login` → store JWT / cookie.
2. Actor: `COMPANY_ADMIN` **or** custom role with grants: org catalog as needed, goals scopes, `evaluation.cycles.write`, `evaluation.assignments.write`, `evaluation.snapshot.capture`, etc.

### Phase 1 — Catalog

1. `POST /api/company/competency-categories` (if needed).
2. `POST /api/companies/{companyId}/competencies` → `{competencyId}`.
3. `POST /api/company/competencies/{competencyId}/levels` → `{levelId}`.

### Phase 2 — Org structure

1. `POST /api/companies/{companyId}/departments` → `{deptId}` (work department for assignments).
2. `POST /api/company/positions` with `departmentId: {deptId}` → `{positionId}`.
3. `POST /api/company/jobs` → `{jobId}`.
4. **PositionJobRequirement:** `POST /api/companies/:companyId/position-job-requirements` with `(positionId, jobId)`.
5. Optional: `PUT /api/companies/{companyId}/departments/{deptId}/manager` with `managerPositionId`.

### Phase 3 — Employee & assignments

1. `POST /api/companies/{companyId}/employees` → `{employeeId}` + user credentials.
2. Login **as that employee**.
3. `POST /api/me/profile/person/positions`  
   Example body (from `person-position-profile.routes.js`):

```json
{
  "positionId": "{positionId}",
  "assignmentType": "PRIMARY",
  "isPrimary": true,
  "startDate": "2024-01-01",
  "workDepartmentId": "{deptId}"
}
```

4. `POST /api/me/profile/person/jobs` with `jobId`, `startDate`, `isPrimary: true`.
5. Optional admin: `PATCH /api/company/position-assignments/{assignmentId}/work-department` with same `workDepartmentId`.

### Phase 4 — Five entity profiles (per level)

Repeat pattern for each scope. Example **COMPANY**:

```http
POST /api/companies/{companyId}/entity-profiles
Content-Type: application/json

{
  "scope": "COMPANY"
}
```

**DEPARTMENT:**

```json
{ "scope": "DEPARTMENT", "departmentId": "{deptId}" }
```

**POSITION / JOB / EMPLOYEE:** same pattern with required owner field.

Record each `{profileId}` and keep profiles in **`DRAFT`** until competency apply.

### Phase 5 — Goals per level (before competency apply)

For each `{profileId}`:

```http
POST /api/companies/{companyId}/entity-profiles/{profileId}/goal-definitions

{
  "title": "هدف نمونه سطح",
  "description": "توضیح",
  "source": "ADMIN"
}
```

```http
POST /api/companies/{companyId}/goal-definitions/{definitionId}/approve
```

**Vertical matrix link (dept → company example):**

```http
POST /api/companies/{companyId}/goal-alignments

{
  "fromDefinitionId": "{deptDefinitionId}",
  "toDefinitionId": "{companyDefinitionId}",
  "alignmentType": "VERTICAL"
}
```

Resolve will pull aligned goals into employee output with `relationshipType` ≠ `DIRECT` when reached via expansion (`expandGoalsWithAlignments`).

Employee level manual:

```json
{ "title": "هدف فردی", "source": "EMPLOYEE_INPUT" }
```

—not `"AI"` until real AI pipeline exists.

### Phase 6 — Competency lines per level

```http
PUT /api/companies/{companyId}/entity-profiles/{profileId}/competency-lines

{
  "competencies": [
    {
      "competencyId": "{competencyId}",
      "requiredLevelId": "{levelId}",
      "importance": "IMPORTANT",
      "weight": 1
    }
  ]
}
```

Use `expectedLevelId` instead of `requiredLevelId` for COMPANY/DEPARTMENT scopes (junction config in `competency-profile.junction.js`).

Workflow per profile:

1. PUT lines (DRAFT, junction `ADMIN`).
2. `POST .../competency-section/submit` → `PENDING_APPROVAL`.
3. `POST .../competency-section/reject` **or** `POST .../apply` → `ACTIVE`.

### Phase 7 — Human employee profile (`/api/me`)

Optional for matrix “human input” column:

- `GET/PATCH /api/me/profile/person/...` performance & competencies (`person-performance.routes.js`, `person-competencies.routes.js`) — **not** the same table as `EmployeeCompetency` or org `personCompetency` junction on entity profile.

### Phase 8 — EmployeeCompetency (assessed, optional)

As HR/admin:

```http
POST /api/companies/{companyId}/employee-competencies/assessments

{
  "employeeId": "{employeeId}",
  "competencyId": "{competencyId}",
  "currentLevelId": "{levelId}",
  "source": "ASSESSMENT"
}
```

```http
POST /api/companies/{companyId}/employee-competencies/{employeeCompetencyId}/approve
```

### Phase 9 — Validate resolution

```http
GET /api/companies/{companyId}/employees/{employeeId}/profile-resolution?asOfDate=2024-06-01
```

Checklist in § Part 5 below.

### Phase 10 — Evaluation

Company admin only for cycle/assignment creation:

```http
POST /api/companies/{companyId}/evaluation-cycles
POST /api/companies/{companyId}/evaluation-cycles/{cycleId}/assignments
POST /api/companies/{companyId}/evaluation-assignments/{assignmentId}/profile-snapshot?asOfDate=2024-06-01&bootstrapGoals=true
```

If `positionJobRequirementStatus` is `INVALID`, snapshot may fail unless `allowNotApplicableSnapshot=true` (see `evaluation.validation.js`).

---

## Part 3 — Goal workflow by level

| Level | Owner on EntityProfile | Write auth (typical) | `source` (manual) | Approve | Alignment | Operational link |
|-------|------------------------|----------------------|-------------------|---------|-----------|-------------------|
| COMPANY | companyId implicit | Admin or `goals.definitions.scope.company` | `ADMIN` | `goals.definitions.approve` or write paths | `VERTICAL`/`HORIZONTAL` | `PATCH performance-goals/:id` |
| DEPARTMENT | departmentId | Admin, dept manager policy, `departments` scope | `ADMIN` | same | Often VERTICAL to company | same |
| POSITION | positionId | Admin, OWN_POSITION/DEPARTMENT/SUBORDINATES scopes | `ADMIN` | same | To dept/company | same |
| JOB | jobId | Admin or `goals.definitions.scope.job` | `ADMIN` | same | HORIZONTAL to position goals | same |
| EMPLOYEE | employeeId | Admin/HR or scoped writers; subject blocked from mutating protected **AI** definitions | **`EMPLOYEE_INPUT` or `ADMIN`** (not `AI` for manual) | Manager/HR approve path | To position/job | same |

**States:** Definition `DRAFT` → approve → `ACTIVE`. Profile for goals must not be `SUPERSEDED`/`ARCHIVED`. Writable profile statuses: `DRAFT`, `PENDING_APPROVAL`.

---

## Part 4 — Competency workflow by level

| Step | API | Profile status | Line status |
|------|-----|----------------|-------------|
| Create draft | POST `/entity-profiles` | `DRAFT` | — |
| Replace lines | PUT `/competency-lines` | `DRAFT` | `DRAFT`, source `ADMIN` |
| Submit | POST `/competency-section/submit` | `PENDING_APPROVAL` | `PENDING_APPROVAL` |
| Reject | POST `/competency-section/reject` | `DRAFT` | `DRAFT` |
| Apply | POST `/apply` (no aiRunId) | `ACTIVE` | `ACTIVE` |

**Resolve reads:** `effectiveCompetencyLineWhere` — `ACTIVE` lines with active profile (or legacy null profileId).  
**EmployeeCompetency** is **not** included in resolve competencies array (expected only).

---

## Part 5 — Profile resolution validation

For sample employee after data load:

| Matrix slice | In resolve? | Mechanism |
|--------------|-------------|-----------|
| Company profile metadata | `entityProfiles[]` + goals/competencies scope COMPANY | Direct owner |
| Work department | `context.workDepartmentId`, DEPARTMENT descriptors | Primary **assignment** `workDepartmentId`, not auto parent dept tree |
| Position | POSITION owner | Primary position assignment |
| Job | JOB owner | Primary job assignment |
| Employee org profile | EMPLOYEE owner | Direct |
| Performance goals | `goals[]` | ACTIVE defs on effective profiles + **alignment expansion** |
| Expected competencies | `competencies[]` | ACTIVE junction lines per owner |
| Human profile | `employeeHumanInput` | `EmployeeProfile` sections tied to assignments |
| PositionJobRequirement | `context.positionJobRequirementStatus`, `valid`, snapshot policy | DB link only |
| Assessed competency | **Not in resolve** | Use `employee-competencies` APIs |
| Cascade dept → all sub-positions competencies | **Not automatic** | Requires explicit POSITION profiles or product inheritance decision |
| Vertical inheritance of goals | **Partial** | Only via **GoalAlignment** edges, not `Department.parentId` |

**Compare human vs org:**

`GET .../profile-org-alignment` — read-only diff; does not mutate.

---

## Part 6 — Evaluation vs resolution

1. Capture snapshot after resolution data is stable for `asOfDate`.
2. Compare `assignment.snapshot.profileResolution` with live `GET profile-resolution` for same date — should match aside from `capturedAt` / metadata.
3. `bootstrapGoals` on snapshot creates `PerformanceGoal` rows from resolved definitions (per Phase 7.1 rules).
4. Competency expectations remain in JSON only (not `EmployeeCompetency`).

---

## Part 7 — Product decisions (do not implement without decision)

| ID | Topic | Current behavior |
|----|--------|------------------|
| PD-INH-1 | Vertical/horizontal **cascade** of goals/competencies to children | No auto-inherit in resolve (§15.5 BUSINESS_RULES); alignments only for goals |
| PD-INH-2 | Dept “assign to sub-posts” | No API to push dept competency to all child positions |
| PD-AUTH-1 | `PositionPermission` in goal auth | Model exists; not used |
| PD-ALIGN-1 | Alignment vs inheritance semantics | Alignments expand goal set in resolve; competencies have no alignment table |
| PD-EMP-AI-1 | Employee goals “by AI” | Schema allows `AI` source; manual playbook uses ADMIN/EMPLOYEE_INPUT |
| PD-SYNC-1 | EmployeeProfile vs EntityProfile EMPLOYEE | Separate stores; compare API only |

---

## Part 8 — Tests to run after scenario

```bash
npx prisma migrate deploy
node --test tests/profile-resolution.test.js
node --test tests/profile-resolution.routes.test.js
node --test tests/goal-definition.authorization.test.js
node --test tests/competency-profile.phase4.test.js
node --test tests/evaluation-profile-snapshot.test.js
node --test tests/evaluation.routes.test.js
node --test tests/evaluation.authorization.test.js
node --test tests/phase-8-3-matrix-e2e.routes.test.js
node --test tests/employee-competency.authorization.test.js
```

With `DATABASE_URL`: evaluation snapshot DB tests; optional alignment cycle DB test (known flaky with seed).

---

## Part 9 — Verdict: can the full five-level scenario run on current APIs?

| Step | Runnable via HTTP? | Blocker / workaround |
|------|-------------------|----------------------|
| Company / dept / position / job / competencies | **Yes** | Legacy `/api/company` needs single-company context |
| PositionJobRequirement | **API (8.1)** | `POST .../position-job-requirements` for `VALID` resolve & snapshot |
| Create employee | **Yes** | `employees.write` |
| Position & job assignment | **Partial** | Employee must call `/api/me/...` (or seed assignments) |
| workDepartment | **Yes** | Me PATCH or admin PATCH work-department |
| EntityProfile × 5 | **Yes** | |
| Goals + approve + alignment | **Yes** | Use `ADMIN` / `EMPLOYEE_INPUT` |
| Competency submit/apply | **Yes** | Manual lines = ADMIN |
| Human person profile | **Yes** | `/api/me` |
| EmployeeCompetency | **Yes** | Use `ASSESSMENT` source |
| profile-resolution | **Yes** | Needs assignments + active profiles/goals |
| profile-org-alignment | **Yes** | |
| Evaluation cycle + snapshot | **Yes** | **Permission-based** cycle/assignment create (8.2.1); P–J must be VALID or allowNotApplicable |
| External AI | **Out of scope** | No HTTP; do not set `source: AI` for manual |

**Conclusion:** The five-level matrix can be **demonstrated end-to-end without AI**, with these **gaps**:

1. ~~**`PositionJobRequirement` HTTP API**~~ — **done (Phase 8.1)**; see `docs/PHASE_8_1_API_GAP_ANALYSIS.md`.  
2. **Admin assignment creation** — playbook requires employee self-service or DB seed for first assignments.  
3. **Product inheritance** — matrix “vertical assign to sub-posts” is **not** fully automatable; use per-level profiles + goal alignments.  
4. ~~**Evaluation admin-only**~~ — **resolved 8.2.1** (`evaluation.cycles.write` / `evaluation.assignments.write`).

No code changes are required for the playbook itself; optional future APIs above would reduce reliance on seed/SQL and employee login for admin-driven demos.

---

## Appendix A — Example request (create goal, from route schema)

```http
POST /api/companies/11111111-1111-4111-8111-111111111111/entity-profiles/{profileId}/goal-definitions
Authorization: Bearer <token>
Content-Type: application/json

{
  "title": "افزایش رضایت مشتری",
  "description": "هدف سطح شرکت",
  "measurementMethod": "NPS",
  "targetValue": "45",
  "unit": "امتیاز",
  "source": "ADMIN"
}
```

**Expected success (shape):**

```json
{
  "success": true,
  "message": "...",
  "data": {
    "id": "<uuid>",
    "status": "DRAFT",
    "source": "ADMIN",
    "title": "افزایش رضایت مشتری"
  }
}
```

## Appendix B — Example competency line PUT (POSITION scope)

```json
{
  "competencies": [
    {
      "competencyId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "requiredLevelId": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      "importance": "CRITICAL",
      "weight": "40"
    }
  ]
}
```

## Appendix C — File references

| Concern | Path |
|---------|------|
| Route registration | `src/app.js` |
| Permissions | `src/modules/rbac/permissions.catalog.js` |
| Tenant gate | `src/middleware/goalDefinitionTenantGate.js` |
| Legacy tenant | `src/middleware/resolveCompanyTenantContext.js` |
| Entity profile | `src/modules/entity-profile/entity-profile.routes.js` |
| Goals | `src/modules/goal-definitions/goal-definition.routes.js` |
| Resolve | `src/modules/profile-resolution/profile-resolution.service.js` |
| Snapshot | `src/modules/evaluations/evaluation-profile-snapshot.service.js` |

---

*End of MATRIX_COMPLETION_PLAYBOOK.md*