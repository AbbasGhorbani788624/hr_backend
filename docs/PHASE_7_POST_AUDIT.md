# Phase 7 — Post-Implementation Audit

**Scope:** Evaluation Snapshot + Goal Bootstrap  
**Method:** Code and test review only (no changes).  
**References:** `text.txt` §452–495, `docs/PHASE_7_CHANGE_REPORT.md`, `docs/PHASE_6_POST_AUDIT.md` §2, `docs/PHASE_6_CHANGE_REPORT.md`, `BUSINESS_RULES_PHASE1.md` §386.

**Code inspected:**

| Area | Path |
|------|------|
| Snapshot / bootstrap | `src/modules/evaluations/evaluation-profile-snapshot.service.js` |
| Auth | `src/modules/evaluations/evaluation.authorization.js` |
| Assignment / cycle | `src/modules/evaluations/evaluation-assignment.service.js`, `evaluation-cycle.service.js` |
| HTTP | `src/modules/evaluations/evaluation.controller.js`, `evaluation.routes.js` |
| Resolve integration | `src/modules/profile-resolution/profile-resolution.service.js` |
| Definition freeze | `src/modules/goal-definitions/goal-definition.validation.js` (`buildDefinitionSnapshot`) |
| Schema | `prisma/schema.prisma` (`EvaluationAssignment.snapshot`, `PerformanceGoal`) |
| Tests | `tests/evaluation-profile-snapshot.test.js`, `tests/evaluation.routes.test.js` |

---

## Executive summary

Phase 7 delivers a **minimal but functional** link between `resolveEmployeeProfile` and `EvaluationAssignment.snapshot`, with optional `PerformanceGoal` bootstrap. **Default capture is idempotent** and **GET does not re-resolve**, which supports historical audit for the common path.

Gaps are concentrated in **concurrency**, **`force=true` overwrite policy**, **`NOT_APPLICABLE` Position–Job policy**, **bootstrap deduplication semantics**, **audit read authorization breadth**, and **thin automated test coverage** (no concurrent/force/bootstrap/integration scenarios).

| Verdict | |
|---------|---|
| **Recommendation for Phase 8** | **CONDITIONAL GO** — proceed only if Phase 8 plan explicitly accepts or closes the WARNING items below (especially concurrency/idempotency and audit read scope). |
| **BLOCKER** | None that wholly prevent using snapshots in production for a single-threaded admin workflow. |

---

## 1. Snapshot immutability

### Findings

| Check | Evidence | Result |
|-------|----------|--------|
| Storage field | `EvaluationAssignment.snapshot` (`Json?`) — `prisma/schema.prisma` | **PASS** |
| `schemaVersion` on write | `buildEvaluationProfileSnapshot` sets `schemaVersion: PROFILE_SNAPSHOT_SCHEMA_VERSION` (1) — `evaluation-profile-snapshot.service.js` L5, L30–31 | **PASS** |
| Default immutability | If `!force` and existing `snapshot.schemaVersion === 1`, early return without DB update — `captureAssignmentProfileSnapshot` L151–164 | **PASS** |
| Retrieval | `getEvaluationAssignment` returns row as stored; no resolve on read — `evaluation-assignment.service.js` L43–64 | **PASS** |
| Overwrite possible? | **Yes**, when `force === true` — idempotency branch skipped (L152–157); `update` writes new JSON (L194–197) | **WARNING** |
| `force` vs lifecycle | No check on `cycle.status`, `assignment.status`, or “evaluation started/completed” before overwrite — same function | **WARNING** |
| `force` vs authorization | Only `assertEvaluationAdmin` on route (`evaluation.controller.js` L37–39); **COMPANY_ADMIN** can always force — no extra approval | **WARNING** (accepted admin power, but no audit trail row) |
| Legacy / unknown `schemaVersion` | Idempotency requires **exact** `schemaVersion === 1`. Missing or other version → re-resolve and **overwrite** even when `force=false` | **WARNING** |
| Audit immutability after `force` | Prior JSON is **lost** (no versioning column, no `AuditLog` write in evaluation module) | **WARNING** |

