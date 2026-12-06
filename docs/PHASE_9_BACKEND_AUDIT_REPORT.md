# Phase 9 — Final Backend Architecture Audit

## Executive summary

This is a read-only audit of the implementation currently in the repository. No application code, schema, migration, configuration, or database record was changed.

The backend has meaningful tenant protections: many tenant-owned relations use composite `(id, company_id)` foreign keys, most organization APIs have permission checks, evaluation snapshots are stored separately from live profiles, and competency resolution preserves source contributions in provenance. No confirmed cross-company IDOR was found in the reviewed route/service paths.

The main confirmed gaps are:

1. `POST /api/companies/:companyId/entity-profiles` authenticates and checks tenant membership but does not authorize creation against the profile scope.
2. Historical profile resolution excludes ended position/job assignments and does not resolve competency lines against the profile version effective at `asOfDate`.
3. Position-job links have no effective dates and are hard-deleted, so historical validity cannot be reconstructed.
4. A read-only inspection of the local PostgreSQL database found the Prisma migration chain up to date, but the standalone SQL integrity bundle is not fully installed: zero exclusion constraints and only one non-internal public trigger were present. The existing trigger is the goal-alignment cycle trigger.
5. Several important mutation paths lack audit records or permit terminal workflow statuses at creation.

There are no CRITICAL findings. The highest-risk findings are HIGH because they undermine historical correctness or database-level integrity, not because a production deployment exists. The project is local-development only.

## Audit scope and evidence

### Inspected

- Route registration in [app.js](../src/app.js), all registered route modules and their controller/service authorization paths.
- Prisma models and relations in [schema.prisma](../prisma/schema.prisma).
- All 12 migration directories, [database_constraints.sql](../database_constraints.sql), and [apply-goal-alignment-db-constraints.js](../scripts/apply-goal-alignment-db-constraints.js).
- Authorization, profile resolution, competency resolution, goals, assignments, snapshots, state validation, audit-writing paths, tests and the requested Phase 1 / Matrix / PD-INH / Phase 7 / Phase 8 documentation.

### Validation performed

- `npx prisma migrate status` loaded the local `.env` and reported 12 migrations found and the local `hr_database` schema up to date. This validates the Prisma migration ledger, not the standalone SQL bundle.
- Read-only PostgreSQL catalog queries against local PostgreSQL 18.1 found **0 exclusion constraints, 5 CHECK constraints and 1 non-internal trigger** in `public`. The trigger was `goal_alignments_prevent_cycle`; `goal_alignments_distinct_ends_check` was also present. The queried assignment date/overlap constraints and most SQL-defined triggers were absent.
- `node --test tests/*.test.js test/*.test.js` from `backend` reported **252 passed, 9 skipped, 0 failed**. Seven database checks skipped because `DATABASE_URL` was absent from the test process; the two database matrix tests could not build their seeded Super Admin world. No database-writing integration tests were run.
- No production database or deployment was available or assumed.

## Route inventory and authorization coverage

All route groups registered by `app.js` were included. API paths below are grouped by their registered prefix; route suffixes are defined in the linked route file.

| Registered prefix | Route module / API surface | Authorization observed |
|---|---|---|
| `/health` | Health check | Public by design |
| `/api/auth` | Login, refresh, logout, current user and credential/profile operations in [auth.route.js](../src/modules/auth/auth.route.js) | Login/refresh/logout are public token/session operations; `/me` routes require authentication; profile mutation includes Super Admin checking in the service |
| `/api/admin/companies` | Company CRUD, status and company-user creation in [company.route.js](../src/modules/company/company.route.js) | Authenticated Super Admin only; intentional global administration boundary |
| `/api/company/profile` | Company profile read/update in [companyProfile.route.js](../src/modules/company-profile/companyProfile.route.js) | Tenant context plus `company_profile.read/write` |
| `/api/company/competency-categories` | Category list/create/update/delete in [competency-category.routes.js](../src/modules/competency-categories/competency-category.routes.js) | Tenant context plus `competency_categories.read/write` |
| `/api/company/competencies/:id/levels` | Competency-level list/create/update/delete in [competencyLevel.routes.js](../src/modules/competency-levels/competencyLevel.routes.js) | Hard-coded active-company `COMPANY_ADMIN` lookup; no catalog permission lookup |
| `/api/company/positions` | Position CRUD and position competency replacement in [position.routes.js](../src/modules/positions/position.routes.js) | Tenant context plus `positions.read/write` |
| `/api/company/jobs` | Job CRUD and job competency replacement in [job.routes.js](../src/modules/jobs/job.routes.js) | Tenant context plus `jobs.read/write` |
| `/api/company/position-assignments` | Correct, cancel, delete and work-department patch in [position-assignment.routes.js](../src/modules/position-assignments/position-assignment.routes.js) | Tenant context plus `position_assignments.write` |
| `/api/companies/:companyId/employees` | Employee list/create and account credential updates in [employee.route.js](../src/modules/employee/employee.route.js) | Tenant gate plus `employees.read/write` |
| `/api/companies/:companyId/competencies` | Competency CRUD in [competency.routes.js](../src/modules/competencies/competency.routes.js) | Tenant gate plus `competencies.read/write` |
| `/api/me/profile/person` | Basic/person, competency, performance, job and position self-service routes in `src/modules/person-profile/*` | Authentication at route; services derive the employee from the authenticated user and scope assignments to that employee |
| `/api/companies/:companyId/departments/*` | Department CRUD, manager and organizational-level operations in [department.routes.js](../src/modules/departments/department.routes.js) | Tenant gate plus service-level department permissions/scopes |
| `/api/companies/:companyId/entity-profiles/*` | Profile create/list/compare, competency lines, submit/reject/apply in [entity-profile.routes.js](../src/modules/entity-profile/entity-profile.routes.js) | Tenant gate; most mutations use goal/profile scope authorization in services. Profile creation is an exception (finding AUTH-01) |
| `/api/companies/:companyId` goal-definition routes | Goal definitions, approval, alignments and operational-goal linking in [goal-definition.routes.js](../src/modules/goal-definitions/goal-definition.routes.js) | Tenant gate plus `assertGoalDefinitionActor` and profile scope checks |
| `/api/companies/:companyId` role routes | Permission catalog and custom role management in [role.routes.js](../src/modules/rbac/role.routes.js) | Tenant gate plus `assertCompanyAdmin`; intentional company-admin-only management API |
| `/api/companies/:companyId` profile-resolution routes | Employee profile resolution and organization comparison in [profile-resolution.routes.js](../src/modules/profile-resolution/profile-resolution.routes.js) | Tenant gate plus service actor authorization (company admin, applicable read permission, or employee self) |
| `/api/companies/:companyId` evaluation routes | Cycle/assignment CRUD, cancellation and profile snapshot in [evaluation.routes.js](../src/modules/evaluations/evaluation.routes.js) | Tenant gate plus evaluation permission and assignment-reader checks in services |
| `/api/companies/:companyId/employee-competencies` | Assessed-competency list, assessment, approve and reject in [employee-competency.routes.js](../src/modules/employee-competencies/employee-competency.routes.js) | Tenant gate plus service-level `employee_competencies.*` / `employees.write` authorization |
| `/api/companies/:companyId` position-job requirements | Link list/create/patch/delete in [position-job-requirement.routes.js](../src/modules/position-job-requirements/position-job-requirement.routes.js) | Tenant gate plus `positions.read/write` in the service |
| `/api/companies/:companyId` employee assignments | Admin position/job assignment list/create/patch/end in [employee-assignment.admin.routes.js](../src/modules/employee-assignments/employee-assignment.admin.routes.js) | Tenant gate plus permission checks in assignment services |
| `/api/companies/:companyId` department competency propagation | Propagation list/create/patch/cancel/preview/position index in [department-competency-propagation.routes.js](../src/modules/competency-propagation/department-competency-propagation.routes.js) | Tenant gate plus explicit propagation read/write permissions |
| `/api/companies/:companyId` effective competencies | Position/employee effective-competency reads in [competency-effective.routes.js](../src/modules/competency-effective/competency-effective.routes.js) | Authentication plus `competency.effective.read` |

