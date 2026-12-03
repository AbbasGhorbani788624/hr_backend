# BUSINESS RULES — PHASE 1

| Field | Value |
|-------|--------|
| **Version** | 1.0 |
| **Status** | Baseline aligned with repository audit (see §15 Open Issues for Phase 2 gate) |
| **Project** | HR SaaS |
| **Scope** | Business rules and architecture decisions only — **no** schema, migration, or API implementation in Phase 1 |
| **Sources** | `text.txt` (Phase 1), `prisma/schema.prisma`, `database_constraints.sql`, `src/app.js` and modules under `src/modules/` |

---

## 0. Phase 1 boundary

**Deliverable:** documented decisions, rejected options, rationale, impact on future models/APIs, and explicit open issues.

**Out of scope in Phase 1:** Prisma changes, migrations, new routes/services, `EntityProfile`, `AiRun`, `EmployeeAssignmentContext`, `workDepartmentId` column, `DepartmentOrganizationalLevel` table.

**Downstream:** Phase 2 (`text.txt`) implements `EntityProfile`, `EntityProfileSection`, and `AiRun` per these rules.

---

## 0.1. Implementation baseline (as-is in repository)

Facts below are **current state**, not future targets.

### Schema (`prisma/schema.prisma`)

| Area | Current state |
|------|----------------|
| Five levels | `Company`, `Department`, `Position`, `Job`, `Employee` exist; Job and Position assignments are **independent** (comments ~683–711). |
| Department | `managerPositionId`; **no** `managerEmployeeId`; **no** `organizationalLevelId`; `@@unique([companyId, code])`. |
| Assignments | `EmployeePositionAssignment` (`assignmentType`, `isPrimary`, `status`, `deletedAt`); `EmployeeJobAssignment` (`isPrimary`, `status` = `ActiveStatus`). **No** `workDepartmentId`. |
| Org profiles / AI | **No** `EntityProfile`, `EntityProfileSection`, `AiRun`, `PerformanceGoalDefinition`, `GoalAlignment`. |
| Employee input profile | `EmployeeProfile`, `ProfileSection`, `ProfilePerformanceEntry`, `ProfileCompetencyEntry`; per-section `aiAnalysis` / `aiStatus`. |
| Expected competency junctions | `CompanyCompetency`, `DepartmentCompetency`, `JobCompetency`, `PositionCompetency`, `PersonCompetency` — each `@@unique` on owner + `competencyId` (e.g. `DepartmentCompetency` ~978). |
| Actual competency | `EmployeeCompetency` + `EmployeeCompetencyHistory`. |
| Cycle goals | `PerformanceGoal` requires `employeeId`, `cycleId`, `createdById` — operational cycle goals, not org-level definitions. |
| Company strategy text | `Company.strategicGoals`, `vision`, `kpi`, etc. — not structured org goals. |

### SQL (`database_constraints.sql`)

- Department hierarchy: cycle prevention on `departments.parent_id`.
- Position primary managerial relations: exclusion on overlapping primary manager edges.
- **At most one** overlapping `is_primary` **position** stint per employee (`ACTIVE` or `ENDED`, `deleted_at` null).
- **At most one** overlapping `is_primary` **ACTIVE** job stint per employee.
- No overlapping active/ended duplicate on same `(employee, position)` or `(employee, job)`.
- `UserPositionScope`: if `department_id` set, position must be that department’s `department_id` **or** a department whose `manager_position_id` equals that `position_id`.
- **No** CHECK/trigger validating `Department.managerPositionId` on department INSERT/UPDATE (only scope logic references it).

### APIs (`src/app.js`)

| Prefix | Module | Relevance |
|--------|--------|-----------|
| `/api/company` | `company-profile` | Company text profile (`GET`/`PATCH`) |
| `/api/company/positions` | `positions` | Positions CRUD; `PUT` `/:id/competencies` → `replacePositionCompetencies` |
| `/api/company/jobs` | `jobs` | Jobs CRUD; `PUT` `/:jobId/competencies` → `replaceJobCompetencies` |
| `/api/company/position-assignments` | `position-assignments` | Employee position stints |
| `/api/me/profile/person` | `person-profile` | Human input + job/position assignment profiles |
| `/api/companies/:companyId/competencies` | `competencies` | Competency catalog |

**Department API (Phase 5):** `src/modules/departments` under `/api/companies/:companyId` — CRUD departments, organizational levels, manager seat + resolved manager (`docs/PHASE_5_CHANGE_REPORT.md`).

**Still not present (other):** org-level performance goal **listing** as separate product surface; evaluation cycle APIs; AI run APIs (entity-profile exists per later phases).