**Conclusion:** Historical auditability holds for **repeat POST without `force`** (verified in tests). **`force: true` fully bypasses immutability**; there is no lifecycle or secondary authorization gate.

---

## 2. Idempotency and concurrency

### Transaction boundaries

| Step | Location | In transaction? |
|------|----------|-----------------|
| Load assignment | `captureAssignmentProfileSnapshot` L129–141 | No |
| Idempotency check | L151–164 | No |
| `resolveEmployeeProfile` | L172–177 | **No** |
| Update `snapshot` + bootstrap goals | `prisma.$transaction` L193–220 | **Yes** |

### Findings

| Risk | Evidence | Result |
|------|----------|--------|
| Duplicate snapshot writes (race) | Two concurrent requests with `snapshot=null` both pass L151–164 before either commits; both call resolve and both `update` — last writer wins | **WARNING** |
| `SELECT FOR UPDATE` / row lock | Not used on `evaluation_assignments` | **WARNING** |
| DB immutability constraint | No PostgreSQL rule preventing `snapshot` UPDATE | **WARNING** |
| Duplicate goal bootstrap (race) | `bootstrapPerformanceGoalsFromSnapshotGoals`: `count` then loop `create` (L53–59, L63–112); two txs can both see `count === 0` | **WARNING** |
| DB uniqueness per definition | `PerformanceGoal`: indexes on `cycleId`, `goalDefinitionId` — **no** unique `(companyId, cycleId, employeeId, goalDefinitionId)` in `schema.prisma` | **WARNING** |
| Partial failure inside tx | Single `$transaction`: failed `create` rolls back snapshot `update` | **PASS** |
| Resolve failure before tx | No write; assignment unchanged | **PASS** |
| Resolve after failed tx | Prior attempt: resolve ran outside tx (read-only); retry safe but wasteful | **ACCEPTED BY DESIGN** |
| Idempotency after success | Second call with `schemaVersion: 1` returns cached snapshot — `tests/evaluation-profile-snapshot.test.js` (“idempotent”, “stale snapshot preserved”) | **PASS** (single-threaded) |

**Conclusion:** Application-level idempotency is **not** safe under concurrent capture without database locking or idempotent constraints.

---

## 3. Goal bootstrap integrity

### Implementation

| Field | Source | Evidence |
|-------|--------|----------|
| `goalDefinitionId` | `goalItem.data?.id` | `evaluation-profile-snapshot.service.js` L64, L100 |
| `definitionSnapshot` | `buildDefinitionSnapshot(...)` + `traceability` block, or `buildTraceabilitySnapshot` if no definition id | L66–89 |
| Traceability | `scope`, `ownerId`, `profileVersion`, `relationshipType`, `assignmentId` in snapshot JSON | L81–87 |
| Operational fields | `title`, `description` copied to `PerformanceGoal` row | L97–98 |

| Check | Result | Notes |
|-------|--------|-------|
| Definition change after bootstrap | **PASS** | Rows store `definitionSnapshot` JSON; no service in evaluations module updates goals when definitions change (aligns with Phase 3 pattern; see `tests/goal-definition.phase31.test.js` for link path, not bootstrap path) |
| Reproducibility | **PASS** (with caveat) | JSON contains definition fields + `capturedAt`; full resolve goals also frozen in `assignment.snapshot.profileResolution` |
| Duplicate prevention | **WARNING** | `skipIfAnyExist`: any `performanceGoal` for `(companyId, cycleId, employeeId)` skips **entire** bootstrap (L54–59) — e.g. one manual goal blocks all bootstrap |
| Partial bootstrap | **PASS** | All creates in one transaction |
| `force` + bootstrap | **WARNING** | `skipIfAnyExist` always `true` (L210); `force` refreshes assignment snapshot but **does not** recreate goals if any goal exists — snapshot and goals can diverge |
| Goals without definition id | Uses `traceSnapshot` only; `goalDefinitionId: null` | **WARNING** for traceability / FK |
| Competency bootstrap | Not implemented | **ACCEPTED BY DESIGN** per `text.txt` §482–484 (`EmployeeCompetency` separate; expectations live in `profileResolution` JSON only) |