The alias `resolveCompanyAdminContext` is deprecated and misleadingly named: it delegates to `resolveCompanyTenantContext`, which resolves one active tenant from a company role or position scope and does **not** itself require `COMPANY_ADMIN`. The linked legacy organization routes then perform their permission check.

## Confirmed implemented capabilities

- Company-scoped records commonly use composite foreign keys, including employee-position assignments, position-job requirements, goal alignments, evaluation records and profile sections. The local database confirmed representative composite foreign keys for employee-position assignments and position-job requirements.
- Company administration is Super Admin-only. Custom role management is Company Admin-only, validates permission codes against the catalog and currently writes role grants with `scope: COMPANY`.
- `COMPANY_ADMIN` receives implicit assignable permissions through `userHasPermission`; domain-specific services add department, position, employee-self and evaluation-assignment scope checks.
- `PositionRelation` traversal for `SUBORDINATES` is implemented in [subordinates-scope.js](../src/modules/positions/subordinates-scope.js) and is used by goal-definition authorization for position profiles. It is not a generic scope engine for every API.
- Entity profiles are versioned and have effective dates. Application supersedes the former active profile and competency lines in a transaction. Goal definitions have draft/edit/approve guards.
- Competency resolution merges direct and department-propagated contributions by `MAX_LEVEL`, sorts deterministically and returns contribution provenance. Explicit competency override/exclusion is not implemented.
- Goal alignment is represented by explicit edges. Department/position hierarchy is not automatically used as goal inheritance.
- Evaluation snapshot capture locks the assignment row, resolves within a transaction, stores a schema-versioned JSON snapshot and permits controlled `force` replacement with an audit event. The stored JSON is independent of later ordinary profile/goal edits; a forced replacement intentionally replaces it.
- Position/job assignment creation and updates use transactions and employee/position row locks in the admin services. Evaluation cycle/assignment patch and cancel operations have lifecycle checks. Goal-alignment cycle prevention exists in the standalone script and was present in the local database.
- Company deactivation is a status change, not physical deletion. Position/job delete services reject rows with counted dependencies; restrictive foreign keys provide additional protection.

## Findings

Each finding separates confirmed behavior from policy decisions. “Schema change” means a Prisma migration or equivalent database DDL, not necessarily a new model.

### Authorization

#### AUTH-01 — Entity-profile creation checks tenant membership but not write authorization

- **Severity:** MEDIUM — confirmed authorization gap.
- **Evidence:** `POST /entity-profiles` uses `fastify.authenticate` and `requireGoalDefinitionTenantGate` in [entity-profile.routes.js](../src/modules/entity-profile/entity-profile.routes.js). That gate accepts any company role or position scope in [goal-definition.authorization.js](../src/modules/goal-definitions/goal-definition.authorization.js) (`assertTenantCompanyGate`). The controller calls `createDraftEntityProfile` in [entity-profile.controller.js](../src/modules/entity-profile/entity-profile.controller.js); [entity-profile.service.js](../src/modules/entity-profile/entity-profile.service.js) validates owner shape and creates the profile/sections but does not call `assertGoalDefinitionActor` or another write authorization helper.
- **Impact:** A tenant member without write permission/scope can create persistent DRAFT profiles for scopes they otherwise cannot mutate or activate. This is not a confirmed cross-company access path; owner/company relations constrain references.
- **Recommended solution:** Authorize creation against the requested scope and owner before insertion, using the same domain policy as later profile writes. Reject unauthorized requests before creating rows.
- **Schema change:** No.
- **Regression tests:** Tenant member with membership only is denied for company, department, position, job and employee scopes; scoped writer can create only in the authorized scope; cross-company owner IDs remain rejected.

