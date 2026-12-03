# Phase 5 — Department Organizational Structure — Change Report

**Status:** Implemented per `text.txt` §323–379 and `BUSINESS_RULES_PHASE1.md` §2, §4, §8–9.

**Authorization note (post-RBAC):** Department APIs use **permission codes** (`departments.read` / `write` / `manager`) and `UserPositionScope`, not a fixed `HR_MANAGER` system role. See `docs/RBAC_ARCHITECTURE.md`.

## Decisions applied (not guessed)

| Topic | Source | Choice |
|--------|--------|--------|
| `rank` uniqueness | `BUSINESS_RULES_PHASE1.md` §8 | `@@unique([companyId, rank])` |
| `code` uniqueness | §8 | `@@unique([companyId, code])` on levels |
| `workDepartmentId` null | §4 | Resolve uses `Position.departmentId` (`work-department.js`) |
| `managerEmployeeId` | §2 | **Not** added |
| Admin vs dept manager | §5 / §2.4 / RBAC | `WRITE` / `MANAGER_WRITE`: `COMPANY_ADMIN` or `departments.write` / `departments.manager`; `READ`: same permissions or `UserPositionScope` (`DEPARTMENT`) for that unit |

## API (new)

Prefix: `/api/companies/:companyId`

| Method | Endpoint | کاربرد | دسترسی |
|--------|----------|--------|--------|
| GET | `/departments` | فهرست واحدها | `departments.read` یا `COMPANY_ADMIN` |
| POST | `/departments` | ایجاد واحد | `departments.write` یا `COMPANY_ADMIN` |
| GET | `/departments/:id` | جزئیات | همان + scope واحد |
| PATCH | `/departments/:id` | ویرایش | `departments.write` یا `COMPANY_ADMIN` |
| DELETE | `/departments/:id` | غیرفعال‌سازی | `departments.write` یا `COMPANY_ADMIN` |
| PUT | `/departments/:id/manager` | تعیین `managerPositionId` | `departments.manager` یا `COMPANY_ADMIN` |
| GET | `/departments/:id/manager?asOfDate=` | مدیر resolve‌شده | `departments.read` یا scope |
| GET/POST/PATCH/DELETE | `/department-organizational-levels[...]` | CRUD رده | `departments.write` (mutations) / `departments.read` (list/get) یا `COMPANY_ADMIN` |

Custom company roles (e.g. one named HR) receive these capabilities only when `COMPANY_ADMIN` grants the matching permission codes.

## Models / migration

- **`DepartmentOrganizationalLevel`** — new table
- **`Department.organizationalLevelId`** — optional FK
- **`EmployeePositionAssignment.workDepartmentId`** — optional FK
- Migration: `20261203170000_phase5_department_structure`

## Constraints

- `database_constraints.sql`: trigger `enforce_department_manager_position` (§9)
- Existing: `departments_prevent_cycle`, scope integrity triggers unchanged

## Files created

- `src/modules/departments/*` (service, levels, validation, authorization, resolver, routes, controller, work-department)
- `tests/departments.phase5.test.js`
- `docs/PHASE_5_CHANGE_REPORT.md`

## Files changed

- `prisma/schema.prisma`, `database_constraints.sql`, `src/app.js`

## Tests

`node --test tests/*.test.js test/*.test.js` — see `docs/RBAC_HR_MANAGER_MIGRATION_REPORT.md` (154 tests, 0 fail).

## Risks / follow-up

- `workDepartmentId` on person-position create/patch — **Phase 5.2** (`docs/PHASE_5.2_WORK_DEPARTMENT_API_REPORT.md`).
- Department **list** requires `departments.read` or admin; scoped managers use GET-by-id with department scope where applicable.
- Synthetic backfill of organizational levels for existing departments not required (optional nullable `organizationalLevelId`).