---

## 4. `asOfDate` policy

| Topic | Implementation | vs approved rules |
|-------|----------------|-------------------|
| Default | `cycle.startDate` (date slice) when query omitted — L166–170 | Aligns with “start of cycle” intent in `text.txt` §457; not explicitly codified in BUSINESS_RULES |
| Explicit query | Passed to `resolveEmployeeProfile` — L172–177; route `format: date` — `evaluation.routes.js` L132 | **PASS** (format) |
| Future dates | No rejection in evaluation service | **DEFERRED** (same as Phase 6 audit; no new rule invented) |
| Outside cycle window | No check against `cycle.startDate` / `endDate` | **WARNING** |
| Invalid dates at HTTP | TypeBox `format: date` on snapshot route only | **PASS** for snapshot POST; no extra validation in service |
| Historical assignment resolve | Delegated to Phase 6 `resolveEmployeeProfile` / `asOfDate` | **PASS** (inherits Phase 6 temporal EntityProfile behavior) |

---

## 5. PositionJobRequirement

| Status | Snapshot capture | Evidence |
|--------|------------------|----------|
| **INVALID** | Blocked `409 PROFILE_SNAPSHOT_FORBIDDEN` | `evaluation-profile-snapshot.service.js` L179–185; test `evaluation-profile-snapshot.test.js` L63–138 |
| **VALID** | Allowed (no extra check beyond resolve) | Resolve sets status; capture only gates INVALID |
| **NOT_APPLICABLE** | **Allowed** — only `status === "INVALID"` tested | L179–180 |

Phase 6 documented policy (`PHASE_6_POST_AUDIT.md` §2): **NOT_APPLICABLE → `follow_product_default`**. Implementation does **not** read `positionJobRequirementSnapshotPolicy` or require an explicit product flag — capture proceeds by default.

| Finding | Category |
|---------|----------|
| INVALID enforcement | **PASS** |
| NOT_APPLICABLE = silent allow | **WARNING** (policy documented in Phase 6, not enforced in Phase 7 code) |
| `follow_product_default` cannot silently deny | N/A — implementation **always allows** NOT_APPLICABLE |

---

## 6. Authorization and tenant isolation

**Stack:** `authenticate` → `requireGoalDefinitionTenantGate` → controller auth (`evaluation.routes.js` L54).

| Endpoint | Admin? | Tenant gate | Cross-company | Evidence |
|----------|--------|-------------|---------------|----------|
| POST `/evaluation-cycles` | `assertEvaluationAdmin` | Yes | `companyId` in path | `evaluation.controller.js` L10–12 |
| POST `.../assignments` | Same | Yes | Cycle `findFirst({ cycleId, companyId })` | `evaluation-assignment.service.js` L7–12 |
| POST `.../profile-snapshot` | Same | Yes | Assignment `where: { id, companyId }` | `captureAssignmentProfileSnapshot` L129–130 |
| GET `.../evaluation-assignments/:id` | **`assertEvaluationReader`** (tenant only) | Yes | `where.companyId` | `evaluation.authorization.js` L19–21 |