#### AUTH-02 — Competency-level APIs remain Company-Admin-only

- **Severity:** LOW — confirmed compatibility gap / policy decision, not an unauthorized-access defect.
- **Evidence:** All four routes in [competencyLevel.routes.js](../src/modules/competency-levels/competencyLevel.routes.js) use `resolveCompetencyCompany` from [competencyLevelCompany.js](../src/modules/competency-levels/competencyLevelCompany.js), which queries for an active `COMPANY_ADMIN` assignment. They do not use `competencies.read/write`, unlike the parent competency routes in [competency.routes.js](../src/modules/competencies/competency.routes.js). The API user guide documents this admin-only behavior.
- **Impact:** Custom roles granted `competencies.read/write` cannot manage competency levels. This is a restriction; no privilege escalation was confirmed.
- **Recommended solution:** Decide whether level management is intentionally Company-Admin-only. If it should follow competency permissions, derive tenant from the competency and call the shared organization-authorization helper for read/write.
- **Schema change:** No.
- **Regression tests:** If opened to custom roles, test permitted read/write, denied ungranted role, inactive company and foreign competency ID.

#### AUTH-03 — A retained position scope can pass the tenant gate for an inactive company

- **Severity:** LOW — confirmed inactive-tenant access concern; not a cross-tenant bypass.
- **Evidence:** `assertTenantCompanyGate` filters role assignments through `company.isActive`, but its `userPositionScope.findFirst` checks only `userId` and `companyId` in [goal-definition.authorization.js](../src/modules/goal-definitions/goal-definition.authorization.js).
- **Impact:** If company deactivation leaves position scopes in place, an API relying on scope authorization may pass the initial tenant gate. Downstream routes vary in whether they independently check active company state.
- **Recommended solution:** Apply the active-company predicate consistently to the scope branch, or explicitly document and test that scopes remain effective after deactivation.
- **Schema change:** No.
- **Regression tests:** A user with only a retained `UserPositionScope` is denied in an inactive company; active-company scoped access continues to work.

#### AUTH-04 — `PositionPermission` is stored but is not an authorization input

- **Severity:** LOW — confirmed unimplemented capability / policy decision.
- **Evidence:** `PositionPermission` exists in [schema.prisma](../prisma/schema.prisma). The only application reference found is the `positionPermissions` dependency count used to block deletion in [position.service.js](../src/modules/positions/position.service.js); no authorization helper reads grants from it. Existing docs identify the decision as open, and the API guide notes no API/UI for it.
- **Impact:** Assigning a permission to a position has no effect on access. Position access currently comes from `UserPositionScope`, role grants and domain authorization.
- **Recommended solution:** Decide whether position grants are a real authorization requirement. If not, mark the model deprecated and plan removal only if there are no consumers/data. If yes, specify precedence, target actions, effective-date semantics and tenant scope before adding it to a shared policy evaluator.
- **Schema change:** None for an implementation using existing data; schema removal/addition only after the product decision.
- **Regression tests:** If implemented, allow/deny by position grant, tenant boundaries, revocation and interaction with role/scope grants.

#### AUTH-05 — Permission grant scope is currently not evaluated

- **Severity:** LOW — conditional design gap, not a currently reachable API bypass through role management.
- **Evidence:** `RolePermission.scope` supports `GLOBAL`, `COMPANY`, `DEPARTMENT`, `OWN` and `ASSIGNED` in [schema.prisma](../prisma/schema.prisma). `userHasPermission` in [rbac.service.js](../src/modules/rbac/rbac.service.js) filters by permission code and company role but does not constrain `RolePermission.scope`. The public role service currently creates/replaces grants with `scope: COMPANY` in [role.service.js](../src/modules/rbac/role.service.js); no API for narrower grants was found.
- **Impact:** If narrower-scope rows are introduced by direct SQL or future code, they will be treated as company-wide grants. The present role-management API does not expose that state.
- **Recommended solution:** Either define and enforce the supported scope semantics before exposing narrower values, or explicitly constrain/document role grants as company-wide and avoid implying per-grant scope enforcement.
- **Schema change:** No, unless the eventual scope policy requires new data fields.
- **Regression tests:** Insert a non-COMPANY test grant and verify that it cannot authorize a broader target unless that is the explicitly defined policy.

#### AUTH-06 — No confirmed cross-company IDOR in reviewed route/service paths

- **Severity:** Informational, not a defect finding.
- **Evidence:** Company-scoped service queries generally include `companyId`; composite foreign keys protect many owner relationships; existing tests include cross-company denial cases for profile resolution and position/job requirements. The database audit still found missing custom triggers for some DB-level tenant rules (DB-01/DB-03), so this is not a claim that every direct database write is tenant-safe.
- **Recommended solution:** Preserve current tenant predicates and add a route-level cross-company matrix for every API family. Fix AUTH-01 and AUTH-03 as specified above.
- **Schema change:** As separately listed in DB findings.
- **Regression tests:** Cross-company read/write denial for every route family, including position/job level APIs and assignments.

### Temporal integrity, profile resolution and snapshots

#### TEMP-01 — Ended assignments disappear from historical profile resolution

