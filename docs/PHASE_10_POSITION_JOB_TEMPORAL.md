# Phase 10 — Temporal Position–Job Relationship

**Status:** Implemented  
**Migration:** `20261205120000_phase10_position_job_temporal`

---

## Previous behavior

- `PositionJobRequirement` had no `validFrom` / `validTo`.
- `@@unique([positionId, jobId])` allowed only one row per pair (history destroyed on change).
- `DELETE` removed rows physically.
- Profile resolution used `findFirst` without `asOfDate` — any surviving row made the link `VALID`.

---

## Temporal model

| Field | Semantics |
|-------|-----------|
| `validFrom` | **Inclusive** start (`@db.Date`, required) |
| `validTo` | **Exclusive** end; `null` = open-ended |

Policy module: `src/modules/shared/date-interval.js` (`isIntervalValidOnDate`, `intervalsOverlap`).

Aligned with PostgreSQL `daterange(valid_from, COALESCE(valid_to, 'infinity'), '[)')` exclusion constraints.

**Backfill:** existing rows received `valid_from = 2000-01-01`, `valid_to = null`.

---

## Database integrity

Migration adds:

- `position_job_requirements_valid_range_check` — `valid_to > valid_from` when set
- `position_job_requirements_no_overlap` — no overlapping intervals for same `(company_id, position_id, job_id)`
- `position_job_requirements_primary_no_overlap` — at most one `is_primary = true` row per position per overlapping time
- Index `(company_id, position_id, job_id, valid_from)`

Dropped: unique index on `(position_id, job_id)` to allow sequential historical rows.

---

## API changes

| Operation | Behavior |
|-----------|----------|
| `POST .../position-job-requirements` | Optional `validFrom`, `validTo`; default `validFrom` = today (UTC date) |
| `PATCH .../:linkId` | May patch `validFrom` / `validTo` with overlap checks |
| `POST .../:linkId/end` | Sets `validTo` (exclusive); body `{ validTo? }` |
| `DELETE .../:linkId` | **Soft end** — sets `validTo` to today (compat); prefer `end` |
| `GET .../position-job-requirements` | Optional `asOfDate` filters to rows valid on that date |

Response bodies include `validFrom`, `validTo` as `YYYY-MM-DD` strings.

---

## Resolution and snapshot

- `findPositionJobRequirementOnDate` in `position-job-requirement-resolution.js`
- `profile-resolution.service.js` uses it with the same `asOfDate` as assignments and entity profiles
- Evaluation snapshot inherits resolved `positionJobRequirementStatus` at capture time; stored JSON unchanged after capture (Phase 7)

**Competency propagation:** does not read `PositionJobRequirement` directly; resolution context remains the single consumer for P–J validity at `asOfDate`.

---

## Tests

| File | Purpose |
|------|---------|
| `tests/date-interval.test.js` | Interval policy unit tests |
| `tests/position-job-requirement.temporal.test.js` | Service + resolution mocks |
| `tests/position-job-requirement.temporal.db.test.js` | Exclusion constraint on PostgreSQL |
| Updated: `profile-resolution.test.js`, `phase-8-1`, `matrix-e2e.db.test.js` | `validFrom` / `findMany` |

```bash
node --test tests/date-interval.test.js tests/position-job-requirement.temporal.test.js
# With DATABASE_URL:
node --test tests/position-job-requirement.temporal.db.test.js
```

---

## Remaining limitations

1. **Assignment `endDate`** still uses inclusive-end semantics in `assignment-resolution.js` (unchanged; differs from P–J exclusive `validTo`).
2. **List without `asOfDate`** returns all historical rows (not only “current”).
3. **DB test cleanup** may still `delete` test rows; production should use `end` only.
4. **TEMP-01** (ended assignments in historical resolution) — separate from Phase 10; see `PHASE_9_BACKEND_AUDIT_REPORT.md`.

---

*End of Phase 10 document.*