### Authorization (today)

- **System roles (global, `company_id` null):** `SUPER_ADMIN`, `COMPANY_ADMIN`, `EMPLOYEE` — seeded in `seed.js`; enforced in `database_constraints.sql` (global `HR_MANAGER` is **not** a system role).
- **Permission-based modules:** `src/modules/goal-definitions/goal-definition.authorization.js` and `src/modules/departments/department.authorization.js` use `userHasPermission` / `isCompanyAdmin` from `src/modules/rbac/rbac.service.js` (see `docs/RBAC_ARCHITECTURE.md`).
- **Legacy middleware:** `src/middleware/companyAdmin.js` still enforces **`COMPANY_ADMIN` only** on routes that mount it (e.g. job/position competency replace, company profile, employees, competency catalog).

---

## 1. Organizational architecture

### 1.1 Organizational levels

1. Company  
2. Department  
3. Position  
4. Job  
5. Employee  

### 1.2 Performance goal ownership (who defines expectations)

Per `text.txt` Phase 1 — **authorization** (enforcement in Phase 3+):

| Level | Who defines performance expectations |
|-------|--------------------------------------|
| **Company** | `COMPANY_ADMIN` (`UserCompanyRole` for that company) |
| **Department** | Resolved department **manager** (§2) with valid `UserPositionScope` (`DEPARTMENT` + matching `departmentId`); fallback §2.2 |
| **Position** | User with organizational access per product RBAC (`UserPositionScope`: `OWN_POSITION` / `SUBORDINATES` / `DEPARTMENT` — exact matrix **Open Issue** §15.3) |
| **Job** | `COMPANY_ADMIN` or user with `goals.definitions.scope.job` (often via a **custom** company role such as HR — not a fixed system role code) |
| **Employee** | AI produces draft; approved by authorized actor (manager/HR per scope) — employee must not directly edit approved AI output |

**Content ownership (what entity owns the definition record):** Company, Department, Position, Job, Employee each own their definitions via future `EntityProfile` + `PerformanceGoalDefinition` (Phase 3).

### 1.3 Competency profile ownership

Per `text.txt` and product matrix (documented in Phase 0 / architecture review):

| Level | Performance (definitions) | Competency profile |
|-------|---------------------------|-------------------|
| Company | Admin | AI + approval |
| Department | Manager (authorized) | AI + approval |
| Position | Admin / authorized manager | AI + approval |
| Job | Admin / HR | AI + approval |
| Employee | AI + approval | AI + approval |

Human **input** for employees remains `EmployeeProfile` / `ProfileSection` (§6.2).

### 1.4 Separation of concerns (non-negotiable for later phases)

- `PositionResponsibility` (duties) **≠** `PerformanceGoalDefinition` (measurable outcomes) — do not merge models (`text.txt` Phase 3+ / architecture review).
- `GoalAlignment` models explicit links only — **not** a substitute for `Department.parentId`, `PositionRelation`, or `PositionJobRequirement`.

---

## 2. Department manager resolution

### 2.1 Manager reference

- `Department.managerPositionId` identifies the **managerial seat** (Position).
- **`managerEmployeeId` on Department is forbidden** (denormalization / drift).

### 2.2 Resolving the person

At `asOfDate`, manager employee = holder of an **`EmployeePositionAssignment`** for `managerPositionId` where:

- `status = ACTIVE`
- `deletedAt` is null
- `asOfDate` ∈ `[startDate, endDate]` (null `endDate` = open-ended)

Tie-breaking when multiple rows match: see §3.1 (same algorithm).

### 2.3 Manager position placement (V1)

Aligned with existing `UserPositionScope` validation in `database_constraints.sql`:

`managerPositionId` may reference a Position that either:

1. has `department_id` = this department, **or**
2. is listed as `manager_position_id` on **this** department (typical: parent unit’s manager post managing child unit).

Cross-company positions are invalid (composite FKs enforce same `companyId`).

**Database:** no dedicated validation on `departments.manager_position_id` at write time today — Phase 5 may add CHECK/trigger (§9).

### 2.4 Empty / missing manager — write policy for department goals

| Condition | Department-level performance definition write |
|-----------|-----------------------------------------------|
| `managerPositionId` is null | No resolved manager seat; **fallback write** = `COMPANY_ADMIN` or user with goal-definition permissions (`goals.definitions.write` / scope) via a company role — not a built-in `HR_MANAGER` system role. No automatic write for arbitrary employees. |
| Seat set, no ACTIVE assignee on `asOfDate` | `managerEmployee` = null; same fallback as above. |
| Assignee exists, no `UserPositionScope` for that `departmentId` | **Read** allowed; **write** denied until scope granted (or company admin / permission holder per implementation). |

