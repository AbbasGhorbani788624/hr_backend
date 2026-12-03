# Post Phase 7.1 — Architecture Backlog Audit

**Scope:** Five items from `text.txt` L618–634.  
**Method:** Code, Prisma, migrations, routes, tests (not stale docs alone).  
**This document is audit-only — no code or DB changes.**

---

## Executive summary

| # | Topic | Status | Suggested phase |
|---|--------|--------|-----------------|
| 1 | Legacy permission migration | **Partial** | Phase 7.2 (RBAC rollout) |
| 2 | Admin `workDepartmentId` | **Partial** (DB + `/me` only) | Phase 5.3 |
| 3 | SUBORDINATES authorization | **Not implemented** in `src/` | Close §15.3 |
| 4 | EmployeeCompetency approval | **Schema/DB only** | Phase 4.x / HR workflow |
| 5 | EmployeeProfile ↔ AI sync | **Separated by design**; no sync API | Phase 6.x / UX |

Phase 8 evaluation is **not blocked** by 2–5; item 1 limits custom HR on legacy `/api/company/*` until migrated.

---

## 1. Legacy Permission Migration

### Implementation status: **Partial**

**Done (verified):**

- Catalog: `src/modules/rbac/permissions.catalog.js` — `departments.*`, `goals.definitions.*`, `evaluation.*`, `rbac.roles.manage` (system-only).
- Migrations: `20261203180000_rbac_permissions_hr_manager`, `20261203200000_phase71_evaluation_hardening`.
- `userHasPermission` / tenant gate: `rbac.service.js`, `goalDefinitionTenantGate.js`.
- Permission-based: departments (`department.authorization.js`), goals (`goal-definition.authorization.js`), entity-profile (via `assertGoalDefinitionActor`), evaluations (`evaluation.authorization.js`), profile-resolution.

**Legacy (verified):**

| Routes | Gate | Files |
|--------|------|-------|
| `/api/company/competencies` | `requireCompanyAdmin` | `competencies/competency.routes.js` |
| `/api/company/competency-categories`, positions, jobs, company-profile | `resolveCompanyAdminContext` | `competency-categories/companyContext.js`, `*_routes.js` |
| `/api/company/position-assignments` | context + `assertCompanyAdmin` in service | `position-assignment.*` |
| `/api/companies/:companyId/employees` | `requireCompanyAdmin` | `employee.route.js`, `employee.service.js` |

`resolveCompanyAdminContext` only accepts global `COMPANY_ADMIN`; custom roles with permissions cannot use these APIs.

### Dependencies

- **Technical:** New catalog codes + migration; per-module `assert*Actor`; tenant gate on `:companyId` routes.
- **Business:** BUSINESS_RULES §15.1; `docs/RBAC_ARCHITECTURE.md` §9.

### Security

- Legacy = admin-only (may be intended).
- After migration: require permission + tenant gate to avoid cross-company regressions.
- Duplicate `assertCompanyAdmin` in middleware vs `rbac.service.js` (drift risk).

### Schema / API changes needed

- Schema: none for RBAC core.
- API: replace legacy preHandlers module-by-module; **PRODUCT:** permission module names.

### Tests

- **Exist:** `rbac.permissions.test.js`, `goal-definition.authorization.test.js`, `departments.phase5.test.js`.
- **Need:** HR user with permission but not `COMPANY_ADMIN` on each legacy route family.

### Migration risk

- Module-by-module; `COMPANY_ADMIN` keeps implicit grants via `userHasPermission`.

---

## 2. Admin workDepartmentId

### Implementation status: **Partial**

**Done:**

- Column + FK: `EmployeePositionAssignment.workDepartmentId` — migration `20261203170000_phase5_department_structure`.
- Validation: `department.validation.js`, `person-position-profile.service.js` (`assertWorkDepartmentForCompany`).
- Resolution: `departments/work-department.js`; used in `profile-resolution.service.js`.
- HTTP: `POST/PATCH` `/api/me/profile/person/positions` — `docs/PHASE_5.2_WORK_DEPARTMENT_API_REPORT.md`.

**Not done:**

- `/api/company/position-assignments` — only correct/cancel/delete; no `workDepartmentId` in schemas (`position-assignment.routes.js`).

### Dependencies

- Reuse validation helpers; audit pattern in `position-assignment.service.js`.

### Security

- Low if same admin/permission checks + `companyId` on department.

### Schema / API

- Schema: none.
- API: admin `PATCH` or extend correct body with `workDepartmentId` + `effectiveWorkDepartmentId` in response.

### Tests

- **Exist:** `position-assignment-work-department.test.js` (person API).
- **Need:** admin route tests.

### Risk: **Low** (additive).

---

## 3. SUBORDINATES Authorization

### Implementation status: **Not implemented** (application)

**Schema only:**

- `PositionScopeType.SUBORDINATES`, `UserPositionScope`, `PositionRelation`, `PositionPermission` in `prisma/schema.prisma`.
- **Zero** `SUBORDINATES` references under `src/`.
- **Zero** `PositionRelation` usage under `src/`.

