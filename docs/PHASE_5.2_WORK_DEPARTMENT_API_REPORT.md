# Phase 5.2 — `workDepartmentId` on EmployeePositionAssignment API

## Scope

Expose `workDepartmentId` on **create** and **update** of person position assignments:

- `POST /api/me/profile/person/positions`
- `PATCH /api/me/profile/person/positions/:assignmentId`

Admin lifecycle routes under `/api/company/position-assignments` (correct/cancel/delete) unchanged.

## Validation

- Service: `assertWorkDepartmentForCompany` → `assertValidWorkDepartment` (`WORK_DEPARTMENT_NOT_FOUND` if missing, inactive, or wrong `companyId`).
- Composite FK on `employee_position_assignments` remains DB backstop.

## Response fields

- `workDepartmentId` — stored value (nullable).
- `effectiveWorkDepartmentId` — `resolveWorkDepartmentId(assignment, position)` per BUSINESS_RULES §4.

## Business rules alignment

| Rule | Status |
|------|--------|
| §4 fallback when null | **Aligned** via `effectiveWorkDepartmentId` |
| §0.1 “no workDepartmentId column” | **Stale** — column exists since Phase 5 migration; API now exposed (Phase 5.2) |
| Company admin bulk assignment APIs | **Unchanged** — not in scope |

## Tests

`tests/position-assignment-work-department.test.js` — validation, service create/update, HTTP PATCH.

```
node --test tests/*.test.js test/*.test.js
# tests 169 | pass 165 | fail 0 | skipped 4
```