**Rejected:** granting write to whoever sits on the manager post without `UserPositionScope`.

---

## 3. Employee assignment resolution

### 3.0 Concurrent assignments (aligned with DB)

| Rule | Enforced today |
|------|----------------|
| Multiple **ACTIVE** position stints on **different** positions | Allowed (e.g. `TEMPORARY` / `PROJECT`, or `PRIMARY` type with `isPrimary = false`). |
| Same employee, same position, overlapping ACTIVE/ENDED | **Not allowed**. |
| Overlapping `isPrimary = true` position stints | **At most one** per employee (window includes `ACTIVE` and `ENDED`). |
| Overlapping `isPrimary = true` **ACTIVE** job stints | **At most one** per employee. |
| Multiple non-primary job stints | Allowed per rules above. |

`assignmentType` and `isPrimary` are **independent** fields (`schema.prisma` ~711–712).

### 3.1 Primary position selection (Resolution V1)

Among rows passing §3.2 filters, candidates must have `isPrimary = true`.

If more than one candidate remains, break ties **in order**:

1. `assignmentType = PRIMARY`
2. smallest `startDate`
3. smallest `id`

If ambiguity remains → **HTTP 409**; silent or random choice is forbidden.

### 3.2 Active assignment policy (Resolution V1)

Valid for resolution:

- `status = ACTIVE`
- date range contains `asOfDate`
- `deletedAt` null (position assignments)

**Not used in V1 resolution:** `ENDED`, `SUSPENDED`, `CANCELLED`.

*Note:* DB overlap rules for `isPrimary` position still consider `ENDED` stints for **constraint** purposes; resolution intentionally uses only `ACTIVE` (§15.2).

### 3.3 Primary job (Resolution V1)

Among `EmployeeJobAssignment` rows passing §3.2 (`status = ACTIVE`, date range, `isPrimary = true`), apply the same tie-break as §3.1 (without `assignmentType` — jobs have no `assignmentType`).

DB already prevents more than one overlapping primary ACTIVE job per employee.

### 3.4 ProfileResolution V1 inputs

Single context:

- One primary position stint (§3.1–3.2)
- One primary job stint (§3.3)
- Work department (§4)

**Rejected for V1:** `EmployeeAssignmentContext` table; user-selected multi-context; merging multiple actives into one synthetic context.

Deferred: **Phase 8** (`text.txt`) for `EmployeeAssignmentContext` if product rules require multiple job↔position pairings.

---

## 4. Work department resolution

**Field `workDepartmentId`:** not in schema today — planned **Phase 5** on `EmployeePositionAssignment`.

| `workDepartmentId` | Department-level expectations in resolve |
|--------------------|------------------------------------------|
| Set | Use that `Department` (same `companyId`) |
| null | Use `Position.departmentId` of the resolved primary position stint |

Position-level profile always keyed by **`positionId`** of the assignment, not work department.

**Example:** position’s `departmentId` = A; `workDepartmentId` = B → Position expectations from position P; department expectations from unit B.

**When they differ (product):** secondment, matrix organization, working in unit B while seat is in A (`text.txt` Phase 1 question).

---

## 5. Goal and competency resolution V1

### 5.1 No automatic ancestor inheritance

V1 does **not** auto-merge goals/competencies from all ancestor departments or positions.

### 5.2 Resolution sources

1. **Direct owner** — ACTIVE org profile for that owner (future `EntityProfile`)  
2. **Explicit `GoalAlignment`** (Phase 3+)  
3. **Employee resolve** — primary position + primary job + work department (§3.4)

Only **ACTIVE** approved profile versions participate (future states: §6).

### 5.3 Future inheritance

Automatic top-down inheritance: **V2**, if product requires (`text.txt` / §15.5).

---

## 6. Profile and AI architecture (rules for Phase 2+)

### 6.1 Three independent state machines

| Component | Responsibility |
|-----------|----------------|
| **AiRun** | Model execution lifecycle (pending, processing, success/failure, approval, applied) |
| **EntityProfile** | Version lifecycle of org profile (`DRAFT` → … → `ACTIVE` → `SUPERSEDED` / `ARCHIVED`) |
| **EntityProfileSection** | Per-section status (`PERFORMANCE` / `COMPETENCY`) |

**Rule:** successful AI completion **≠** `EntityProfile.ACTIVE`.

Enums for Phase 2: see `text.txt` Phase 2 (AiRun, EntityProfile statuses).

### 6.2 Two layers coexist

