# Post Phase 7.2 — Architecture Backlog Implementation Report

**Source:** `text.txt` L618–634 + `docs/POST_PHASE_7_1_ARCHITECTURE_AUDIT.md`  
**Migration:** `prisma/migrations/20261203193000_phase72_architecture_backlog`

---

## Summary

| Backlog item | Status after Phase 7.2 |
|--------------|------------------------|
| Legacy permission migration | **Implemented** for competencies, employees, positions, jobs, categories, company profile, position assignments |
| Admin `workDepartmentId` | **Implemented** — `PATCH /api/company/position-assignments/:id/work-department` |
| SUBORDINATES authorization | **Implemented** in `goal-definition.authorization.js` via `subordinates-scope.js` |
| EmployeeCompetency approval | **Implemented** — `/api/companies/:companyId/employee-competencies/*` |
| EmployeeProfile ↔ AI sync | **Read-only compare** — `GET .../profile-org-alignment` |

`COMPANY_ADMIN` retains implicit access via `userHasPermission`. Custom HR roles need grants from new catalog codes (migration syncs `COMPANY_ADMIN` role_permissions).

---

## 1. Legacy permissions (Phase 7.2)

**Catalog:** `permissions.catalog.js` — organization + employee competency + profile compare codes.

**Middleware:** `resolveCompanyTenantContext.js`, `requireOrganizationPermission.js`

**Authorization helper:** `organization.authorization.js`

**Routes updated:** competencies, employees, positions, jobs, competency-categories, company-profile, position-assignments.

**Still system-only:** RBAC role management (`assertCompanyAdmin` on role APIs).

---

## 2. Admin workDepartmentId (Phase 5.3)

| Method | Path |
|--------|------|
| `PATCH` | `/api/company/position-assignments/:assignmentId/work-department` |

Body: `{ "workDepartmentId": uuid | null }`  
Service: `patchAssignmentWorkDepartment` — audit `POSITION_ASSIGNMENT_WORK_DEPARTMENT_UPDATED`.

---

## 3. SUBORDINATES (§15.3)

- `src/modules/positions/subordinates-scope.js` — transitive MANAGERIAL tree, date-aware.
- Wired into `canWriteScope` / `canReadScope` for `POSITION` entity profiles.
- **Not implemented:** `PositionPermission` model in auth (still open per audit).

---

## 4. EmployeeCompetency workflow

| Method | Path |
|--------|------|
| `GET` | `/api/companies/:companyId/employee-competencies` |
| `POST` | `/api/companies/:companyId/employee-competencies/assessments` |
| `POST` | `/api/companies/:companyId/employee-competencies/:id/approve` |
| `POST` | `/api/companies/:companyId/employee-competencies/:id/reject` |

Reject keeps `PENDING` (no `REJECTED` enum) + `AuditLog`. History rows required on level change (DB triggers).

---

## 5. Profile org alignment (read-only)

| Method | Path |
|--------|------|
| `GET` | `/api/companies/:companyId/employees/:employeeId/profile-org-alignment` |

Uses `compareEmployeeProfileOrgAlignment` — diff org expected competencies vs human `ProfileCompetencyEntry`; **no mutation** of org ACTIVE lines.

Permission: `profile.ai_compare.read` (or existing resolve actor paths).

---

## Tests added

- `tests/subordinates-scope.test.js`
- `tests/employee-competency.authorization.test.js`
- `goal-definition.authorization.test.js` — SUBORDINATES case

---

## Deployment

```bash
npx prisma migrate deploy
node --test tests/*.test.js test/*.test.js
```

Grant new permissions to custom HR roles after migrate.

---

## Remaining product / tech debt

- **PD-2:** `/api/company` vs `/api/companies/:companyId` prefix unification.
- **PD-3b:** `PositionPermission` in goal auth.
- **PD-4:** Formal reject state for `EmployeeCompetency` (enum only `PENDING`/`APPROVED`).
- **PD-5:** Copy-to-human-draft sync (out of scope; compare API only).

*End of report.*