| Check | Result |
|-------|--------|
| Snapshot capture restricted to COMPANY_ADMIN | **PASS** — `tests/evaluation.routes.test.js` L99–107 |
| Cross-tenant read blocked | **PASS** — L77–86 |
| Cross-tenant capture (wrong company in path) | **PASS** — assignment 404 pattern (not separately HTTP-tested) |
| **Audit read: any tenant member** | **WARNING** — employee with only `UserCompanyRole` can GET **full** assignment + `snapshot` (PII/org goals/competencies) for **any** assignment id in tenant; no evaluator/evaluatee/self scope |
| Permission catalog evaluation rights | **ACCEPTED BY DESIGN** — no evaluation.* permissions; admin-only writes |
| `resolveEmployeeProfile` inside capture | Uses `actorUserId` admin — `assertProfileResolutionActor` in resolve (admin path) |
| Assignment ownership | Create validates employees belong to `companyId`; **does not** validate position assignment FKs belong to employees — `evaluation-assignment.service.js` L35–36 |
| `cycleId` on assignment vs URL | Capture uses assignment row only; POST assignment binds `cycleId` from URL — **PASS** |

---

## 7. Snapshot schema and historical independence

| Check | Result | Evidence |
|-------|--------|----------|
| `schemaVersion` on write | **PASS** | L31 |
| Validate on read | **None** — raw JSON returned | **WARNING** |
| Unknown/future versions | No reader migration; old blobs returned as-is | **ACCEPTED** until version 2 |
| Non-v1 existing snapshot + `force=false` | **Re-captured** (overwrite) — see §1 | **WARNING** |
| `profileResolution` completeness | Full output of `resolveEmployeeProfile` embedded | **PASS** for `text.txt` §459–469 |
| `definitionSnapshot` on goals | Field-level copy via `buildDefinitionSnapshot` + traceability | **PASS** |
| Dependence on mutable rows | `goalDefinitionId` FK remains; display should use `definitionSnapshot` / assignment `snapshot` | **PASS** if consumers use JSON |
| GET re-resolution | **None** | **PASS** |

---

## 8. Test coverage

### Covered (evidence)

| Scenario | File / test |
|----------|-------------|
| Idempotent second capture | `evaluation-profile-snapshot.test.js` L32–61, L141–169 |
| INVALID P–J blocks capture | L63–138 |
| Tenant gate / cross-company read | `evaluation.routes.test.js` L69–86 |
| Non-admin cannot capture | L99–107 |
| Tenant member audit read | L88–96 |
| Legacy competency warning in envelope | `evaluation-profile-snapshot.test.js` L15–29 |

### Missing (not implemented)

| Scenario | Risk |
|----------|------|
| Concurrent snapshot POSTs | Duplicate / last-write snapshot |
| `force=true` overwrite behavior | Audit immutability |
| `force=true` with existing goals | Snapshot vs bootstrap divergence |
| Goal bootstrap duplication / skipIfAnyExist edge cases | Wrong or missing operational goals |
| Transaction rollback (DB integration) | Partial state |
| Future / out-of-cycle `asOfDate` | Policy drift |
| NOT_APPLICABLE capture policy | Silent allow |
| Employee self / evaluator-scoped audit read | Over-broad HR data exposure |
| Cross-tenant assignment id probe | 404 vs 403 (minor) |
| End-to-end: cycle → assign → snapshot → profile change → GET | `text.txt` §486–494 only partially covered (unit idempotency only) |
| HTTP success path snapshot POST | No route test with admin + full prisma |

Suite note: `docs/PHASE_7_CHANGE_REPORT.md` — 191 tests, 187 pass, 4 skip without `DATABASE_URL`; no evaluation DB integration tests.

---

## Summary by category

### PASS

- Snapshot stored on `EvaluationAssignment.snapshot`; `schemaVersion: 1` on create.
- Default capture idempotent when `schemaVersion === 1` and `force` false (code + tests).
- GET returns stored JSON; no historical re-resolution.
- INVALID Position–Job blocks capture (409).
- Writes require COMPANY_ADMIN + tenant gate; cross-company gate on read tested.
- Full `profileResolution` embedded; `definitionSnapshot` + traceability on bootstrap.
- Bootstrap + snapshot update in single transaction (atomic on failure).
- Respects `text.txt` separation of `EmployeeCompetency` (unchanged).