| Layer | Role in V1 rules |
|-------|------------------|
| `EmployeeProfile` / `ProfileSection` | Human input and self-declaration; optional per-section `aiAnalysis` — **not** superseded by `EntityProfile` |
| `EntityProfile` + sections + `AiRun` | Versioned organizational truth per owner |

### 6.3 Versioning and apply

Per `text.txt` Phase 1:

- Regenerate AI → **new** `EntityProfile` version; prior content not deleted; prior ACTIVE → `SUPERSEDED`.
- **Apply** is one transaction: approvals, profile status, section status, junction lines, `AiRun` → applied.
- AI draft must not `UPDATE` rows representing an approved ACTIVE profile; only Apply path.

**Rejected:** polymorphic `ownerId` without composite FKs (`text.txt` Phase 2).

---

## 7. Competency junction architecture

### 7.1 Tables preserved

**Expected (org) competency lines** — keep and extend in Phase 4:

- `CompanyCompetency`
- `DepartmentCompetency`
- `JobCompetency`
- `PositionCompetency`
- `PersonCompetency` (per-employee **expected** override)

**Actual / assessed:** `EmployeeCompetency` (+ history) — **not** the AI expected profile store.

Junction tables are the **queryable source of truth** for approved competency lines; `EntityProfileSection` holds summary/metadata only — not duplicate line storage (`text.txt` Phase 2).

### 7.2 Versioning (Phase 4 target)

- New approved version → new junction rows linked to `profileId` / version; prior APPROVED → `SUPERSEDED`.
- **Today:** `@@unique([departmentId, competencyId])` (and analogous uniques) **conflicts** with keeping multiple historical versions per competency — migration must change uniques (partial unique on ACTIVE/APPROVED). See §15.4.

### 7.3 Legacy API policy

Current replace semantics (full delete + recreate in transaction):

| Service function | Route (approx.) |
|----------------|-----------------|
| `replaceJobCompetencies` | `PUT /api/company/jobs/:jobId/competencies` |
| `replacePositionCompetencies` | `PUT /api/company/positions/:id/competencies` |

These are **incompatible** with history-preserving versioning until Phase 4 Apply path exists.

**Phase 1 rule:** APIs unchanged; Phase 4 introduces Apply and deprecates replace behavior per migration plan.

---

## 8. Department organizational level (Phase 5 design target)

Per `text.txt` Phase 5 — table `DepartmentOrganizationalLevel` **not in schema yet**.

Planned uniqueness (when implemented):

- `UNIQUE(companyId, rank)`
- `UNIQUE(companyId, code)`

Rank is **independent** of department tree depth (`text.txt` Phase 1).

---

## 9. Manager position validation (phased)

| Phase | Enforcement |
|-------|-------------|
| 1–4 | Application/service on Department create/update (when Department API exists) |
| 5 | Database CHECK/trigger where possible |

Conditions (same as §2.3):

- Position same `companyId` as department.
- Position in department **or** referenced as `manager_position_id` for this department.

---

## 10. EmployeeAssignmentContext

**Not in V1.** Resolution uses one primary position, one primary job, one work department (§3.4).

Implementation deferred to **Phase 8** per `text.txt`, after assignment product rules are fixed.

---

## 11. Rejected architectural decisions (V1)

| Decision | Rationale |
|----------|-----------|
| `managerEmployeeId` on Department | Drift from assignments; history lost |
| Polymorphic owner without FK | Weak tenant integrity |
| Automatic ancestor inheritance in V1 | Unbounded merge; unclear ownership |
| `EmployeeAssignmentContext` in V1 | Product cardinality not locked |
| JSON blob instead of junction lines | Not queryable; breaks competency catalog model |
| Auto write for manager without scope | Bypasses RBAC |
| Merging `PositionResponsibility` into goals | Different business meaning |
| Using `GoalAlignment` as org hierarchy | Conflicts with `parentId` / `PositionRelation` |
| Storing org performance goals only in `Company.strategicGoals` text | No structure, versioning, or evaluation link |

---

## 12. Impact on future models and APIs (by phase)

| Phase (`text.txt`) | Models / APIs affected (planned) |
|--------------------|-----------------------------------|
| **2** | Add `EntityProfile`, `EntityProfileSection`, `AiRun`; no break to `EmployeeProfile` |
| **3** | `PerformanceGoalDefinition`, permissions from §1.2; link to `EntityProfile` |
| **3** | `GoalAlignment` |
| **4** | Junction metadata + uniques; Apply service; replace competencies migration |
| **5** | `DepartmentOrganizationalLevel`, `workDepartmentId`, department API, manager DB checks |
| **6** | `ProfileResolutionService` (read-only compose) |
| **7** | Evaluation bootstrap + snapshots |
| **8** | `EmployeeAssignmentContext` (if approved) |

