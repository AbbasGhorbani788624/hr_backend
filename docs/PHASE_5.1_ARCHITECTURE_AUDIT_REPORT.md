# Phase 5.1 — Architecture Consistency Audit Report

**Date:** 2025-12-03  
**Scope:** Post–Phase 5 department module + RBAC migration; **no** ProfileResolution implementation.

---

## 1. Department API audit

### Implementation map

| Layer | Path |
|-------|------|
| **Routes** | `src/modules/departments/department.routes.js` |
| **Controller** | `src/modules/departments/department.controller.js` |
| **Service** | `src/modules/departments/department.service.js`, `organizational-level.service.js` |
| **Authorization** | `src/modules/departments/department.authorization.js` |
| **Validation / resolver** | `department.validation.js`, `department-manager.resolver.js`, `work-department.js` |
| **Database** | Migration `20261203170000_phase5_department_structure`; triggers in `database_constraints.sql` |
| **Tests** | `tests/departments.phase5.test.js` |
| **App mount** | `src/app.js` → `/api/companies/:companyId` |

### Phase 5 (`text.txt` §323–379) coverage

| Requirement | Status | Notes |
|-------------|--------|--------|
| `DepartmentOrganizationalLevel` CRUD | **Done** | `/department-organizational-levels` |
| `Department.organizationalLevelId` | **Done** | create/patch |
| Manager seat + resolve | **Done** | `PUT/GET .../departments/:id/manager` |
| Department CRUD | **Done** | list/get/create/patch/delete (soft deactivate) |
| `workDepartmentId` on assignment | **Column + helper only** | `work-department.js`; HTTP assignment API not exposed (known Phase 5 follow-up) |
| Admin vs unit manager | **Done** | Permission vs scope in `assertDepartmentActor` |
| Tests tenant / cycle / manager | **Partial** | Unit tests on auth, validation, resolver — not full HTTP integration suite |

### Gaps (no new architecture)

| Gap | Decision |
|-----|----------|
| `workDepartmentId` on position-assignment HTTP | **Closed Phase 5.2** |
| §0.1 Phase 1 doc said “no Department API” | Updated in `BUSINESS_RULES_PHASE1.md` §0.1 + **§15.7 closed** |

---

## 2. Permission assignability

### Current state (after 5.1)

| Item | Implementation |
|------|----------------|
| Catalog | `PERMISSION_CATALOG` with `assignable: true \| false` |
| Assignable set | `ASSIGNABLE_PERMISSION_CODES` |
| Full catalog codes | `CATALOG_PERMISSION_CODES` |
| Custom role grant | `validateCustomRolePermissionCodes` — must be catalog **and** assignable |
| API list for admins | `GET .../permissions` returns **assignable** entries with metadata |
| COMPANY_ADMIN | Implicit all **assignable** in `userHasPermission`; seed syncs assignable to `role_permissions` only |
| System-only example | `rbac.roles.manage` (`assignable: false`) — migration `20261203190000_rbac_catalog_system_permissions` |

### Decisions

| Topic | Decision | Rationale |
|-------|----------|-----------|
| Schema change | **None** | `assignable` lives in code catalog (single source); DB `permissions` table unchanged structurally |
| Escalation | Custom roles cannot receive system-only codes | Prevents HR custom role from self-granting role-administration |
| Tenant isolation | Unchanged — grants via `UserCompanyRole` + `companyId` on custom roles | No cross-tenant role permission rows |

### Tests added

- `validateCustomRolePermissionCodes` rejects `rbac.roles.manage`
- Assignable vs system-only assertion in `tests/rbac.permissions.test.js`

---

## 3. Manager null policy (department goal write)

### Policy (aligned with `BUSINESS_RULES_PHASE1.md` §2.4)

| Scenario | Department-scoped goal **write** |
|----------|----------------------------------|
| `COMPANY_ADMIN` | Allowed |
| User with `goals.definitions.write` and/or scope permissions | Allowed (**fallback** when no manager) |
| Custom permission holder without scope permission | Fallback via `hasScopePermission` only |
| `UserPositionScope` DEPARTMENT only | **Denied** if no `managerPositionId` |
| Seat set, no ACTIVE assignee | **Denied** for scope path |
| Seat + assignee, scope holder ≠ resolved manager | **Denied** |
| Seat + assignee, scope holder = resolved manager employee | **Allowed** |
| Parent manager seat on parent unit | Same resolver; actor must be resolved assignee on `managerPositionId` |

**Read** paths unchanged: department scope still allows read without manager (via `canReadScope`).

### Code change