- **Severity:** HIGH — confirmed historical-resolution defect.
- **Evidence:** `resolvePrimaryPositionAssignment` and `resolvePrimaryJobAssignment` in [assignment-resolution.js](../src/modules/profile-resolution/assignment-resolution.js) query only `status: ACTIVE` and then apply `startDate/endDate` filtering. Position assignment end operations set status to `ENDED`; job end/change operations set status to `INACTIVE` while retaining `endDate` in [admin-position-assignment.service.js](../src/modules/employee-assignments/admin-position-assignment.service.js), [admin-job-assignment.service.js](../src/modules/employee-assignments/admin-job-assignment.service.js) and person-profile assignment services. The temporal date helper cannot restore rows excluded by the status predicate.
- **Impact:** Once an assignment is ended, resolving an `asOfDate` inside that past assignment can incorrectly return no primary position/job. This affects profile resolution and can freeze an incorrect evaluation snapshot.
- **Recommended solution:** Select non-deleted/non-cancelled historical rows whose date interval contains `asOfDate`, and distinguish suspended, cancelled, ended and inactive semantics explicitly. Do not equate current status with historical validity.
- **Schema change:** No new fields appear necessary; existing status and start/end fields are available.
- **Regression tests:** For both assignment types, resolve dates before, on and after the end date after the row has been ended; verify cancelled/deleted assignments remain excluded.

#### TEMP-02 — Competency resolution is not bound to the profile version effective at `asOfDate`

- **Severity:** HIGH — confirmed historical-resolution defect.
- **Evidence:** Profile versions are selected by `loadProfilesEffectiveOnDate` / `selectEntityProfileForAsOfDate` in [profile-resolution.shared.js](../src/modules/profile-resolution/profile-resolution.shared.js) and [entity-profile-effective.js](../src/modules/profile-resolution/entity-profile-effective.js). However, `loadDirectContributions` in [competency-effective-resolution.service.js](../src/modules/competency-effective/competency-effective-resolution.service.js) loads active owner lines without restricting them to the selected profile IDs or profile effective dates. `effectiveCompetencyLineWhere` in [competency-profile.service.js](../src/modules/entity-profile/competency-profile.service.js) requires line status `ACTIVE` and profile status `ACTIVE`. Applying a new version supersedes old active lines and profiles in `applyCompetencyProfileTx`.
- **Impact:** A superseded profile's competency lines disappear from past resolutions, while a future-effective active version can be included before its effective date. Propagated contributions use the same active-line filter, so date-effective propagation does not restore superseded source lines.
- **Recommended solution:** Resolve each owner’s profile at `asOfDate`, load competency lines for that selected profile version, and retain the correct historical line set independent of its current lifecycle label. Apply the same rule to propagation source profiles.
- **Schema change:** No new model appears necessary; existing profile versions/effective dates and superseded rows are sufficient if line rows are retained.
- **Regression tests:** Historical resolution before/after profile activation and supersession for each owner scope; include direct and propagated lines; capture a snapshot at a historical date and assert the selected version and lines.

#### TEMP-03 — `PositionJobRequirement` is timeless and its API hard-deletes it

- **Severity:** HIGH — confirmed gap against historical reconstruction; exact business validity policy remains a design decision.
- **Evidence:** `PositionJobRequirement` in [schema.prisma](../prisma/schema.prisma) has a unique position/job pair but no validity dates or lifecycle status. `resolveEmployeeProfile` in [profile-resolution.service.js](../src/modules/profile-resolution/profile-resolution.service.js) tests whether the pair exists at request time, regardless of `asOfDate`. `deletePositionJobRequirement` in [position-job-requirement.service.js](../src/modules/position-job-requirements/position-job-requirement.service.js) physically deletes the row. The assignment/snapshot model otherwise uses dated assignments and a supplied `asOfDate`.
- **Impact:** Adding a link later can make an earlier resolution appear valid; deleting a link can make it appear invalid. Historical snapshots already captured remain JSON-frozen, but a new snapshot/re-resolution for the same past date cannot reconstruct old link validity.
- **Recommended solution:** Decide the validity point (link start/end date and whether snapshot uses cycle date or explicit `asOfDate`), then retain dated link versions and resolve the link as of that date. Replace hard delete with end/cancel semantics where historical reconstruction is required.
- **Schema change:** Yes, if link history is required; add effective dates/status and suitable constraints through a migration.
- **Regression tests:** Resolve before/on/after link validity changes; verify deletion/end does not change an already stored snapshot and that re-resolution for old dates remains stable.

#### TEMP-04 — Primary-link changes are not atomic and the P–J relationship has no primary uniqueness guard

- **Severity:** MEDIUM — confirmed mutation-integrity risk.
- **Evidence:** `createPositionJobRequirement` and `updatePositionJobRequirement` in [position-job-requirement.service.js](../src/modules/position-job-requirements/position-job-requirement.service.js) clear another `isPrimary` row before writing the new row, but those operations are not enclosed in a transaction. The schema has unique `(positionId, jobId)` only; no partial unique constraint for one primary link per position was found in the current migrations or local database.
- **Impact:** If the subsequent write fails, the former primary may already have been cleared. Concurrent writes can also leave multiple primary links.
- **Recommended solution:** Make primary replacement one transaction and enforce the chosen “at most one primary per position” invariant in PostgreSQL.
- **Schema change:** A unique partial index/migration is required if the invariant is intended.
- **Regression tests:** Failed duplicate create/patch preserves previous primary; concurrent primary assignments leave at most one primary.

#### TEMP-05 — Goal alignment expansion is explicit, one-hop, and not historically dated