**Phase 1:** no migration or API change solely because this document exists (§0).

---

## 13. Tests and constraints dependency

When implementing later phases, preserve:

- `database_constraints.sql` assignment overlap and scope rules
- Existing tests under `tests/` (person-profile, position-assignment, company-profile, catalog-management, competencies, jobs/positions competencies)

---

## 14. Implementation scope reminder

This document defines **what** to build in Phases 2–8. Phase 1 **does not** implement code.

---

## 15. Open issues (unresolved — no fabricated decisions)

Issues below **block a “fully closed” Phase 1 sign-off** but **do not** block starting Phase 2 **schema design** for `EntityProfile` / `AiRun`, provided Phase 3+ permission details can wait.

| ID | Topic | Why open |
|----|--------|----------|
| **15.1** | **RBAC: system roles vs permissions vs legacy middleware** | **Partially closed** (see `docs/RBAC_ARCHITECTURE.md`, `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md` §4). Catalog split: **assignable** vs **system-only** (`rbac.roles.manage`, assignable `false`). Goals/departments permission-based. **Still open:** legacy `companyAdmin.js` / `resolveCompanyAdminContext` routes (see audit §4). |
| **15.2** | **`isPrimary` vs `assignmentType` tie-break** | Schema states flags are independent; §3.1 requires `isPrimary = true` then prefers `assignmentType = PRIMARY`. Confirm product never relies on `assignmentType = PRIMARY` with `isPrimary = false` as “main” stint. |
| **15.3** | **Position-level goal write matrix** | **Partially closed in code** (`goal-definition.authorization.js`): write allows `COMPANY_ADMIN`, goal permissions + `goals.definitions.scope.*`, then `OWN_POSITION` on `profile.positionId` or `DEPARTMENT` scope on position’s department (`hasDepartmentScopeForPosition`). **`PositionPermission`** model exists but is **not** consulted in goal-definition authorization yet. SUBORDINATES scope type not wired. See `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md` §3. |
| **15.4** | **Junction unique constraints vs versioning** | Current Prisma uniques (e.g. `DepartmentCompetency` `departmentId + competencyId`) prevent multiple version rows; Phase 4 migration design must be agreed before data migration. |
| **15.5** | **Ancestor inclusion policy for AI inputs vs resolve** | V1 resolve excludes auto-inheritance; whether AI **input snapshots** include parent department text/profiles is not specified. |
| **15.6** | **Multiple assignees on one manager position (`capacity` > 1)** | Tie-break §3.1 defined; HR policy when two PRIMARY holders valid on same date is untested in codebase. |
| **15.7** | **Department API surface** | **Closed (Phase 5).** Module `src/modules/departments` (`department.routes.js`, service, authorization, resolver, levels). Registered in `src/app.js` at `/api/companies/:companyId`. Auth: `departments.*` permissions + tenant gate + department scope on read-by-id. List requires `departments.read` or admin (not department scope alone). |
| **15.8** | **Employee performance source matrix vs today** | Rules say employee performance definitions from AI; current `ProfilePerformanceEntry` is employee-filled. Coexistence path (input vs approved AI definition) detailed in Phase 3 doc only. |
| **15.9** | **Approval actor for employee AI goals/competency** | **Partially closed for goal definitions:** `APPROVE` allows `COMPANY_ADMIN`, `goals.definitions.approve`, or same paths as `canWriteScope` (including department manager policy §2.4 via `canDepartmentScopedManagerWrite`). `assertEmployeeAiDefinitionGuard` blocks the subject employee from mutating protected AI definitions. **Open:** employee **competency** approval actors; explicit mapping for “manager/HR” product labels beyond permission codes. |

---

## 16. Phase 2 readiness checklist

| Criterion | Status |
|-----------|--------|
| Five levels and Job/Position independence documented | Yes |
| Manager resolution and empty-manager fallback documented | Yes |
| Resolution V1 (primary + work dept rules) documented | Yes (column Phase 5) |
| AI three state machines + versioning rules documented | Yes |
| Junction preservation + legacy replace noted | Yes |
| Rejected options listed | Yes |
| Open issues explicit | Yes |
| All open issues closed | **No** (§15) |

**Recommendation:** Phase 2 (**design** `EntityProfile` / `AiRun` per `text.txt`) may start. Phase 3+ should finish **15.1** legacy-route migration and close **15.3** and **15.9**; Phase 4 must close **15.4** before production Apply.

---

*End of BUSINESS_RULES_PHASE1.md*