**Partial §15.3:**

- `goal-definition.authorization.js`: `OWN_POSITION`, `DEPARTMENT`, `hasDepartmentScopeForPosition` — no `hasSubordinatesScope`.
- `PositionPermission` included in `position.service.js` reads only — not in auth.

### Dependencies

- **Technical:** Subordinate position resolver from `PositionRelation`; extend `canWriteScope` / `canReadScope`.
- **Business:** BUSINESS_RULES §15.3 open matrix.

### Security

- Today: SUBORDINATES scope in DB has no effect in app (deny-by-omission).
- Future: wrong subtree expansion = cross-branch writes.

### Schema / API

- Schema: likely none.
- API: scope assignment surface (if missing); auth helper only unless admin UI added.

### Tests

- **Need:** full SUBORDINATES matrix tests (none today).

### Risk: **Medium** — requires **PD-3** product definition.

---

## 4. EmployeeCompetency Approval Workflow

### Implementation status: **Not implemented** (HTTP/service)

**Done:**

- Models: `EmployeeCompetency`, `EmployeeCompetencyHistory`, `ApprovalStatus` default `PENDING`.
- DB triggers: `database_constraints.sql` (history immutability).

**Not done:**

- No routes/services for `employeeCompetency` in `src/`.
- `person-competencies.service.js` → `ProfileCompetencyEntry` / `EmployeeProfile`, not `EmployeeCompetency`.
- No tests grep-hit for `EmployeeCompetency`.

Phase 7 stores competency **expectations** in assignment snapshot JSON only.

### Dependencies

- Permissions (item 1); optional manager scope (item 3).
- BUSINESS_RULES: junction = expected; `EmployeeCompetency` = assessed state.

### Security

- Future approve API must enforce tenant + scope on target employee.

### Schema / API

- Schema: likely sufficient.
- API: list pending, approve/reject, history read.

### Tests

- **Need:** workflow + DB trigger integration.

### Risk: **Medium** when syncing person entries → `EmployeeCompetency`.

---

## 5. EmployeeProfile and AI Synchronization

### Implementation status: **By design separate; sync not built**

- Org: `EntityProfile`, `AiRun`, junction `*Competency`, apply workflow (`entity-profile/`).
- Human: `EmployeeProfile`, `ProfileSection`, `ProfileCompetencyEntry`; `aiAnalysis` on schema — minimal runtime (`position-assignment.service.js` `aiStatus` check only).
- `resolveEmployeeProfile` returns `employeeHumanInput` separately from org goals/competencies.

No API merges AI output into human profile or copies org ACTIVE lines into person entries.

### Dependencies

- Read-only compare from resolve vs person profile.
- PRODUCT: diff vs accept-to-draft.

### Security

- Merging layers could let users edit org truth — must avoid.

### Schema / API

- Optional link fields on person entries (PRODUCT); else read-only APIs only.

### Tests

- Org: `competency-profile.phase4.test.js`; human: `person-profile.test.js`; resolve: `profile-resolution.test.js`.
- **Need:** sync must not mutate ACTIVE org without Apply.

### Risk: **Product/design** if scope creeps.

---

## Execution order (recommended)

1. Admin `workDepartmentId` (5.3) — independent, small.  
2. Legacy permissions (7.2) — one module at a time.  
3. SUBORDINATES — after PD-3.  
4. EmployeeCompetency approval — after permissions.  
5. EmployeeProfile ↔ AI — after UX decision.

## Independence

| Item | Standalone? |
|------|-----------|
| Admin work dept | Yes |
| Legacy permissions (per module) | Yes |
| SUBORDINATES | No — product + relations + auth |
| EmployeeCompetency | Mostly — needs permissions |
| AI sync | Mostly — needs product spec |

## Product decisions required

- **PD-1:** Permission catalog for legacy modules.  
- **PD-2:** Unify `/api/company` vs `/api/companies/:companyId`.  
- **PD-3:** SUBORDINATES subtree definition; **PD-3b:** `PositionPermission` role.  
- **PD-4:** Who approves `EmployeeCompetency`.  
- **PD-5:** AI sync = diff only vs copy-to-human-draft.

## Phase mapping

| Backlog | Phase label |
|---------|-------------|
| Legacy permissions | **7.2** |
| Admin work dept | **5.3** |
| SUBORDINATES | **3.x / 5.x (§15.3)** |
| EmployeeCompetency | **4.x / assessment ops** |
| AI sync | **6.x experience** |

## Code references

- Permissions: `src/modules/rbac/permissions.catalog.js`
- Goal scopes: `src/modules/goal-definitions/goal-definition.authorization.js` L84–271
- Legacy admin: `src/middleware/companyAdmin.js`, `src/modules/competency-categories/companyContext.js`
- Work dept person: `src/modules/person-profile/person-position-profile.*`
- Admin assignments: `src/modules/position-assignments/position-assignment.routes.js`
- Audit table (2025 doc still directionally valid): `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md` §4

---

*End of audit.*