- **Severity:** MEDIUM — confirmed time-stability limitation; direction/temporal semantics are product decisions.
- **Evidence:** `expandGoalsWithAlignments` in [profile-resolution.service.js](../src/modules/profile-resolution/profile-resolution.service.js) loads any edges touching the base set and adds active linked definitions one hop in either direction. It checks linked definition status and profile status but not the linked profile’s effective dates/activation at `asOfDate`; `GoalAlignment` has no validity/status fields. No recursive traversal is performed.
- **Impact:** A later-created alignment or a linked goal from a profile not effective on the requested date can appear in a historical result. Deleting an alignment also removes it from future re-resolution of old dates.
- **Recommended solution:** Keep hierarchy inheritance out of this behavior. Define whether alignments are one-hop and bidirectional for resolution. If historical reconstruction is required, apply profile effective-date checks and decide whether alignment edges need validity dates or immutable history.
- **Schema change:** Only if goal-alignment history/effective dates are a product requirement.
- **Regression tests:** Explicit alignment includes only the intended direction/depth; historical result before and after the alignment/profile effective date; re-resolution after deletion.

#### TEMP-06 — Snapshot persistence is strong, but snapshots can preserve faulty resolution

- **Severity:** MEDIUM — risk arising from TEMP-01/02/03 rather than a failure of snapshot immutability itself.
- **Evidence:** `captureAssignmentProfileSnapshot` in [evaluation-profile-snapshot.service.js](../src/modules/evaluations/evaluation-profile-snapshot.service.js) locks the assignment with `FOR UPDATE`, validates `asOfDate` against the cycle, resolves and writes in a transaction, and only replaces an existing snapshot under explicit `force` rules. Forced replacement records an audit event.
- **Impact:** Ordinary source edits do not mutate a stored snapshot, but the resolver defects above can freeze an incorrect historical assignment/profile/link view. Forced replacement stores only metadata about the prior snapshot in AuditLog, not a full prior snapshot version.
- **Recommended solution:** Fix date-based source selection before relying on historical snapshots. Decide whether forced replacements require full prior payload retention or the existing audit metadata is enough.
- **Schema change:** No for current snapshot behavior; yes only if append-only snapshot versions are required.
- **Regression tests:** Source mutation leaves captured JSON unchanged; `force` rules and audit; historical assignment/profile/link resolution before snapshot; concurrent capture test must actually issue competing captures.

### Competency and goal resolution

#### COMP-01 — `includeFuturePositions` is stored but ignored during resolution

- **Severity:** MEDIUM — confirmed behavior/configuration mismatch.
- **Evidence:** The field is accepted and stored by [department-competency-propagation.service.js](../src/modules/competency-propagation/department-competency-propagation.service.js) and documented in [PD_INH_1_COMPETENCY_PROPAGATION.md](./PD_INH_1_COMPETENCY_PROPAGATION.md). `positionMatchesPropagation` and `listPositionIdsForPropagationScope` in [competency-effective-resolution.service.js](../src/modules/competency-effective/competency-effective-resolution.service.js) dynamically match current/future positions for direct/subtree scope without consulting `includeFuturePositions`.
- **Impact:** Setting the flag to `false` does not prevent later-created positions from receiving propagated competency contributions.
- **Recommended solution:** Enforce the documented behavior by defining what counts as a future position (e.g. creation/effective date) and applying that rule in resolution, or remove/deprecate the flag if all matching positions are intentionally dynamic.
- **Schema change:** Likely no new model; a creation/effective date may be needed if the existing Position fields cannot distinguish future positions.
- **Regression tests:** For direct and subtree propagation, compare a position created after the propagation with `includeFuturePositions` true and false; verify selected-position scope remains static.

#### COMP-02 — Merge provenance lists all contributions but does not identify the winning contribution

- **Severity:** LOW — confirmed output ambiguity.
- **Evidence:** `mergeCompetencyContributions` in [competency-merge.js](../src/modules/competency-effective/competency-merge.js) chooses `finalLevelId` from the maximum rank but chooses `data.source`, `scope`, owner/profile and importance/weight from `contributions[0]`, sorted by line ID. Provenance lists contributors and final rank but does not mark which line supplied the winning level.
- **Impact:** Consumers can associate the final level with metadata from a different contribution.
- **Recommended solution:** Either explicitly define those top-level fields as representative metadata, or record the winning contribution and derive top-level provenance from it.
- **Schema change:** No.
- **Regression tests:** Lowest-line-ID contribution is not the max-level contribution; assert winner and provenance remain consistent.

#### COMP-03 — Competency override/exclusion is not implemented

- **Severity:** MEDIUM — confirmed missing capability, not a defect in the current documented `MAX_LEVEL` behavior.
- **Evidence:** `mergeCompetencyContributions` only deduplicates by competency and applies `MAX_LEVEL`. The PD-INH documents state that no explicit override/exclusion exists. `PersonCompetency` represents assessed/current employee competency, not an expected-competency override.
- **Impact:** No source can explicitly lower an inherited level or suppress a competency while preserving its underlying company/department/job/position contributions.
- **Recommended solution:** Before implementation, define `SET_LEVEL` versus `EXCLUDE`, target scope/owner, priority against direct/inherited/propagated inputs, tie/conflict policy, effective dates, permission and reason requirements. Preserve suppressed contributions in provenance. Do not overload `PersonCompetency`.
- **Schema change:** Likely yes for a durable, dated override with actor/reason; do not add a model until these business rules are approved.
- **Regression tests:** Lower-level override against higher inherited level; exclusion with multiple sources; override expiry; propagation interaction; provenance shows both original and overriding contributions.

#### GOAL-01 — Alignment is not implicit organizational inheritance

- **Severity:** Informational — confirmed current behavior.
- **Evidence:** `buildOwnerDescriptors` in [profile-resolution.shared.js](../src/modules/profile-resolution/profile-resolution.shared.js) resolves company, work department, position, job and employee owners. It does not traverse department or position hierarchy for goals. Only explicit `GoalAlignment` edges are expanded in [profile-resolution.service.js](../src/modules/profile-resolution/profile-resolution.service.js).
- **Impact:** Department ancestry or position reporting lines do not automatically add goals. This is consistent with the stated “explicit links only” model.
- **Recommended solution:** Keep the distinction explicit in API documentation and tests; do not add automatic hierarchy inheritance without a separate product decision.
- **Schema change:** No.
- **Regression tests:** Parent department/manager hierarchy alone yields no extra goal; an explicit alignment yields only the documented aligned result.

