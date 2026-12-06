# Phase 9 — Backend Remediation Roadmap

This roadmap is based on [PHASE_9_BACKEND_AUDIT_REPORT.md](./PHASE_9_BACKEND_AUDIT_REPORT.md). It is a prioritized implementation plan only; it does not authorize changes during the audit phase.

## Ordering principles

- Establish policy before adding models or route behavior.
- Establish database integrity before relying on new history semantics.
- Fix existing historical-resolution defects before extending snapshots or overrides.
- Add each AuditLog entry in the same transaction as the mutation it describes.
- Validate the final behavior against a fresh local PostgreSQL database and real HTTP flows, not mocks alone.

## P0 — Confirm policy decisions and close immediate authorization gap

**Dependencies:** None. These decisions constrain the authorization and temporal work below.

1. Define per-scope write policy for EntityProfile creation; implement the same authorized owner/scope check used by later edits.
2. Require active company context consistently for both role and position-scope tenant paths.
3. Decide whether competency-level endpoints remain Company-Admin-only or follow `competencies.read/write`.
4. Decide whether `PositionPermission` is a current feature requirement. If not, document it as dormant; do not wire it into authorization speculatively.
5. Decide whether only `RolePermission.scope = COMPANY` is supported. If narrower scopes are required, define their exact target semantics before exposing them.
6. Document intentional privileged exceptions: Super Admin company administration and Company Admin role/permission management.

**Acceptance:** Route inventory maps every route to a named policy; tenant-only membership cannot create profiles outside its write scope; inactive-company scoped access is denied.

## P1 — Make database integrity reproducible

**Dependencies:** P0 decisions for role/scope-related constraints; otherwise independent.

1. Reconcile `database_constraints.sql` with the actual migration tree. Remove the reference to the missing `20261123150000_init` migration and stop treating a standalone source file as if Prisma deploy installs it.
2. Move required checks, exclusion constraints, triggers and indexes into versioned migrations, or provide one complete deployment/bootstrap step that applies and verifies every required object.
3. Preserve existing preflight checks; fail deployment clearly if existing rows violate a constraint.
4. Verify definitions, not only object names, in PostgreSQL catalogs.
5. Add DB guards for confirmed cross-owner profile/junction consistency and role-assignment tenant policy.

**Acceptance:** On a fresh PostgreSQL 18 local database, migration/bootstrap reports every required object present; representative invalid writes for dates, overlaps, capacity, role ownership, cycles and history are rejected. Re-running bootstrap is safe and detects stale same-name objects.

## P2 — Restore historical resolution correctness

**Dependencies:** P1 for reliable date and overlap constraints. TEMP-01/02 can be fixed in application logic without schema changes; TEMP-03 requires product agreement and a migration.

1. Resolve ended position/job assignments using date validity rather than requiring current `ACTIVE` status; continue excluding cancelled/deleted records.
2. Select competency lines through the entity-profile version chosen for the requested `asOfDate`. Apply the same selection to propagated department lines.
3. Define P–J link validity semantics, including which date a snapshot uses. Add dated link history and end/cancel behavior if past reconstruction is required.
4. Make primary P–J link replacement transactional and enforce the intended one-primary rule in the database.
5. Decide whether GoalAlignment is directional/bidirectional and one-hop/transitive; if historical resolution must be reproducible, date or otherwise preserve edge validity.

**Acceptance:** Historical resolution returns the correct position, job, profile version, competency contributions and P–J validity before/on/after changes. Existing snapshot JSON remains unchanged after source mutations.

## P3 — Complete state transitions, concurrency control and audit coverage

**Dependencies:** P0 policies; P1 DB migration path.

1. Restrict cycle/assignment creation to valid initial statuses; keep terminal transitions on explicit transition/cancel operations.
2. Use row locks or compare-and-set updates for goal-definition approval/edit and EmployeeCompetency approval/reassessment.
3. Decide whether EmployeeCompetency rejection is return-to-pending with an audit event or a persisted rejected state; keep API response and status semantics consistent.
4. Define an audit event matrix for profiles, goals, competency lines, department/org changes, permissions, P–J relationships, propagation, assignments, evaluation creation and snapshot capture.
5. Add audit events in the same transaction as each state/data mutation; ensure the DB append-only rules are installed.
6. Keep AiRun and generic Workflow explicitly out of the active API contract until a worker and transition policy are required.

**Acceptance:** Invalid transitions return 409; concurrent approval/edit and approval/reassessment cannot produce an unapproved final state; each required mutation has attributable actor/company/action/time and old/new data.

## P4 — Specify and implement competency override

**Dependencies:** P2 contribution resolution and P0 permission policy.

1. Define `SET_LEVEL` and `EXCLUDE` semantics, precedence against direct/inherited/propagated contributions, conflict resolution between overrides, expiration and invalidation behavior.
2. Define who may override at each owner scope and what reason/evidence is mandatory.
3. Decide the durable representation only after semantics are approved. Preserve original contributions; record override provenance and actor.
4. Update merge/resolution to return an explicit winning contribution and distinguish overridden/excluded sources.

**Acceptance:** Tests cover level lowering, exclusion of a competency contributed at multiple scopes, expiry, competing overrides, propagation and complete provenance. No original contribution is deleted as a side effect of override.

## P5 — Run the complete integration matrix and synchronize docs

**Dependencies:** P1–P4 behaviors being implemented.

1. Extend the database E2E scenario to create and assert goals and competencies at all five scopes, alignments, propagation/merge, historical resolution and evaluation snapshot.
2. Test that changing or ending a relationship after capture does not mutate the existing snapshot, while a new resolution for a historical date remains accurate.
3. Replace the snapshot “concurrency” test that only checks for a PostgreSQL function with two genuinely competing snapshot requests.
4. Run all DB-backed tests against an isolated seeded local database with explicit environment loading. Do not run these tests against any shared/production database.
5. Update [MATRIX_COMPLETION_PLAYBOOK.md](./MATRIX_COMPLETION_PLAYBOOK.md), [COMPETENCY_RESOLUTION_ARCHITECTURE.md](./COMPETENCY_RESOLUTION_ARCHITECTURE.md), PD-INH docs and Phase 7/8 status documents from actual route/service behavior. Mark Phase 1 and earlier audit statements as historical.

**Acceptance:** Full matrix passes on a fresh DB; all expected tests execute rather than skip; route contracts, authorization matrix, integrity objects and historical semantics agree across source, tests and docs.

## Recommended next task

Start with **P0.1–P0.2 (EntityProfile creation authorization and active tenant gate)**, while preparing the complete DB-constraint migration inventory for P1. These are bounded, unblock later work, and do not require speculative new models. Then implement the DB integrity deployment path before introducing dated P–J link history.
