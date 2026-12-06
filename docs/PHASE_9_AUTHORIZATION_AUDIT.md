# Phase 9 — Unified Authorization Architecture

**Status:** Implemented (Phase 9)  
**Scope:** Permission-based authorization for the five-level HR matrix APIs; no new hardcoded roles; no RBAC redesign.

---

## Executive summary

Phase 9 closes the highest-priority authorization gaps identified in `docs/PHASE_9_BACKEND_AUDIT_REPORT.md` (AUTH-01, AUTH-02, AUTH-03, AUTH-04) without weakening tenant isolation or introducing `HR_MANAGER` as a system role.

| Item | Before | After |
|------|--------|--------|
| Entity profile `POST` | Tenant gate only | `assertEntityProfileCreateActor` (same rules as profile write) |
| Competency levels (`/api/company/competencies/:id/levels`) | Implicit `COMPANY_ADMIN` via query | `competencies.read` / `competencies.write` |
| `PositionPermission` | Schema only | Wired into goal/entity profile authorization for DEPARTMENT/POSITION scopes |
| `assertTenantCompanyGate` scope branch | No `isActive` on company | Aligns with role branch |
| Legacy `/api/company/*` tenant | Misnamed `resolveCompanyAdminContext` | Still resolves tenant (not admin-only); permission on each route |

`COMPANY_ADMIN` and `SUPER_ADMIN` behavior is unchanged: implicit full assignable permissions via `userHasPermission`. Custom roles with explicit grants can run matrix workflows without `COMPANY_ADMIN` when granted the relevant codes.

---

## Previous architecture (brief)

1. **Catalog:** `permissions.catalog.js` — assignable permissions + system-only `rbac.roles.manage`.
2. **Evaluation:** `userHasPermission` → `COMPANY_ADMIN` / `SUPER_ADMIN` shortcut, else `RolePermission` on company role assignments.
3. **Domains:** `goal-definition.authorization.js`, `department.authorization.js`, `evaluation.authorization.js`, `organization.authorization.js` (legacy org routes).
4. **Tenant:** `requireGoalDefinitionTenantGate` / `assertTenantCompanyGate` on `:companyId` routes; `resolveCompanyTenantContext` on legacy `/api/company/*`.
5. **Gaps:** Entity create without write check; competency levels admin-only; `PositionPermission` unused; scope gate ignored inactive company.

---

## Changes implemented

### 1. `PositionPermission` (§15.3)

**Module:** `src/modules/rbac/position-permission.authorization.js`

- Resolves **active** position seats held by the actor (`EmployeePositionAssignment`).
- Reads `position_permissions` for the requested permission code.
- **POSITION** profiles: target `positionId` must match grant seat (OWN), same department (DEPARTMENT scope), or subordinate via `PositionRelation` (COMPANY/GLOBAL/managerial tree).
- **DEPARTMENT** profiles: grant seat’s department matches profile `departmentId`, or manager seat for unit.

Integrated in `canWriteScope` and `canReadScope` in `goal-definition.authorization.js` (affects goals, entity profiles, competency workflow using `assertGoalDefinitionActor`).

**Note:** No HTTP CRUD for `PositionPermission` in this phase; rows are expected from seed/admin tooling or future API.

### 2. Entity profile creation (AUTH-01)

- `assertEntityProfileCreateActor` — synthetic profile + `WRITE` action.
- Called from `entity-profile.controller.js` `createProfile` before `createDraftEntityProfile` (HTTP-only; internal draft bootstrap unchanged).

### 3. Competency levels (AUTH-02)

- `resolveCompetencyTenant.js` — tenant from competency id + active company.
- Routes use `requireOrganizationPermission` with `competencies.read` / `competencies.write`.
- Deprecated pattern: `competencyLevelCompany.js` (admin-only lookup); retained file for reference only.

### 4. Tenant gate (AUTH-03)

- `userPositionScope.findFirst` in `assertTenantCompanyGate` filters `company.isActive: true`.

### 5. Unchanged by design

| Surface | Gate |
|---------|------|
| `/api/companies/:companyId/roles/*` | `assertCompanyAdmin` — `rbac.roles.manage` is system-only, not grantable |
| `/api/admin/companies` | `SUPER_ADMIN` |
| `RolePermission.scope` | Still not evaluated in `userHasPermission` (see limitations) |

---

## Canonical API prefixes

| Canonical (prefer for new integrations) | Purpose |
|----------------------------------------|---------|
| `/api/companies/:companyId/*` | Entity profiles, goals, departments, resolution, evaluation, propagation, RBAC (read catalog), employees, competencies (CRUD) |
| `/api/admin/companies` | Platform company provisioning |