### Database integrity

#### DB-01 — The standalone integrity bundle is not part of the complete migration path

- **Severity:** HIGH — confirmed deployment-path and local-database gap.
- **Evidence:** [database_constraints.sql](../database_constraints.sql) says its executable copy is `prisma/migrations/20261123150000_init/migration.sql`, but that directory is absent; the actual init is `20261201155422_init`. CI in `.github/workflows/matrix-e2e.yml` runs `prisma migrate deploy` plus [apply-goal-alignment-db-constraints.js](../scripts/apply-goal-alignment-db-constraints.js), whose embedded SQL creates only the goal-alignment lock/function, trigger and self-edge check. No complete installer for the remaining bundle was found.
- **Local database evidence:** Prisma reported all 12 migrations up to date. PostgreSQL catalog inspection nevertheless found zero exclusions and only one non-internal public trigger (`goal_alignments_prevent_cycle`). The date/overlap constraints and most triggers defined in the bundle were absent. Five CHECK constraints were present, including selected Phase 2 and goal-alignment checks. Thus “Prisma schema up to date” is not equivalent to “all business constraints installed.”
- **Impact:** Invalid date ranges, overlapping assignments/relations, capacity violations, history mutation and missing required history can bypass application validation via direct SQL and can remain vulnerable to concurrent writes when no DB rule exists.
- **Recommended solution:** Move required rules into versioned Prisma SQL migrations or make a complete, idempotent, definition-verifying SQL application step part of local/CI/deployment bootstrap. Do not silently assume the whole standalone file has run. Retain preflight checks and compare expected catalog definitions.
- **Schema change:** Yes, migration/DDL changes are needed; Prisma model fields may not need to change for SQL-only constraints.
- **Regression tests:** On a fresh local PostgreSQL instance, assert every required function/trigger/check/exclusion/index definition; attempt invalid date, overlapping primary assignment, capacity overflow, cycle and history/audit mutation writes and require rejection.

#### DB-02 — Tenant-safe FKs exist, but competency profile FKs do not pin profile owner/scope

- **Severity:** MEDIUM — confirmed database-integrity gap for direct/future writes.
- **Evidence:** Junction models such as `JobCompetency`, `PositionCompetency` and `DepartmentCompetency` carry `(owner_id, company_id)` and `(profile_id, company_id)` foreign keys in [schema.prisma](../prisma/schema.prisma). These ensure same-company references but do not require the profile’s scope and owner ID to match the junction owner. Current services choose the delegate from the profile scope, but a same-company mismatched owner/profile row can satisfy the shown FK shape.
- **Impact:** Direct SQL or a future bypass path can associate a valid profile with a different same-company job/position/department while retaining tenant integrity.
- **Recommended solution:** Enforce owner/scope parity in the database with a narrowly scoped trigger or additional composite keys where practical; keep service validation as an API layer, not the sole invariant.
- **Schema change:** Database DDL/migration required; no new business model.
- **Regression tests:** Database insert/update with same-company but mismatched scope/owner is rejected for each junction type; correct owner/profile pairs continue to work.

#### DB-03 — Role assignment tenant rules have functions but are not attached as active triggers locally

- **Severity:** MEDIUM — confirmed DB-level gap; API path is separately validated.
- **Evidence:** `assert_role_assignment` and `enforce_role_company_change` functions are defined in migration `20261203180000_rbac_permissions_hr_manager`, and similar trigger declarations exist in [database_constraints.sql](../database_constraints.sql). The local `pg_trigger` catalog contained only `goal_alignments_prevent_cycle`; no role-assignment/role-change triggers were installed. `UserCompanyRole` has separate `roleId` and `companyId` FKs, not a composite FK that proves the role’s company matches the assignment company.
- **Impact:** A direct database write can attach a company-owned role to a different company or violate global system-role assignment policy even though current services check role shape.
- **Recommended solution:** Install and verify role-assignment/role-change triggers in a tracked migration or complete integrity bootstrap.
- **Schema change:** DDL migration required; no new model.
- **Regression tests:** PostgreSQL rejects cross-company custom-role assignments, non-Super-Admin global assignments, and invalid role ownership changes.

#### DB-04 — Deletion policy is mixed: APIs protect some history, while link/edge APIs physically delete

- **Severity:** MEDIUM — confirmed behavior; temporal retention requirements vary by entity.
- **Evidence:** Position/job deletion services count dependent assignments, requirements, profiles and permissions and reject deletion; many foreign keys use `RESTRICT`. Entity-profile sections cascade from a physically deleted profile; propagation targets cascade from their propagation. Conversely, position-job requirements and GoalAlignment have DELETE routes that physically remove their rows; propagation cancellation and assignment end/cancel preserve rows.
- **Impact:** Current API blocks most position/job history deletion, but a P–J link or alignment deletion changes later resolution of old `asOfDate` values. Direct profile/propagation deletion can cascade child data where the DB permits it.
- **Recommended solution:** For every relationship, classify hard-delete versus end/cancel based on whether historical reconstruction is required. Keep restrictive/cascade behavior intentional and test it; TEMP-03 covers P–J link dating.
- **Schema change:** Only for entities that require dated/history records; no universal soft-delete model is recommended.
- **Regression tests:** API and direct DB deletion behavior for a position with history, profile sections, propagation targets, GoalAlignment and position-job links.

### Workflow, concurrency and audit

#### WF-01 — Evaluation creation routes accept terminal statuses directly

