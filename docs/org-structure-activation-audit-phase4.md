# Phase 4 — Deep activation audit (read-only)

Audit date: 2026-12-27. Scope: `activate` → `applyOrgStructureSnapshotToLive` and dependencies. **No activation logic was changed for this audit.**

## Call graph (happy path)

1. **API** `activateOrgStructureVersionOperational` → auth (`assertOrgStructureVersionActivate`).
2. **`withOrgStructureActivationLock(companyId)`** — PostgreSQL `pg_try_advisory_lock` on a dedicated namespace/key per company (separate `pg` connection).
3. **`prisma.$transaction(..., { isolationLevel: 'Serializable' })`** → `activateOrgStructureVersionInTx`.
4. Load version (`PUBLISHED` | `SUPERSEDED` only); load company operational pointer.
5. **Idempotency:** if `operationalOrgStructureVersionId === versionId` and not `forceReapply` → return `skipped` (no Live writes).
6. **`loadOrgStructureVersionSnapshotContent`** — approved snapshot is the only structural input.
7. **`runOrgStructurePublishPreflight`** with **calendar today** (`structuralEffectiveFrom`) — same engine as publish; **`assertPublishPreflightAllowsPublish`** blocks on critical issues (assignments, capacity, cycles, code conflicts, etc.).
8. **`applyOrgStructureSnapshotToLive(tx, { content, effectiveFrom: today })`** — ordered upsert/deactivate.
9. Update `orgStructureVersion.operationalAppliedAt`, `company.operationalOrgStructureVersionId`.
10. **`recordOperationalActivationHistory`** — status history + audit (`OPERATIONAL_ACTIVATION` metadata includes `applyPlan`, warnings, `applyResult`).

**Reapply:** `reapplyOrgStructureVersionOperational` sets `forceReapply: true` → skips idempotent short-circuit and re-runs full apply + history as `REAPPLY`.

## `applyOrgStructureSnapshotToLive` order and mapping

| Step | Entities | ID policy | Not in snapshot |
|------|----------|-----------|-----------------|
| 1 | Org levels | `entityId` → Live `id` | Active live levels → `isActive: false` + interval rollover |
| 2 | Job families | same | Active families → `INACTIVE` |
| 3 | Job levels | same | **No deactivation** (orphans kept for FK/history) |
| 4 | Jobs | same; topological on `parentJobEntityId` | Active jobs → `INACTIVE` |
| 5 | Departments (pass 1) | same; no `managerPositionId` yet | — |
| 6 | Positions + facets | same | Active positions → `INACTIVE`; facets matched by stable facet id / key |
| 7 | Departments (pass 2) | sets `managerPositionId`; deactivates missing active depts | |
| 8 | Position relations | snapshot `entityId` → relation `id` | Closes **only** owned relations (`MANAGERIAL` + `isPrimary`) active on effective date |

Documented policy: **`SNAPSHOT_ENTITY_ID_IS_LIVE_ID`** — no remap table; new Live rows use snapshot UUIDs when absent.

**Intervals:** `structure-intervals.service.js` / `position-facet-intervals.service.js` — `rolloverInterval` closes open interval at `effectiveFrom` when snapshot fields change; unchanged snapshot → no new interval row.

## Verification checklist

| # | Criterion | Result |
|---|-----------|--------|
| 1 | Snapshot as source of truth | **Confirmed** — content loaded only from `org_structure_version_*` for `versionId`. |
| 2 | No unintended Live loss | **Partial** — rows are **soft-deactivated**, not deleted. Employee assignments, REPORTING/SUPERVISORY relations, non-primary MANAGERIAL, and job levels missing from snapshot are **not** removed. |
| 3 | Employee assignments | **Confirmed not mutated by apply.** Preflight **blocks** activate when primary assignments reference positions/jobs missing or inactive in snapshot, or capacity exceeded. |
| 4 | Historical intervals | **Confirmed** rollover/close on structural change at apply date; relations ended with `prevEndIso` for owned orphans. Reapply on same day with identical snapshot often **no-ops** interval writes (`snapshotsEqual`). |
| 5 | ID mapping | **Confirmed** direct `entityId` = Live PK; companyId enforced on upsert lookups. |
| 6 | Unique constraints | **Mostly safe** — upsert by id; facet `assertNoDuplicateSnapshotIds` / ambiguous match throws. Topological apply ordering reduces FK violations. Preflight catches cross-company entity id reuse. |
| 7 | Atomicity | **Confirmed** single Serializable transaction for DB mutations; lock wraps transaction. |
| 8 | Concurrent activation | **Mitigated** advisory lock per company → second caller gets `ORG_STRUCTURE_ACTIVATION_LOCK_HELD` (409). Lock uses **separate** connection from Prisma tx (correct for try-lock semantics). |
| 9 | Repeated activation | **Confirmed** idempotent skip unless `reapply`. |
| 10 | Unintended remapping | **Confirmed** no remap; policy explicit in return payload. |

## Confirmed gaps / risks (bugs or product debt)

### P1 — Snapshot `positionJobLinks` not applied to Live *(resolved Phase 7)*

- Captured/editable in draft (`org_structure_version_position_job_link`).
- Preflight compares snapshot links to **derived** links from assignments (warning `POSITION_JOB_LINK_NOT_IN_SNAPSHOT`).
- **Phase 7 fix:** `applyOrgStructureSnapshotToLive` writes `position_job_requirements`; preflight validates snapshot links; capture/org-structure view merge structural + derived links.

### P2 — Job levels never deactivated when omitted from snapshot

- Documented inline in apply code.
- **Risk:** Live job level catalog can diverge from snapshot; compare/activate semantics differ from jobs/departments.

### P3 — `validFrom` vs apply date

- Activate uses **today** for structural intervals and relation activity, not approved `validFrom`.
- **By design** (see versioning docs); preflight at activate can differ from publish preflight when `validFrom` is in the future.

### P4 — Deactivated structural entities remain in DB

- Positions/departments/jobs inactive but still referenced by historical assignments.
- **By design** with preflight gating; not a silent data wipe.

### P5 — Advisory lock scope

- Serializes activate/reapply per company; does **not** lock publish or draft edits (those can proceed concurrently — acceptable if publish does not apply Live).

## Untested in automation (before Phase 4 tests)

- True parallel double-activate race (lock held).
- Activate with live primary assignments on positions removed from snapshot (preflight — covered partially in other files).
- Large-facet ambiguous match errors during apply.
- Cross-company snapshot entity collision (preflight critical).
- Full interval table assertions after reapply.

## Deployment blockers (unchanged from prior phases)

- Enum migration for `BLANK` (`from-blank` in integration tests skips if unavailable).
- `npx prisma migrate deploy` + seed env for DB test suite.