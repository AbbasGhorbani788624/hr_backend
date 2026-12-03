# Phase 3.1 — Change report

> **Historical — superseded decisions (Phase 5.1):** Rows referencing **`HR_MANAGER` as a system role** describe pre-RBAC implementation intent only. Current source of truth: `docs/RBAC_ARCHITECTURE.md`, `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md`.

**Goal:** Close mandatory Phase 3 audit gaps (authorization, state integrity, SQL catalog, tests). **Not** Phase 4.

**Plan:** `docs/PHASE_3.1_PLAN.md`  
**Open items:** `docs/PHASE_3_OPEN_ISSUES.md`

---

## 1. Problems resolved

| Audit item | Fix |
|------------|-----|
| Admin-only routes | Scope-aware RBAC in service (`goal-definition.authorization.js`) |
| HR_MANAGER | Included for JOB, DEPARTMENT (write/read), EMPLOYEE scope per §1.2 |
| Department manager scope | `UserPositionScope` DEPARTMENT + OWN_POSITION / DEPARTMENT-on-position |
| Employee §241 | `EMPLOYEE_AI_GOAL_MUTATION_FORBIDDEN` when subject employee edits AI + protected status |
| approve without profile check | `assertApprovableEntityProfile`; SUPERSEDED/ARCHIVED blocked |
| ACTIVE profile approve | Allowed (not blocked by mutable-only rule) |
| PENDING_APPROVAL profile writable | Kept (resolves Plan vs state machine per §3.1 plan) |
| PERFORMANCE section | `assertHasPerformanceSection` on create |
| Link non-ACTIVE definition | `assertLinkableDefinition` |
| SQL catalog Phase 3 | catalog + idempotent CHECK for `goal_alignments_distinct_ends_check` |
| Tests §590–599 (partial) | New authorization, phase31, db test files |
| Regression person-job-profile | Omit `proficiencyLevel` when null in response map |

---

## 2. API changes

| Change | Detail |
|--------|--------|
| **Authorization** | Routes use `requireGoalDefinitionTenantGate` (company role **or** position scope) instead of `requireCompanyAdmin` only |
| **Behavior** | Same paths; 403 for users outside scope; tenant gate blocks users with no company attachment |
| **Responses** | Unchanged shapes; new error codes: `ENTITY_PROFILE_FROZEN`, `ENTITY_PROFILE_NOT_APPROVABLE`, `ENTITY_PROFILE_PERFORMANCE_SECTION_REQUIRED`, `GOAL_DEFINITION_NOT_ACTIVE`, `EMPLOYEE_AI_GOAL_MUTATION_FORBIDDEN` |

---

## 3. Permissions added/updated

- **READ:** Admin, HR, scoped dept/position, employee self on EMPLOYEE profile
- **WRITE/APPROVE/DELETE/Alignment:** Per-scope matrix in `PHASE_3.1_PLAN.md`
- **COMPANY scope write:** COMPANY_ADMIN only (HR read-only via privileged read)
- **LINK operational:** COMPANY_ADMIN or HR_MANAGER only

---

## 4. Migration / SQL

| File | Change |
|------|--------|
| `database_constraints.sql` | Idempotent `goal_alignments_distinct_ends_check`; catalog entries for Phase 3 CHECK + indexes |
| Prisma migration | **No new migration** (3.1 is logic + SQL script only) |

**Deploy:** Run `npx prisma migrate deploy` in environments with Phase 3 migration applied; re-run `database_constraints.sql` for trigger/CHECK/catalog parity.

---

## 5. Tests (actual)

```text
node --test tests/goal-definition*.js → 20 pass, 0 fail, 2 skip (DATABASE_URL)
node --test tests/*.test.js           → 124 pass, 0 fail, 4 skip
```

New/updated: `goal-definition.authorization.test.js`, `goal-definition.phase31.test.js`, `goal-definition.db.test.js`; updated service/routes tests.

---

## 6. Unresolved / deferred

| Item | Notes |
|------|--------|
| 15.3 SUBORDINATES | Not implemented — see `PHASE_3_OPEN_ISSUES.md` |
| EvaluationCycle bootstrap snapshot | Phase 7 |
| Apply / definition SUPERSEDED automation | Future Apply phase |
| DB integration cycle insert test | Requires `DATABASE_URL` + seed |
| Full five-level E2E | No EntityProfile HTTP API yet |

---

## 7. Files touched

**New:** `src/modules/goal-definitions/goal-definition.authorization.js`, `src/middleware/goalDefinitionTenantGate.js`, `docs/PHASE_3.1_PLAN.md`, `docs/PHASE_3.1_CHANGE_REPORT.md`, `docs/PHASE_3_OPEN_ISSUES.md`, tests `goal-definition.authorization.test.js`, `goal-definition.phase31.test.js`, `goal-definition.db.test.js`

**Updated:** `goal-definition.service.js`, `goal-definition.validation.js`, `goal-definition.controller.js`, `goal-definition.routes.js`, `database_constraints.sql`, `person-job-profile.service.js` (regression), existing goal-definition tests

---

## 8. Phase 4 readiness

**Status: READY FOR PHASE 4** (with documented open items)

Conditions:

- Core §238–241 authorization and §241 employee guard implemented at service layer
- State integrity for approve/frozen profile/link ACTIVE definition
- SQL script/catalog aligned for Phase 3 objects
- Full test suite green (0 failures)
- Remaining gaps (15.3 SUBORDINATES, cycle bootstrap, DB live trigger proof) documented and non-blocking for **competency junction versioning** start per `text.txt` Phase 4 — **15.4** must be addressed before production Apply