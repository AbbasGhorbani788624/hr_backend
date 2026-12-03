# Phase 7.1 — Change Report

**Plan:** `docs/PHASE_7_1_PLAN.md`

## API (backward compatible)

| Change | Detail |
|--------|--------|
| POST `.../profile-snapshot` | New query `allowNotApplicableSnapshot` (boolean, default false). Required for `NOT_APPLICABLE` Position–Job. |
| POST capture auth | `COMPANY_ADMIN` **or** permission `evaluation.snapshot.capture`. |
| GET assignment | No longer tenant-wide; requires admin, `evaluation.assignments.read`, or evaluator/evaluatee. |

## Files created

- `src/modules/evaluations/evaluation.validation.js`
- `prisma/migrations/20261203200000_phase71_evaluation_hardening/migration.sql`
- `tests/evaluation.validation.test.js`
- `tests/evaluation-snapshot.db.test.js`
- `docs/PHASE_7_1_PLAN.md`
- `docs/PHASE_7_1_CHANGE_REPORT.md`
- `docs/PHASE_7_1_COMPLETION_REPORT.md`

## Files changed

- `src/modules/evaluations/evaluation-profile-snapshot.service.js` — lock, tx boundary, bootstrap, audit
- `src/modules/evaluations/evaluation.authorization.js` — scoped read + capture permission
- `src/modules/evaluations/evaluation.controller.js`
- `src/modules/evaluations/evaluation.routes.js`
- `src/modules/evaluations/evaluation-assignment.service.js`
- `src/modules/rbac/permissions.catalog.js`
- `database_constraints.sql`
- `tests/evaluation-profile-snapshot.test.js`
- `tests/evaluation.routes.test.js`
- `docs/PHASE_7_POST_AUDIT.md`
- `docs/PHASE_7_CHANGE_REPORT.md`

## Permissions

| Code | Assignable | COMPANY_ADMIN grant |
|------|------------|-------------------|
| `evaluation.assignments.read` | Yes | Migration sync |
| `evaluation.snapshot.capture` | Yes | Migration sync |

## Database

- Partial unique index `performance_goals_cycle_employee_definition_key` on `(company_id, cycle_id, employee_id, goal_definition_id)` WHERE `goal_definition_id IS NOT NULL`.

## Tests

```text
node --test tests/*.test.js test/*.test.js
# 202 tests | 196 pass | 0 fail | 6 skipped
```

Skipped: 4× legacy DB tests without `DATABASE_URL`; 2× `evaluation-snapshot.db.test.js` without `DATABASE_URL` or before migration.

## Breaking behavior (documented)

- Plain tenant members can **no longer** GET arbitrary assignments (403 `EVALUATION_ASSIGNMENT_FORBIDDEN`).
- Snapshot capture with missing position/job requires `allowNotApplicableSnapshot=true`.