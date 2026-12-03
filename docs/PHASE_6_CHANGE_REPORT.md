# Phase 6 — Profile Resolution Service — Change Report

**Source:** `text.txt` §388–446, `BUSINESS_RULES_PHASE1.md` §3–5.

## API

| Method | Endpoint | کاربرد | دسترسی | Service |
|--------|----------|--------|--------|---------|
| GET | `/api/companies/:companyId/employees/:employeeId/profile-resolution` | برآیند read-only پروفایل مؤثر | Tenant gate + `COMPANY_ADMIN` \| `goals.definitions.read` \| خود کارمند | `resolveEmployeeProfile` |

**Query:** `asOfDate` (optional, default today UTC date).

**Context fields (Position–Job):** `positionJobRequirementValid`, `positionJobRequirementStatus` (`VALID` \| `INVALID` \| `NOT_APPLICABLE`), `positionJobRequirementSnapshotPolicy`.

**Traceability field:** `relationshipType` (نه `relationType`) روی هر goal و competency در خروجی.

## Files created (initial + warning resolution)

- `src/modules/profile-resolution/assignment-resolution.js`
- `src/modules/profile-resolution/profile-resolution.service.js`
- `src/modules/profile-resolution/profile-resolution.authorization.js`
- `src/modules/profile-resolution/profile-resolution.controller.js`
- `src/modules/profile-resolution/profile-resolution.routes.js`
- `src/modules/profile-resolution/entity-profile-effective.js` *(warning resolution)*
- `tests/profile-resolution.test.js`
- `tests/entity-profile-effective.test.js` *(warning resolution)*
- `tests/profile-resolution.routes.test.js` *(warning resolution)*
- `docs/PHASE_6_CHANGE_REPORT.md`
- `docs/PHASE_6_POST_AUDIT.md`

## Files changed

- `src/app.js` — register profile resolution routes
- `src/modules/profile-resolution/assignment-resolution.js` — export `toDateOnly`
- `src/modules/profile-resolution/profile-resolution.service.js` — temporal profiles, P–J status, `relationshipType`

## Models / migrations

- **None**

## Rules implemented

| Rule | Implementation |
|------|----------------|
| Primary position/job on `asOfDate` | `assignment-resolution.js` §3.1–3.3 tie-break |
| `workDepartmentId` | `resolveWorkDepartmentId` |
| `EntityProfile` at `asOfDate` | `selectEntityProfileForAsOfDate` — `effectiveFrom`/`effectiveTo`, `activatedAt`, `ACTIVE`/`SUPERSEDED` |
| `PositionJobRequirement` | Status + snapshot policy hints (resolve read-only) |
| ACTIVE-only draft/pending in output | Filters on definitions; DRAFT profiles excluded from selection |
| No persistence on resolve | Pure read queries |
| GoalAlignment one-hop expansion | `expandGoalsWithAlignments` |
| Employee human input separate | `employeeHumanInput` |
| No ancestor auto-inheritance | Direct owners only |

### EntityProfile temporal model (clarification)

| Model | `effectiveFrom` / `effectiveTo` |
|-------|----------------------------------|
| `EntityProfile` | **بله** — در resolve استفاده می‌شود |
| `PerformanceGoalDefinition` | خیر — وضعیت `ACTIVE` روی تعریف، وابسته به `profileId` نسخهٔ منتخب |
| Junction competencies (`*Competency`) | خیر — `status: ACTIVE` + `profileId` (nullable legacy) |
| `EmployeePositionAssignment` / `EmployeeJobAssignment` | بازهٔ `startDate`/`endDate` (تخصیص) |

## Phase 7 — PositionJobRequirement snapshot policy

- **VALID** → snapshot allowed  
- **INVALID** → snapshot forbidden  
- **NOT_APPLICABLE** → product default (`follow_product_default`)

## Tests

```text
node --test tests/profile-resolution.test.js tests/profile-resolution.routes.test.js tests/entity-profile-effective.test.js
```

Full suite:

```text
node --test tests/*.test.js test/*.test.js
# 183 tests | 179 pass | 0 fail | 4 skipped (when DATABASE_URL unset)
```

With `DATABASE_URL` set (local PostgreSQL):

- `PostgreSQL has Phase 2 entity profile indexes` — runs  
- `goal_alignments_distinct_ends_check exists` — runs  
- `entity_profile_sections rejects company_id mismatch` — runs or skips if seed needs second company  
- `goal_alignments trigger rejects cycle` — runs; requires seeded alignment data to assert cycle rejection  

## Risks / Phase 7+

- Legacy competency rows with `profileId: null` — defer strict rejection to Phase 7 Snapshot.
- Department name resolution still requires `department.status === ACTIVE` today.
- Evaluation snapshot should call same service and persist JSON at cycle start.

## Business rules doc drift

- `BUSINESS_RULES_PHASE1.md` §4 still says column absent — optional doc-only pass.