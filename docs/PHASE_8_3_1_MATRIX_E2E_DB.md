# Phase 8.3.1 — Database-Backed Full Matrix E2E

## Summary

Phase 8.3.1 adds a **real PostgreSQL** integration path for the five-level HR matrix: company creation through evaluation snapshot, using the **production Fastify app** and **Prisma** (no Prisma mocks).

| Deliverable | Location |
|-------------|----------|
| Goal-alignment SQL bootstrap | `scripts/apply-goal-alignment-db-constraints.js` |
| DB test harness | `tests/helpers/matrix-db-harness.js` |
| Full matrix HTTP E2E | `tests/matrix-e2e.db.test.js` |
| Local Postgres | `docker-compose.test.yml` |
| CI workflow | `.github/workflows/matrix-e2e.yml` |
| Regression fix (goal cycle) | `tests/goal-definition.db.test.js` |

## Test database design

- **Single database URL:** `DATABASE_URL` (same as runtime; no production DB).
- **Isolation:** Each matrix run creates a **new company** (unique usernames via `uniqueRunTag()`). No shared mutable fixture.
- **Prerequisites:**
  1. `npx prisma migrate deploy`
  2. `npm run db:constraints:goal-alignments` (objects from `database_constraints.sql` not in migrations)
  3. `node seed.js` with `SUPER_ADMIN_*` env vars (roles, permissions, super admin login)

### Local quick start

```bash
docker compose -f docker-compose.test.yml up -d
set DATABASE_URL=postgresql://hr:hr_test@localhost:5433/hr_test
set ACCESS_TOKEN_SECRET_KEY=local-test-access-token-secret-32ch
set SUPER_ADMIN_FIRST_NAME=Local
set SUPER_ADMIN_LAST_NAME=Admin
set SUPER_ADMIN_USERNAME=local_super
set SUPER_ADMIN_EMAIL=local-super@example.com
set SUPER_ADMIN_PASSWORD=Local1
npx prisma migrate deploy
npm run db:constraints:goal-alignments
node seed.js
npm run test:matrix-e2e:db
```

## Matrix E2E coverage (HTTP)

| Step | Covered in `matrix-e2e.db.test.js` |
|------|-------------------------------------|
| Company + COMPANY_ADMIN | `POST /api/admin/companies` |
| Department | `POST .../departments` |
| Position / Job | `POST /api/company/positions`, `.../jobs` |
| PositionJobRequirement | `POST .../position-job-requirements` |
| Employee (admin as subject) | Implicit from company admin |
| Position / job assignments | Admin assignment APIs |
| EntityProfile ×5 scopes | `POST .../entity-profiles` |
| Goals + alignment | Definitions, approve, `POST .../goal-alignments` |
| Competency workflow | JOB profile: lines → submit → apply |
| Profile resolution | `GET .../profile-resolution` |
| Ended assignment / as-of | End primary position; resolve `2025-01-01` |
| Evaluation + snapshot | Cycle, assignment, `profile-snapshot` |
| Snapshot immutability | Mutate live definition; snapshot unchanged |
| Tenant isolation | Other company admin → 403 |

## Known issue: `goal_alignments` DB test

**Root cause (not bad test data):** `goal_alignments_prevent_cycle` and `goal_alignments_distinct_ends_check` live in `database_constraints.sql`, not in Prisma migrations. Without `npm run db:constraints:goal-alignments`, the old test failed because the **trigger was missing**.

**Fix:** CI and harness call the apply script idempotently. `goal-definition.db.test.js` now includes a **real cycle insert** rejection test.

## Gaps (remaining)

| Area | Status |
|------|--------|
| Dedicated `TEST_DATABASE_URL` vs `DATABASE_URL` | Not split; document env only |
| Full apply on POSITION/EMPLOYEE profiles in E2E | Partial (COMPANY, DEPT, JOB applied) |
| `entity-profile.hardening` index parity on fresh DB | Still needs broader constraints script / staging |
| `seed/index.js` demo matrix | Not wired to CI (super-admin seed only) |
| Teardown of matrix companies | Ephemeral DB assumed; no cascade delete helper |

## CI

`.github/workflows/matrix-e2e.yml` runs migrate → constraints → seed → **full** `node --test tests/*.test.js test/*.test.js`.

## Regression

Do **not** skip failing DB tests to green the suite. Apply SQL constraints or fix production logic first.