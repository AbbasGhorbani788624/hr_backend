# RBAC Architecture (as implemented)

| Field | Value |
|-------|--------|
| **Status** | Aligns with repository after RBAC migration (`20261203180000_rbac_permissions_hr_manager`) |
| **Primary sources** | `docs/RBAC_HR_MANAGER_MIGRATION_REPORT.md`, `src/modules/rbac/*`, `database_constraints.sql`, `seed.js` |
| **Rule** | Enforce access with **permission codes** and tenant context — not with hard-coded role names (except global system roles where explicitly required). |

---

## 1. System roles

Roles with `Role.companyId = null` and `isSystem = true`, seeded in `seed.js`:

| Code | Purpose |
|------|---------|
| **SUPER_ADMIN** | Global operator. `UserCompanyRole.companyId` must be **null** (DB triggers enforce). `userHasPermission` treats super admin as allowed for all checked permissions. |
| **COMPANY_ADMIN** | Company-level administrator. Assigned with `UserCompanyRole` for a specific `companyId`. Implicitly has every **assignable** permission in `rbac.service.js` (`userHasPermission` short-circuit). Manages custom roles and permission grants via role APIs. |
| **EMPLOYEE** | Default company membership role for regular users. Global role **row**; assignments are per company via `UserCompanyRole`. Not used as a substitute for `UserPositionScope` organizational access. |

**Not a system role:** `HR_MANAGER` (or any HR label) — only a **custom** role code a `COMPANY_ADMIN` may create under their tenant. A **Position** titled “HR Manager” is organizational data, not RBAC.

Reserved global codes (cannot be used for custom roles): `GLOBAL_SYSTEM_ROLE_CODES` in `permissions.catalog.js` — `SUPER_ADMIN`, `COMPANY_ADMIN`, `EMPLOYEE`.

---

## 2. Custom roles and tenant scope

| Property | Rule |
|----------|------|
| `Role.companyId` | Must equal the tenant company; created only through `role.service.js` (`createCompanyRole`). |
| `Role.isSystem` | `false` for custom roles. |
| `Role.code` | Must not match `GLOBAL_SYSTEM_ROLE_CODES`. |
| Assignments | `UserCompanyRole` links `userId` + `companyId` + `roleId`; DB constraints keep role company aligned with assignment company. |
| Management APIs | Under `/api/companies/:companyId` — `GET/POST /roles`, `PUT /roles/:roleId/permissions`, `GET /permissions` — **only** `COMPANY_ADMIN` (via `assertCompanyAdmin`). |

After migration, legacy global `HR_MANAGER` rows were moved to per-company custom roles; **permission grants are not automatic** until `COMPANY_ADMIN` sets them on that role.

---

## 3. Permission catalog

Defined in `src/modules/rbac/permissions.catalog.js`:

- **`PERMISSIONS`** — stable string constants used in authorization modules.
- **`PERMISSION_CATALOG`** — metadata (`module`, `action`, `description`, `assignable` flag).
- **DB mirror** — `Permission` table; upserted by `seed.js` and migration `20261203180000_rbac_permissions_hr_manager`.

Modules covered today: **departments**, **goals** (performance goal definitions).

---

## 4. Catalog vs `ASSIGNABLE_PERMISSION_CODES`

| Set | Meaning |
|-----|---------|
| `CATALOG_PERMISSION_CODES` | All permissions documented and upserted to DB (`PERMISSION_CATALOG`). |
| `ASSIGNABLE_PERMISSION_CODES` | Subset with `assignable: true` — may be granted to **custom** roles and are implicitly available to `COMPANY_ADMIN` via `userHasPermission`. |
| System-only catalog rows | `assignable: false` (e.g. `rbac.roles.manage`) — stored for documentation/audit; **blocked** in `validateCustomRolePermissionCodes`; **not** synced to `COMPANY_ADMIN` `role_permissions` in seed (admin uses `assertCompanyAdmin` on role APIs). |

**Assignable codes:** all `departments.*` and `goals.definitions.*` entries in `permissions.catalog.js`.

**System-only (Phase 5.1):** `rbac.roles.manage`.

---

## 5. Assigning permissions to a role

1. **Seed / migration:** All assignable permissions are linked to global `COMPANY_ADMIN` (`syncCompanyAdminPermissions` in `seed.js`; migration SQL for existing DBs).
2. **Custom roles:** `COMPANY_ADMIN` calls `PUT /api/companies/:companyId/roles/:roleId/permissions` with a subset of `ASSIGNABLE_PERMISSION_CODES` → `RolePermission` rows.
3. **Create role:** Optional initial `permissionCodes` on `POST /roles`; same validation.