- `canDepartmentScopedManagerWrite` in `goal-definition.authorization.js`
- Uses `resolveDepartmentManager` + `getActorEmployee` + `hasDepartmentScope`

### Tests added

- Scope-only write denied without manager seat
- Permission write allowed without manager (fallback)
- Existing test updated with manager resolution mocks

### Parent / upper manager

No separate code path: parent-manager pattern is modeled by `managerPositionId` pointing at parent unit’s post; scope on child `departmentId` still requires actor = resolved assignee.

---

## 4. Legacy authorization audit

| Route prefix | Gate | Service check | COMPANY_ADMIN only? | Permission migration? | Scope / notes |
|--------------|------|---------------|----------------------|-------------------------|---------------|
| `/api/companies/:companyId/competencies` | `requireCompanyAdmin` | — | **Yes** | **Yes** (future `competencies.*` catalog) | Tenant via `:companyId` param on middleware context |
| `/api/company/competency-categories` | `resolveCompanyAdminContext` | category service | **Yes** | Yes | Picks single admin company |
| `/api/company` profile | `resolveCompanyAdminContext` | `assertCompanyAdmin` in service | **Yes** | Yes | Company profile text |
| `/api/company/positions` | `resolveCompanyAdminContext` | service-level admin checks on mutations | **Yes** | Yes | Includes competency replace |
| `/api/company/jobs` | `resolveCompanyAdminContext` | same | **Yes** | Yes | |
| `/api/companies/:companyId/employees` | `requireCompanyAdmin` | `assertCompanyAdmin` in service | **Yes** | Yes | Employee admin ops |
| `/api/company/position-assignments` | `resolveCompanyAdminContext` | `assertCompanyAdmin` | **Yes** | Yes | |
| `/api/companies/:companyId` goals | tenant gate | permission auth | **No** | **Done** | |
| `/api/companies/:companyId` departments | tenant gate | permission auth | **No** | **Done** | |
| `/api/companies/:companyId` roles | tenant + `assertCompanyAdmin` | role service | **Yes** (by design) | N/A — `rbac.roles.manage` documents intent | |
| `/api/admin/companies` | super-admin guard | — | **SUPER_ADMIN** | N/A | Platform |
| `/api/me/profile/person` | authenticate | self-service | **No** | N/A | Person/employee input |
| Entity profiles under company | tenant gate | entity-profile auth | Partial | Future | Out of 5.1 scope |

### Gradual migration decision

- **No legacy route changed in 5.1** — avoids removing `COMPANY_ADMIN` checks without substitute permissions.
- Next step: define assignable catalog modules (`competencies.*`, `employees.*`, …) and migrate one module at a time.

---

## 5. Documentation audit

| Document | Action |
|----------|--------|
| `BUSINESS_RULES_PHASE1.md` §15.3, §15.7, §15.9 | Updated to **partially closed** / **closed** with code pointers |
| `BUSINESS_RULES_PHASE1.md` §0.1 | Department API present |
| Phase 3 / 3.1 docs | **Historical banners** added; body preserved |
| `RBAC_ARCHITECTURE.md` | Catalog vs assignable; department manager write |
| `PHASE_5_CHANGE_REPORT.md` | Already permission-based (prior pass) |

---

## 6. Summary table (per topic)

| Topic | Current state | Discrepancy (before 5.1) | Decision | Changes | Tests |
|-------|---------------|---------------------------|----------|---------|-------|
| Department API | Complete for Phase 5 text | §15.7 stale | Close 15.7 | Docs only | Existing phase5 tests |
| Permission assignability | `assignable` flag + `rbac.roles.manage` | All catalog assignable | System-only row | catalog, seed skip, migration | rbac.permissions tests |
| Manager null | Explicit `canDepartmentScopedManagerWrite` | Scope wrote without manager | Match §2.4 | goal-definition.authorization | 2 new goal auth tests |
| Legacy auth | Audited | — | Defer code migration | Report §4 | — |
| Docs Phase 3 | Banners | HR_MANAGER narrative | Mark superseded | 5 doc headers | — |

### Unresolved (intentional)

- ProfileResolution — **not started** (per user constraint)
- Legacy `companyAdmin` routes — catalog permissions not defined
- `PositionPermission` in goal writes — **15.3** partially open
- `workDepartmentId` HTTP exposure
- Employee competency approval actors — **15.9** partially open
- SUBORDINATES scope in goals

### Test run

```bash
npx prisma migrate deploy
node --test tests/*.test.js test/*.test.js
# tests 157 | pass 153 | fail 0 | skipped 4
```