- **Severity:** MEDIUM — confirmed state-machine bypass.
- **Evidence:** The cycle-create schema in [evaluation.routes.js](../src/modules/evaluations/evaluation.routes.js) permits `DRAFT`, `SCHEDULED`, `ACTIVE`, `COMPLETED` and `CANCELLED`; `createEvaluationCycle` in [evaluation-cycle.service.js](../src/modules/evaluations/evaluation-cycle.service.js) stores the caller-supplied status without applying transition validation. Assignment creation accepts `PENDING`, `IN_PROGRESS`, `SUBMITTED`, `REVIEWED` and `CANCELLED`; `createEvaluationAssignment` stores the caller status without lifecycle validation. Patch/cancel validators otherwise restrict transitions.
- **Impact:** A caller with write permission can create completed/cancelled cycles or submitted/reviewed/cancelled assignments without going through their transition/cancel path; creation also lacks the transition-specific audit record.
- **Recommended solution:** Define allowed initial statuses and validate them in the service, not only the route schema. Normally create a cycle in DRAFT (or an explicitly approved open state) and an assignment in PENDING; reserve terminal states for transitions.
- **Schema change:** No, unless a database-level state transition trigger is chosen.
- **Regression tests:** Reject terminal create payloads; permit defined initial states; ensure lifecycle transitions and their audit records remain valid.

#### WF-02 — Goal-definition content can race with approval

- **Severity:** MEDIUM — confirmed concurrency window.
- **Evidence:** `updateGoalDefinition` and `approveGoalDefinition` in [goal-definition.service.js](../src/modules/goal-definitions/goal-definition.service.js) load/check status, then issue updates by ID without a row lock or expected-status predicate. The status check and mutation are not one compare-and-set operation.
- **Impact:** A patch that observed DRAFT can update content after another request has approved the definition, changing active content without another approval.
- **Recommended solution:** Use a transaction with row lock or conditional update constrained to editable status; if status changed, return 409.
- **Schema change:** No.
- **Regression tests:** Concurrent patch versus approval using two PostgreSQL clients; exactly one valid transition wins and active content is immutable afterward.

#### WF-03 — EmployeeCompetency “reject” leaves the item pending

- **Severity:** MEDIUM — confirmed incomplete workflow; rejection-state semantics are a product decision.
- **Evidence:** `rejectEmployeeCompetency` in [employee-competency.service.js](../src/modules/employee-competencies/employee-competency.service.js) records `EMPLOYEE_COMPETENCY_REJECTED` in AuditLog and returns `rejectionRecorded: true`, but does not update the row. `ApprovalStatus` has only PENDING/APPROVED.
- **Impact:** A rejected item remains indistinguishable by its main status from a never-reviewed pending item and remains eligible for later approval. This limitation is documented in the Matrix playbook.
- **Recommended solution:** Decide whether “reject” is intentionally an audit-only return-to-pending event or a terminal/revisable state. If it is a real state, add an explicit state and permitted transitions; if return-to-pending is intended, rename/describe the operation accordingly and expose rejection history consistently.
- **Schema change:** Only if the approved workflow requires a persisted rejection state/metadata.
- **Regression tests:** After rejection, verify the documented status, eligibility for reassessment/reapproval, reason visibility and audit actor.

#### WF-04 — Audit logging is partial for important mutations

- **Severity:** MEDIUM — confirmed traceability gap.
- **Evidence:** Audit writes exist for company operations, position assignment operations, admin assignment changes, evaluation cycle patch/cancel, evaluation assignment patch/cancel, forced snapshot replacement, propagation cancellation and EmployeeCompetency rejection. No corresponding `AuditLog.create` was found for entity-profile create/submit/reject/apply, goal-definition create/update/delete/approve, GoalAlignment create/delete, competency-line replacement, competency-profile apply, position/job/department structure CRUD, P–J requirement create/patch/delete, role/permission changes, EmployeeCompetency assessment/approval, propagation create/patch, evaluation cycle/assignment creation or initial snapshot capture.
- **Impact:** Important changes cannot consistently answer who changed what/when/in which company. For actions that have no audit row, support and investigations cannot reconstruct the operation.
- **Recommended solution:** Define an audit event matrix and add writes in the same transaction as each mutation. Include actor, company, entity/action, timestamp, old/new values and request metadata where available. Do not log secrets or full sensitive profile contents by default.
- **Schema change:** Existing `AuditLog` appears sufficient for event coverage; change schema only if the approved audit retention/content requirement exceeds its current fields.
- **Regression tests:** For each mutation family, verify exactly one audit row with correct actor/company/entity and meaningful old/new values; rollback must also roll back the audit entry.

#### WF-05 — AI and generic workflow lifecycles are not complete HTTP workflows

- **Severity:** LOW — incomplete implementation, not a defect in the manual matrix flow.
- **Evidence:** `createAiRun` in [entity-profile.service.js](../src/modules/entity-profile/entity-profile.service.js) persists PENDING runs, and competency application can consume an already APPROVED run. No AI route, worker/provider integration or general Workflow route/service was registered in [app.js](../src/app.js); workflow tables/enums exist in the schema but no application lifecycle consumer was found.
- **Impact:** The `AiRun` status enum and generic workflow models should not be treated as operational workflows exposed by the current API. The manual ADMIN-based matrix path is separate and supported.
- **Recommended solution:** Keep AI/workflow explicitly out of the current contract until a product requirement defines worker, approval, retry, failure and audit transitions.
- **Schema change:** None recommended without that requirement.
- **Regression tests:** If implemented later, test each transition, actor, idempotency, retry and audit path. No new feature is recommended by this audit.

#### WF-06 — Audit/history immutability triggers are absent from the local database