| Legacy (tenant + permission, no URL change) | Purpose |
|---------------------------------------------|---------|
| `/api/company/profile` | Company profile |
| `/api/company/positions`, `/jobs`, `/position-assignments` | Org structure & assignments |
| `/api/company/competency-categories` | Categories |
| `/api/company/competencies/:id/levels` | Levels (now permission-based) |

**Decision:** No broad prefix migration in Phase 9. Legacy routes remain thin HTTP surfaces with shared permission catalog.

---

## Route → permission mapping (matrix-relevant)

| Route group | Read | Write / mutate |
|-------------|------|----------------|
| Entity profiles / goal definitions / alignments | Tenant gate + `assertGoalDefinitionActor` | Same + scope rules + `PositionPermission` |
| Departments | `departments.read` (+ scope) | `departments.write` / manager rules |
| Competencies (`:companyId`) | `competencies.read` | `competencies.write` |
| Competency levels (legacy) | `competencies.read` | `competencies.write` |
| Positions / jobs (legacy) | `positions.read` / `jobs.read` | `positions.write` / `jobs.write` |
| Position assignments (legacy) | `position_assignments.read` | `position_assignments.write` |
| Employees | `employees.read` | `employees.write` |
| Propagation | `competency.propagation.read` | `competency.propagation.write` |
| Effective competencies | `competency.effective.read` | — |
| Profile resolution | Self / read grants / admin | — |
| Evaluation | `evaluation.*` | `evaluation.*` |
| Employee competencies | `employee_competencies.read` | `employee_competencies.approve` / `employees.write` |
| Position–job requirements | `positions.read` | `positions.write` |
| Admin assignments | `position_assignments.*` / `employees.*` | Same |
| Roles | — | Company admin only |

`COMPANY_ADMIN` satisfies all assignable permissions implicitly.

---

## Security considerations

- Tenant isolation: unchanged — `companyId` in path/services; composite FKs; cross-tenant tests in matrix E2E.
- No optional auth on protected routes.
- Entity create cannot bypass write matrix (closes AUTH-01).
- Position grants apply only to seats the actor **currently holds** (ACTIVE assignment).
- Inactive companies: scope-based tenant gate no longer admits users on inactive company rows alone.

---

## Tests

| File | Coverage |
|------|----------|
| `tests/phase-9-authorization.test.js` | Tenant gate, entity create, custom job scope, draft create guard |
| `tests/position-permission.authorization.test.js` | OWN, deny unrelated, subordinate |
| `tests/goal-definition.authorization.test.js` | PositionPermission write path, existing SUBORDINATES/department tests |
| `tests/entity-profile.validation.test.js` | Create draft with admin mock |

Run:

```bash
node --test tests/phase-9-authorization.test.js tests/position-permission.authorization.test.js
node --test tests/*.test.js test/*.test.js
```

**Acceptance scenario (unit level):** Custom role with `goals.definitions.scope.job` + `goals.definitions.write` passes `assertGoalDefinitionActor` on JOB profile without `COMPANY_ADMIN`.

---

## Remaining limitations

1. **`RolePermission.scope` (GLOBAL/OWN/DEPARTMENT)** — not enforced in `userHasPermission`; grants stored via role API are company-wide effective permissions.
2. **No REST API** to manage `PositionPermission` rows — data model only.
3. **Role management** remains company-admin-only (by design).
4. **Prefix unification** (`/api/company` vs `/api/companies/:companyId`) — deferred (documented only).
5. **Propagation/competency authorization** — unchanged in Phase 9 (already permission-based).
6. **Entity-profile routes** other than create still rely on per-handler `assertGoalDefinitionActor` (list/compare already guarded in services).

---

## Files touched

| Path | Change |
|------|--------|
| `src/modules/rbac/position-permission.authorization.js` | **New** |
| `src/modules/goal-definitions/goal-definition.authorization.js` | PositionPermission, tenant gate, `assertEntityProfileCreateActor` |
| `src/modules/entity-profile/entity-profile.controller.js` | Create authorization |
| `src/modules/competency-levels/resolveCompetencyTenant.js` | **New** |
| `src/modules/competency-levels/competencyLevel.routes.js` | Permission middleware |
| `tests/phase-9-authorization.test.js` | **New** |
| `tests/position-permission.authorization.test.js` | **New** |
| `tests/goal-definition.authorization.test.js` | PositionPermission case |
| `tests/entity-profile.validation.test.js` | Admin mock for create |

---

*End of Phase 9 authorization audit.*