### WARNING

- `force=true` overwrites snapshot without lifecycle lock or audit log.
- Non-`schemaVersion: 1` snapshots not protected from overwrite.
- `resolve` outside transaction; race on concurrent first capture.
- No DB-level idempotency / unique bootstrap keys.
- `skipIfAnyExist` coarse; `force` does not refresh goals.
- `asOfDate` not bounded to cycle dates.
- NOT_APPLICABLE snapshots allowed without explicit product policy enforcement.
- GET audit: any tenant member sees all assignment snapshots.
- Position assignment IDs not validated on create.
- Thin HTTP/integration coverage.

### BLOCKER

- **None** for controlled admin-only, sequential operations.

---

## Required fixes (recommended before production hardening)

*Audit-only list; not implemented in this pass.*

1. **Concurrency:** row-level lock or conditional update on `evaluation_assignments` (`snapshot IS NULL` or version column) before resolve; optional unique partial index for bootstrap.
2. **`force` policy:** restrict by cycle/assignment status; append-only snapshot history or `AuditLog` on overwrite.
3. **Idempotency:** treat any non-null `snapshot` with `schemaVersion` as immutable unless `force`; or migrate legacy blobs.
4. **NOT_APPLICABLE:** require explicit query/body flag or company setting before capture (per Phase 6 policy).
5. **Audit read:** scope GET to admin, evaluator, evaluatee, or dedicated permission.
6. **Bootstrap:** dedupe by `goalDefinitionId`; optional resync strategy when `force=true`.
7. **`asOfDate`:** validate within `[cycle.startDate, cycle.endDate]` if product confirms rule.

---

## Accepted by design

- COMPANY_ADMIN-only evaluation writes (no granular evaluation permissions yet).
- Competency expectations only in JSON snapshot, not `EmployeeCompetency` rows.
- Reuse of `requireGoalDefinitionTenantGate` for all evaluation routes.
- `resolveEmployeeProfile` as single resolve entrypoint for capture.
- `force` exists as intentional admin override (needs policy guardrails, not removal).

---

## Deferred to Phase 8+

- Evaluation permission catalog (`evaluation.*`).
- Competency operational bootstrap / assessment linkage.
- Snapshot schema v2 migration and reader logic.
- Future `asOfDate` business rule (Phase 6 deferral).
- System/batch actor for automated cycle start snapshot.
- DB integration tests for evaluation snapshot.

---

## Final recommendation

| Phase 8 | **CONDITIONAL GO** |
|---------|---------------------|
| Rationale | Core snapshot + bootstrap path matches Phase 7 intent and `text.txt` for the single-admin, non-concurrent workflow. **Do not treat idempotency or bootstrap deduplication as production-safe under concurrency** without fixes listed above. **Document NOT_APPLICABLE and audit-read scope** as explicit product decisions before multi-user rollout. |

---

---

## Phase 7.1 — Warning resolution (post-hardening)

| Phase 7 warning | Disposition after 7.1 |
|-----------------|------------------------|
| `force` / lifecycle / audit | **RESOLVED** — see `evaluation.validation.js`, `writeSnapshotReplacedAudit` |
| Concurrency | **RESOLVED** — `FOR UPDATE` + single tx; DB unique on goals |
| Bootstrap coarse skip | **RESOLVED** — per-definition bootstrap |
| NOT_APPLICABLE | **RESOLVED** — explicit query flag |
| Audit read breadth | **RESOLVED** — scoped reader |
| `asOfDate` / legacy snapshot | **RESOLVED** — `evaluation.validation.js` |
| Competency rows | **ACCEPTED BY DESIGN** |
| Full concurrent E2E | **DEFERRED** — index/lock tests only |

**Updated verdict for Phase 8:** **GO** (see `docs/PHASE_7_1_COMPLETION_REPORT.md`).

---

*End of PHASE_7_POST_AUDIT.md.*