- **Severity:** HIGH — confirmed local integrity gap, related to DB-01.
- **Evidence:** `database_constraints.sql` defines append-only triggers for audit/history tables and required history snapshots for competency changes. The local database had only the goal-alignment trigger; the corresponding history/audit triggers were absent. Service code writes audit/history records in selected paths, but that does not prevent direct updates/deletes or ensure every level change has history.
- **Impact:** Audit and competency history can be altered or omitted by direct SQL and by future write paths.
- **Recommended solution:** Install the intended immutable-history and required-history triggers via tracked migrations/bootstrap, after checking data compatibility.
- **Schema change:** DDL migration required; no new model by default.
- **Regression tests:** Direct UPDATE/DELETE/TRUNCATE against append-only tables rejected; competency level change without history rejected; service update with history succeeds atomically.

## Missing tests and coverage gaps

- **Historical assignments:** No test ends an assignment and then resolves a date inside its prior interval. Existing after-end assertions only verify the post-end result.
- **Historical competency versions:** Profile-selection tests do not assert that historical direct and propagated competency lines come from the selected superseded version.
- **P–J history:** No dated link lifecycle or historical link-resolution test exists because the model has no dated link fields.
- **Propagation:** Tests cover merge, basic scope matching and date range helper behavior, but not `includeFuturePositions: false`, multiple versions of source competency lines, or end-to-end historical propagation.
- **Alignment:** Service tests detect graph cycles, but no historical effective-profile/edge expansion tests exist. The local goal-alignment trigger is covered by DB tests, but those tests were skipped in the test run.
- **Snapshot concurrency test is not a concurrency test:** [evaluation-snapshot.db.test.js](../tests/evaluation-snapshot.db.test.js) names a test “concurrent snapshot capture serializes on assignment row” but only checks that PostgreSQL has the built-in `pg_advisory_xact_lock` function; it does not start competing snapshot captures. The service’s actual serialization is a row lock.
- **Five-level E2E is partial:** [matrix-e2e.db.test.js](../tests/matrix-e2e.db.test.js) creates five profile scopes, but adds goals only at company/department and competency lines only at job scope. Its title/report should not be read as proof of all five goal/competency scopes. It was also skipped in the current test invocation.
- **Tenant matrix:** Add systematic allow/deny tests per route family for company roles, custom permission roles, position scopes and cross-company IDs. Existing cross-tenant coverage is concentrated in selected profile/evaluation/catalog routes.
- **Database rule tests:** Current DB tests check selected profile/alignment/index objects; they do not assert the complete `database_constraints.sql` catalog or test all exclusion, capacity, role-tenant, append-only and history-required behavior.
- **Override:** No override tests exist because override behavior is not implemented.

## Documentation inconsistencies

1. [database_constraints.sql](../database_constraints.sql) refers to an absent `20261123150000_init` migration and instructs not to rerun the standalone file. Current migrations start at `20261201155422_init`; the complete standalone bundle is not installed by Prisma deploy.
2. [POST_PHASE_7_1_ARCHITECTURE_AUDIT.md](./POST_PHASE_7_1_ARCHITECTURE_AUDIT.md) says `SUBORDINATES` and EmployeeCompetency workflow are not implemented. Current source includes subordinate checks in goal authorization and EmployeeCompetency list/assess/approve/reject routes/services; the later Phase 7.2 report is closer to current implementation.
3. [PD_INH_1_COMPETENCY_PROPAGATION.md](./PD_INH_1_COMPETENCY_PROPAGATION.md) says `includeFuturePositions` controls later matching positions, but the resolver ignores that field.
4. [PHASE_8_3_MATRIX_E2E_VALIDATION.md](./PHASE_8_3_MATRIX_E2E_VALIDATION.md) and [MATRIX_COMPLETION_PLAYBOOK.md](./MATRIX_COMPLETION_PLAYBOOK.md) describe broad five-level validation. The current DB E2E test creates five profile scopes but does not populate/verify goals and competencies at all five scopes; its database run was skipped in this audit.
5. [BUSINESS_RULES_PHASE1.md](./BUSINESS_RULES_PHASE1.md) contains Phase 1-era statements that are no longer current (for example, absence of `workDepartmentId` and later profile/goal models). It should be clearly treated as a historical baseline or updated where it is still presented as an implementation reference.
6. API documentation has role claims that differ from current route code: some `/api/company/*` organization routes accept catalog permissions via `resolveCompanyTenantContext` plus `requireOrganizationPermission`, while competency levels and role management remain Company-Admin-only. Audit the user guide and Matrix playbook against route source before claiming all those routes are admin-only.
7. Phase reports contain historical test totals and “open” items that later phases close. They should remain dated snapshots; add a short status/current-source pointer rather than treating every earlier open issue as current.

## Recommended next implementation tasks

1. Close AUTH-01 and AUTH-03; decide competency-level policy and whether `PositionPermission` / non-company `RolePermission.scope` are current requirements.
2. Put all required SQL-only integrity rules on a tracked deploy path and validate the actual local catalog (DB-01/03, WF-06).
3. Correct historical assignment and competency profile resolution, then define and migrate dated P–J links (TEMP-01/02/03).
4. Make P–J primary mutations atomic and enforce the chosen database uniqueness rule (TEMP-04).
5. Define alignment temporal/directional semantics and competency override policy before adding fields/models (TEMP-05, COMP-03).
6. Close workflow creation bypasses, approval/reassessment races and audit coverage (WF-01/02/04); decide EmployeeCompetency rejection semantics (WF-03).
7. Add the missing database, historical-resolution and full five-level end-to-end tests, then synchronize docs and replace outdated “current status” claims.

The dependency-ordered implementation plan is in [PHASE_9_REMEDIATION_ROADMAP.md](./PHASE_9_REMEDIATION_ROADMAP.md).
