# Phase 4 — Versioned Competency Profiles — Change Report

**Status:** Implemented (per `text.txt` §254–316). Migration deployed locally.

## Summary

- Extended five competency **junction** models with `profileId`, `source`, `status`, `aiRunId`; legacy rows backfilled as `ACTIVE` / `ADMIN` with null `profileId` (P4-D3).
- Partial unique indexes: one `ACTIVE` line per owner competency when `profile_id IS NOT NULL` (P4-D1).
- **`competency-profile.service.js`**: draft lines, submit/reject, transactional **Apply**, list/compare, effective-line filter.
- **HTTP** under `/api/companies/:companyId/entity-profiles/...` (competency lines, apply, compare, draft create/list).
- **`replaceJobCompetencies` / `replacePositionCompetencies`**: new `EntityProfile` version + draft lines + Apply in one transaction (history preserved; P4-D2).
- **List** job/position competencies: effective lines only (`ACTIVE` + legacy or active profile).

## Files created

- `prisma/migrations/20261203160000_phase4_competency_versioning/migration.sql`
- `src/modules/entity-profile/competency-profile.{junction,validation,service}.js`
- `src/modules/entity-profile/entity-profile.{controller,routes}.js`
- `tests/competency-profile.phase4.test.js`

## Files changed (main)

- `prisma/schema.prisma` — `CompetencyExpectationStatus`, junction fields, `AiRun` back-relations
- `database_constraints.sql` — Phase 4 partial uniques
- `entity-profile.service.js` — `createDraftEntityProfileTx`
- `job.service.js`, `position.service.js`, controllers
- `src/app.js` — entity profile routes
- Tests: `catalog-management.test.js`, `test/jobCompetencies.test.js`

## API (new)

| Method | Path |
|--------|------|
| POST | `/entity-profiles` |
| GET | `/entity-profiles` |
| GET | `/entity-profiles/compare?left=&right=` |
| GET | `/entity-profiles/:profileId/competency-lines` |
| PUT | `/entity-profiles/:profileId/competency-lines` |
| POST | `/entity-profiles/:profileId/competency-section/submit` |
| POST | `/entity-profiles/:profileId/competency-section/reject` |
| POST | `/entity-profiles/:profileId/apply` |

## Tests

Run: `node --test tests/*.test.js test/*.test.js` (expect all pass; 4 DB tests skip without `DATABASE_URL`).

## Risks / follow-up

- Legacy null-`profileId` rows coexist with versioned lines until superseded.
- Company/Department/Person **write** APIs still schema-only (P4-D5).
- ProfileResolution (Phase 6) not implemented — only `effectiveCompetencyLineWhere` helper.