`RolePermission.scope` exists on the model; list/map in role service exposes it — authorization today keys off **permission code** only.

---

## 6. Permission checks in APIs

Central helper: `userHasPermission(tx, userId, companyId, permissionCode)` in `rbac.service.js`:

1. `SUPER_ADMIN` → allow.
2. `COMPANY_ADMIN` for that `companyId` → allow (all assignable permissions).
3. Else → `rolePermission` join where the user has `UserCompanyRole` in that company and the role is either `companyId` = tenant or legacy global system role row.

**Consumers (permission-based):**

| Area | File | Notes |
|------|------|--------|
| Performance goal definitions | `goal-definition.authorization.js` | Action → permission mapping; **department write:** permission fallback or `canDepartmentScopedManagerWrite` (manager seat + ACTIVE assignee + actor = manager + DEPARTMENT scope). |
| Departments (Phase 5) | `department.authorization.js` | `departments.read` / `write` / `manager`; read also via department scope. |

**Tenant gate (membership, not fine-grained auth):** `assertTenantCompanyGate` — user must have `UserCompanyRole` or `UserPositionScope` for `:companyId`. Used by `requireGoalDefinitionTenantGate` on `/api/companies/:companyId/...` (departments, goals, role admin).

---

## 7. Role vs Position (and Job, Employee)

| Concept | Layer | Examples |
|---------|--------|----------|
| **Role** | Access control (RBAC) | `COMPANY_ADMIN`, custom `HR_OPERATIONS`, `EMPLOYEE` |
| **Position** | Org chart seat | Manager post, specialist seat; `Department.managerPositionId` |
| **Job** | Job catalog / classification | Job family, not login capability |
| **Employee** | Person in company | `Employee` record; may hold position assignments |

Never infer API access from position title or job name alone — use roles, permissions, and scopes.

---

## 8. `COMPANY_ADMIN` security boundaries

- Can manage **only** roles with `companyId` = their company (queries scoped by `companyId`).
- Cannot mutate global system role rows via role APIs (`assertCustomRoleShape` / reserved codes).
- Cannot assign non-assignable permission codes to custom roles.
- Does **not** bypass another company’s tenant: all checks include `companyId` from route params and active company flag.
- `SUPER_ADMIN` is outside tenant role management APIs shown above (global assignment rules in DB).

---

## 9. Legacy middleware vs permission-based authorization

| Mechanism | Checks | Example routes |
|-----------|--------|----------------|
| `middleware/companyAdmin.js` | `UserCompanyRole` + global `COMPANY_ADMIN` only | `competency.routes`, `company-profile`, `employee.route`, `position-assignments` |
| `rbac.service.js` `assertCompanyAdmin` | Same predicate; used in role routes and services importing middleware re-exports | Role CRUD under `/api/companies/:companyId` |
| Permission modules | `userHasPermission` + scopes | Departments, goal definitions |

**Migration path (documented, not all done):** move each legacy route to `assertPermission` / domain `assert*Actor` patterns; keep `COMPANY_ADMIN` implicit full assignable grant in `userHasPermission`.

---

## 10. Cross-company access prevention

| Layer | Enforcement |
|-------|-------------|
| HTTP | `:companyId` in path; `requireGoalDefinitionTenantGate` before handlers |
| `assertTenantCompanyGate` | Deny if no role/scope for that company |
| Prisma / SQL | Composite FKs, `company_id` on entities, role-assignment triggers (`database_constraints.sql`) |
| Custom roles | `Role.companyId` non-null; assignments must match company |
| Queries | Services filter by `companyId` from request context |

Users with roles/scopes only in company A must receive **403** on company B’s `:companyId` routes.

---

## 11. Code vs migration report — known gaps

Documented in `RBAC_HR_MANAGER_MIGRATION_REPORT.md`; still accurate:

| Topic | Notes |
|-------|--------|
| Legacy HR global role | Migration demotes to per-company custom role; permissions must be configured manually. |
| Department manager write (Phase 5.1) | Implemented in `canDepartmentScopedManagerWrite`; see `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md` §3. |
| Open issues **15.3** | Partially closed — `PositionPermission` not used in goals yet. |
| Phase 3 historical docs | Marked superseded at file header; see Phase 5.1 report §5. |

---

*End of RBAC_ARCHITECTURE.md*