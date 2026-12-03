# Phase 7.1 — Snapshot Integrity & Security Hardening — Plan

**Inputs:** `docs/PHASE_7_POST_AUDIT.md`, Phase 6 P–J policy, `text.txt` §452–495, existing RBAC (`permissions.catalog.js`).

**Out of scope:** Phase 8 features, unrelated HR modules.

---

## 1. `force=true` and overwrite

| Decision | Implementation |
|----------|----------------|
| Default | Any stored profile snapshot is **immutable** (`force=false`). |
| Legacy blobs | Treat as stored if `schemaVersion === 1` **or** (`profileResolution` / `capturedAt` present) — no accidental overwrite. |
| `force=true` allowed only when | `assignment.status ∈ {PENDING, IN_PROGRESS}` **and** `cycle.status ∈ {DRAFT, SCHEDULED, ACTIVE}`. |
| Authorization | `COMPANY_ADMIN` **or** permission `evaluation.snapshot.capture` (assignable). |
| Audit | On forced replace, write `AuditLog` (`EVALUATION_SNAPSHOT_REPLACED`) with `oldValues` = prior `capturedAt` / `asOfDate` / hash-sized summary (not full JSON if huge). |
| PRODUCT DECISION | Whether `COMPLETED` cycles may ever be force-refreshed — **default: no** (enforced above). |

---

## 2. Concurrency and transactions

| Decision | Implementation |
|----------|----------------|
| Lock | `SELECT … FROM evaluation_assignments WHERE id AND company_id FOR UPDATE` at start of capture transaction. |
| Resolve | Move `resolveEmployeeProfile` **inside** the same transaction after lock (read-only; consistent view). |
| Idempotency | Re-check snapshot under lock before resolve/write. |
| DB | Partial unique index on `performance_goals (company_id, cycle_id, employee_id, goal_definition_id) WHERE goal_definition_id IS NOT NULL` (`database_constraints.sql` + migration). |
| Race on goals | `create` catches `P2002` → treat as existing for that definition (idempotent bootstrap). |

---

## 3. Goal bootstrap

| Decision | Implementation |
|----------|----------------|
| Replace `skipIfAnyExist` | **Per `goalDefinitionId`**: skip only rows that already exist; create missing definitions. |
| Manual goals | Do not block bootstrap of other definitions. |
| No `goalDefinitionId` | Create at most one row per snapshot capture keyed by trace `data.id` in loop; no DB unique (acceptable; rare alignment-only rows). |
| `force` + bootstrap | Refresh snapshot; bootstrap **fills gaps** only (no deletes). |
| Partial failure | Remains single transaction (snapshot + creates). |

---

## 4. PositionJobRequirement (Phase 6 policy)

| Status | Capture |
|--------|---------|
| **VALID** | Allow. |
| **INVALID** | `409 PROFILE_SNAPSHOT_FORBIDDEN`. |
| **NOT_APPLICABLE** | **Reject** unless query `allowNotApplicableSnapshot=true` (explicit opt-in; not implicit `follow_product_default`). |
| Missing / unknown field | `409 PROFILE_SNAPSHOT_POLICY_UNRESOLVED`. |

**PRODUCT DECISION REQUIRED:** Default deny NOT_APPLICABLE until client sends flag — **recommended safe default** (implemented).

---

## 5. Audit read permissions

| Layer | Rule |
|-------|------|
| Tenant | `assertTenantCompanyGate` (unchanged). |
| Read assignment + snapshot | `COMPANY_ADMIN` **or** `evaluation.assignments.read` **or** actor is `evaluatorEmployeeId` / `evaluateeEmployeeId`. |
| Write cycle / assignment / capture | `COMPANY_ADMIN` **or** `evaluation.snapshot.capture` for capture; cycle/assignment create remain **COMPANY_ADMIN** only (no new product rule). |

New permissions (assignable): `evaluation.assignments.read`, `evaluation.snapshot.capture`.  
`COMPANY_ADMIN` role_permissions sync in migration (same pattern as Phase 5 RBAC).

---

## 6. `asOfDate`

| Rule | Enforcement |
|------|-------------|
| Format | `YYYY-MM-DD` in service (in addition to TypeBox). |
| Default | `cycle.startDate` (unchanged). |
| Range | `startDate ≤ asOfDate ≤ endDate` (cycle period dates). |
| Future | `asOfDate > today (UTC)` → `400 AS_OF_DATE_FUTURE`. |
| Historical within cycle | Allowed (aligns with Phase 6 assignment resolve on `asOfDate`). |

**ACCEPTED EXCEPTION:** None beyond cycle window + future ban (documented in change report).

---

## 7. Legacy snapshots

| Case | Behavior |
|------|----------|
| `schemaVersion === 1` | Idempotent (existing). |
| Legacy JSON with `profileResolution` or `capturedAt` | Idempotent without `force`. |
| `force` on legacy | Allowed only under lifecycle + audit rules above. |

---

## 8. DB constraints / indexes

| Artifact | Purpose |
|----------|---------|
| Migration `20261203200000_phase71_evaluation_hardening` | RBAC permissions + `performance_goals` partial unique index |
| `database_constraints.sql` | Mirror partial unique index for ops preflight |

---

## 9. Tests

| Type | Files |
|------|-------|
| Unit / service | Extend `evaluation-profile-snapshot.test.js`, `evaluation.validation.test.js` |
| HTTP | Extend `evaluation.routes.test.js` (scoped read, NOT_APPLICABLE flag) |
| PostgreSQL | `tests/evaluation-snapshot.db.test.js` — `FOR UPDATE` serialization smoke + unique goal index (`DATABASE_URL` skip if unset) |

---

## Warning disposition (target)

| Phase 7 warning | Target status |
|-----------------|---------------|
| `force` overwrite / lifecycle | **RESOLVED** |
| Concurrency | **RESOLVED** |
| Bootstrap coarse skip | **RESOLVED** |
| NOT_APPLICABLE silent allow | **RESOLVED** |
| Audit read breadth | **RESOLVED** |
| `asOfDate` outside cycle | **RESOLVED** |
| Legacy schemaVersion | **RESOLVED** |
| No audit log on force | **RESOLVED** |
| Competency not in EmployeeCompetency | **ACCEPTED BY DESIGN** |
| Evaluation permissions granularity for cycle CRUD | **DEFERRED** (admin-only create unchanged) |

---

*Plan approved for implementation in Phase 7.1.*