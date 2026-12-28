# Org Structure Versioning — Unified Redesign (Phase A)

**Status:** Architecture audit and proposed design (no product code changes in this phase).  
**Date:** 2026-12-27  
**Policy constraints preserved:** Model A snapshot history, Policy A activation dates, existing workflow states, RBAC, Live/Snapshot independence.

---

## 1. Executive summary

The product goal is a **unified UX** (`/structure` stepper + master-detail) over two **independent contexts**: `LIVE` (operational tables) and `DRAFT` (version snapshot tables). Versions must hold **full structural intent including workforce placement**: employee ↔ position and employee ↔ job assignments, with **position↔job relationships derived from assignments** (same mental model as Live overview), not a separate “position–job requirement” editor in the versioning UI.

**Current reality:** Snapshot stores departments, jobs, positions, relations, and **`OrgStructureVersionPositionJobLink`** rows. It does **not** store employee assignment rows. Capture merges structural + derived position–job links at `captureAsOfDate`. Preflight **reads Live assignments** for consistency checks; **Activate does not apply assignments**—it applies structure + synchronizes `position_job_requirements` from snapshot links. There is **no partial import** API.

**Conclusion:** Delivering the requested product requires **new snapshot assignment models**, **capture/copy/import pipelines**, **draft assignment CRUD**, **activate assignment apply with conflict policy**, and **frontend LIVE/DRAFT adapters** reusing structure UI. Position–job link tab in draft UI should be removed; links become **computed for preview** and **materialized at activate** (via existing `position_job_requirements` + derived logic) without removing the Live table.

---

## 2. Backend audit

### 2.1 `OrgStructureVersion` and content (Prisma)

| Area | Current |
|------|---------|
| Header | `OrgStructureVersion` + `OrgStructureVersionStatusHistory` |
| Structural snapshot children | `OrgStructureVersionOrgLevel`, `Department`, `Position`, `PositionRelation`, `JobFamily`, `JobLevel`, `Job`, **`PositionJobLink`** |
| Employee assignments in snapshot | **None** |
| `OrgStructureVersionSource` | `LIVE_STRUCTURE`, `BASE_VERSION`, `BLANK` — **no `MIXED` / `PARTIAL_IMPORT`** |

`entityId` on snapshot rows typically equals Live id at capture time for from-live; from-blank allocates new UUIDs per draft entity.

### 2.2 Live assignment model

| Model | Purpose |
|-------|---------|
| `EmployeePositionAssignment` | Position stint: `positionId`, `workDepartmentId`, `assignmentType`, `isPrimary`, `startDate`/`endDate`, `status`, soft-delete/cancel |
| `EmployeeJobAssignment` | Job stint: `jobId`, `isPrimary`, `startDate`/`endDate`, `status` |

Position and job assignments are **independent tables**; pairing for org context is resolved in profile/org services. `StructureEmployeePlacementSection` creates/ends/changes both in one user flow.

**Active primary:** `status === ACTIVE`, `isPrimary === true`, `deletedAt == null` (position).

**Derived position↔job:** `listDerivedPositionJobLinks` aggregates overlapping primary position + primary job assignment intervals per employee.

**Structural position↔job:** `PositionJobRequirement` intervals on Live; merged into capture links via `mergeStructuralAndDerivedPositionJobLinks`.

### 2.3 Capture (`live-structure-snapshot.capture.js`)

- As-of views for departments, positions, jobs, primary managerial relations.
- **`positionJobLinks`:** merged structural + derived at `captureAsOfDate`.
- **Does not copy** `EmployeePositionAssignment` / `EmployeeJobAssignment` rows into snapshot tables.

### 2.4 Create version flows

| Method | Service | Copies |
|--------|---------|--------|
| from-live | `createOrgStructureVersionFromLive` | Full capture payload → `persistOrgStructureSnapshot` |
| from-base | `createOrgStructureVersionFromBase` | Full content from base version (same tables) + restore preflight |
| from-blank | `createOrgStructureVersionFromBlank` | Empty structural arrays |

No transactional snapshot isolation beyond DB transaction on create; concurrent Live edits during capture are not version-stamped (same as today).

### 2.5 Draft CRUD (`org-structure-version-draft.*`)

Routes exist for: departments, positions, position-relations, job-families, job-levels, jobs, **position-job-links**.

**No** draft routes for employee assignments.

### 2.6 Preflight / Publish / Activate

**Preflight** (`org-structure-version-publish-preflight.service.js`):

- Validates snapshot structure, codes, facets, cycles, position–job link rules.
- Loads **Live** active primary position/job assignments and reports:
  - Critical if Live assignment references entity not in snapshot / inactive in snapshot / capacity exceeded.
  - Warning if derived Live position–job pairs ∉ snapshot links.
  - Warning if snapshot would change department of position but “assignment untouched”.
- **`assignmentConflicts` in restore-preflight** are separate (restore from base path).

**Activate** (`org-structure-version-apply-snapshot.service.js`):

- Applies org levels, departments, jobs, positions, facets, relations (structural intervals).
- **`applySnapshotPositionJobLinksToLive`** → `position_job_requirements`.
- **Does not** create/end/patch `employee_*_assignments`.

**Implication:** Activating an old version **cannot** restore workforce state from snapshot; it only **constrains** Live via structure + link requirements while Live assignments may disagree (preflight may block or warn).

### 2.7 RBAC

Unchanged: read `departments.read`; create/draft `departments.write`; approve/publish permissions; `workflow-capabilities` endpoint. No assignment-specific version permissions today (inherits write/read via department actor for draft mutations).

### 2.8 PositionJobRequirement usage (do not drop DB)

| Consumer | Role |
|----------|------|
| Live capture / merge | Structural links in snapshot |
| Activate apply | Sync Live `position_job_requirements` from snapshot links |
| Preflight | Compare snapshot links vs derived + Live requirements |
| Profile / employee resolution | `positionJobRequirementStatus` |

**Product removal** = versioning UI + stop **authoring** `OrgStructureVersionPositionJobLink` manually; **keep** table and activate bridge until assignments drive materialization.

---

## 3. Frontend audit

### 3.1 `/structure` (Live, COMPANY_ADMIN)

| Step | Component | API coupling |
|------|-----------|--------------|
| units | `DepartmentsSection` | Live department APIs |
| jobs | `StructureJobsStep` → `JobsManagementSection`, `JobGradesSetupPanel` | Live jobs |
| positions | `PositionsManagementSection` | Live positions |
| assignments | `StructureEmployeePlacementSection` | `/employees/:id/position-assignments`, `job-assignments` |
| overview | `OrgStructureOverviewPanel` | `/org-structure/overview` (derived links at `asOfDate`) |
| versions | Navigates to `/org-structure/versions` | — |

**Reusable patterns:** `StructureFlowStepper`, master-detail tables, modals, catalog fetches (`orgCatalogFetch`), `buildCompanyStructureFlow` / `OrgPlacementFlowCanvas`.

### 3.2 `/org-structure/versions`

| Area | Component | Notes |
|------|-----------|-------|
| Create | `VersionCreateChooserSection` | live / blank only in UI; from-base via restore row |
| Draft edit | `VersionDraftEditorPanel` | **6 tabs** including **position–job** — **conflicts with new product rule** |
| Preview | `VersionDraftStructurePreview` | Uses `mapVersionContentToFlow` + links from snapshot |
| Read-only | `VersionSnapshotReadOnlyView`, compare, workflow | |

**No** stepper parity with `/structure`. **No** assignment step. All draft sections call `orgStructureVersionDraftApi` directly.

### 3.3 Gaps vs product

| Requirement | Status |
|-------------|--------|
| Full capture including assignments | **Missing** (backend + frontend) |
| Copy from base includes assignments | **Missing** |
| Partial / mixed import | **Missing** |
| Draft assignment CRUD | **Missing** |
| Unified stepper + adapters | **Missing** |
| Position–job tab removed | **Present (should remove)** |
| Links from assignments in preview | **Partial** (preview uses snapshot links, not assignments) |
| Activate applies assignments + conflicts | **Missing** |

### 3.4 Proposed frontend architecture

```
StructureEditorShell
  context: LIVE | DRAFT
  props: { companyId, versionId?, versionMeta? }
  StructureFlowStepper (shared)
  steps → injected via StructureEditorContext:
    departmentsPort: StructureDepartmentsPort
    jobsPort: StructureJobsPort
    positionsPort: StructurePositionsPort
    assignmentsPort: StructureAssignmentsPort
    overviewPort: StructureOverviewPort

Ports implement:
  list/create/update/delete/reparent/move
  query keys scoped to context
```

**Phase D approach:**

1. Extract **presentation** from `DepartmentsSection` / jobs / positions into props-driven components (or thin wrappers).
2. Implement `live*Port` (delegate to existing API modules).
3. Implement `draft*Port` (delegate to `orgStructureVersionDraftApi` + new assignment API).
4. `VersionDraftEditorPanel` → `StructureEditorShell` with `DRAFT` + banner (title, status, PROPOSED only).
5. `overview` for DRAFT: build flow from draft content + **derived links from snapshot assignments** (client or `GET draft/overview`).

**Do not** duplicate `StructureEmployeePlacementSection`; refactor `applyPlacementMutations` into shared logic with injected API client.

---

## 4. Proposed data model (Phase B)

### 4.1 New tables (snapshot assignments)

**`OrgStructureVersionEmployeePositionAssignment`**

| Field | Notes |
|-------|-------|
| `id` | UUID row id (new per snapshot line) |
| `versionId`, `companyId` | FK composite |
| `employeeId` | Live employee id (reference only; not FK to mutate Live) |
| `employeeDisplayName`, `employeeCode` | Denormalized at capture/import (minimal identity freeze) |
| `positionEntityId` | Snapshot position entity id |
| `workDepartmentEntityId` | Nullable snapshot department id |
| `assignmentType`, `isPrimary` | Mirror Live enums |
| `startDate`, `endDate` | Date |
| `status` | ACTIVE / ENDED / … as needed for snapshot semantics |
| `sourceLiveAssignmentId` | Nullable; provenance for import/conflict |
| `captureProvenance` | Optional: `LIVE_CAPTURE` \| `BASE_COPY` \| `IMPORT` \| `DRAFT_CREATE` |

**`OrgStructureVersionEmployeeJobAssignment`**

| Field | Notes |
|-------|-------|
| Same pattern | `jobEntityId`, `employeeId`, dates, `isPrimary`, `status`, provenance |

Indexes: `(versionId)`, `(versionId, employeeId)`, `(versionId, positionEntityId)`, `(versionId, jobEntityId)`.

**Uniqueness rules (draft validation):**

- At most one ACTIVE primary position assignment per employee per overlapping interval (mirror Live rules).
- Position capacity vs primary assignees in snapshot.
- `positionEntityId` / `jobEntityId` must exist in same version snapshot.

### 4.2 `OrgStructureVersionPositionJobLink`

**Phase B–C:** Keep table for backward compatibility and activate bridge.

**Phase B:** Stop writing via draft UI; on `draft/content` assembly, optionally **attach computed `derivedPositionJobLinks`** read-only field for UI (or compute client-side).

**Activate:** After applying assignments to Live (new service), run **`listDerivedPositionJobLinks` on effective date** OR derive from applied assignments and sync `position_job_requirements` to match snapshot intent. **Design choice (recommended):**

1. Apply employee assignments from snapshot to Live (with conflict policy).
2. Recompute derived links at activation date.
3. Call existing link sync with **computed set** instead of authored snapshot link rows; deprecate authored rows over time.

Migration path: existing versions keep stored links until re-captured or one-time backfill from assignments if assignments added retroactively.

### 4.3 Version source metadata

Extend `OrgStructureVersionSource` enum:

- `MIXED_IMPORT` (or store in status history metadata JSON: `importSources: [{ kind: 'LIVE', entityTypes, ids }, …]`).

Prefer **metadata on version + status history** over enum explosion.

### 4.4 Capture timestamp for conflict detection

Add to `OrgStructureVersion`:

- `liveCaptureFingerprintAt` (optional `DateTime`) — wall clock when from-live capture committed.
- Or store `captureLiveAssignmentMaxUpdatedAt` aggregated from Live rows at capture.

**Activate preflight:** Compare snapshot assignments to Live assignments for same `employeeId`; if Live changed after capture fingerprint and snapshot differs → **BLOCKING** unless operator uses explicit conflict resolution (future) or re-capture.

---

## 5. Proposed APIs (Phase B–C)

### 5.1 Content shape (extend `GET …/content` and `GET …/draft/content`)

```json
{
  "employeePositionAssignments": [...],
  "employeeJobAssignments": [...],
  "derivedPositionJobLinks": [...]  // optional server-computed, read-only
}
```

Keep `positionJobLinks` in API v1 for compatibility; mark deprecated in OpenAPI/docs.

### 5.2 Draft assignment CRUD

Under `/companies/:companyId/org-structure/versions/:versionId/draft/`:

| Method | Path | Action |
|--------|------|--------|
| GET | `employee-assignments` | List merged view for UI |
| POST | `employees/:employeeId/placement` | Mirror Live placement transaction (position + job) |
| POST | `position-assignments/:snapshotRowId/end` | End stint |
| PATCH | `position-assignments/:snapshotRowId` | Adjust dates/dept |
| POST | `job-assignments/...` | Parallel to Live job change |

Reuse validation from Live assignment services where possible (**copy validators**, separate persistence).

### 5.3 Capture / copy updates

- **from-live:** Persist assignment snapshot rows at `captureAsOfDate` (all primary + relevant history per product rule — default: active primary stints overlapping as-of).
- **from-base:** Copy assignment snapshot tables with **new row ids**, remap `entityId` if base used lineage remap (positions/jobs already copied with same entityIds in current `persistOrgStructureSnapshot`).

### 5.4 Partial import (Phase C) — new endpoint

`POST /org-structure/versions/:versionId/draft/import`

Body example:

```json
{
  "source": "LIVE" | "VERSION",
  "sourceVersionId": "...",
  "selection": {
    "departmentEntityIds": [],
    "jobEntityIds": [],
    "positionEntityIds": [],
    "includeAssignmentIds": []
  },
  "options": { "includeAncestorDepartments": false }
}
```

Server:

1. Validate PROPOSED editable.
2. Load source content (Live as-of **today** or version content).
3. **Dependency closure** optional per flag (warn/block).
4. Map source id → snapshot `entityId` (new UUID for blank-target; dedupe map if already imported).
5. Append rows; return import report `{ added, skippedDuplicates, warnings }`.

No shared PK between Live and snapshot rows except optional `sourceLiveAssignmentId` for traceability.

### 5.5 Overview for draft

`GET …/draft/overview?asOfDate=` — same shape as Live overview but from snapshot + snapshot assignments (derived links).

---

## 6. Activate & conflict policy (Phase E)

### 6.1 Current gap

Activate does not touch assignments; preflight only validates **current Live** assignments against snapshot structure.

### 6.2 Target preflight (with snapshot assignments)

| Check | Severity |
|-------|----------|
| Snapshot assignment references missing position/job/dept | critical |
| Overlapping primary violations inside snapshot | critical |
| Capacity in snapshot | critical |
| Live assignment changed since `captureFingerprint` and differs from snapshot intent | **critical (block)** |
| Live employee terminated / not in company | critical |
| Position/job in snapshot inactive but assignment active | critical |

### 6.3 Target activate (transactional)

Order (proposed):

1. Activation lock (existing).
2. Preflight blocking checks.
3. Apply structure (existing).
4. **Apply assignments** (new `applySnapshotAssignmentsToLive`):
   - For each snapshot employee: end/create position and job stints to match snapshot at **activation date** (Policy A structural date = today).
   - Never delete employees; use end/change APIs pattern.
5. Materialize position–job requirements from derived links post-assignment (replace strict snapshot link table apply).
6. Update pointers + `operationalAppliedAt`.

**No silent overwrite:** If Live has newer assignment and snapshot stale → preflight blocks; user must re-capture or edit draft.

---

## 7. Position–job UX removal (Phase D)

| Action | Detail |
|--------|--------|
| Remove tab | `VersionDraftEditorTabs` / `VersionDraftPositionJobLinksSection` |
| Remove draft API calls | `upsertDraftPositionJobLink` / `delete` from UI |
| Preview / overview | Use `derivePositionJobLinksFromSnapshotAssignments(assignments, asOf)` shared util (port from backend derived logic or API field) |
| Compare | Include assignment collections in compare util (new) |
| PublishPreflightDisplay | Row for assignments; links row becomes “derived from assignments” |

Backend draft routes for position-job-links may remain deprecated until v2.

---

## 8. Migrations (create files; **do not run**)

**Migration 1:** `org_structure_version_employee_position_assignments` + `org_structure_version_employee_job_assignments` tables.

**Migration 2 (optional):** `OrgStructureVersion.live_capture_at` column.

**Migration 3 (optional, later):** Drop or archive `org_structure_version_position_job_links` — **not in initial release**.

**Prisma:** Update `schema.prisma` relations on `OrgStructureVersion`.

**User command (when ready):**

```bash
cd backend && npx prisma migrate deploy
# or: npx prisma migrate dev --name org_structure_version_assignments
```

---

## 9. Risks

| Risk | Mitigation |
|------|------------|
| Large refactor of placement UI | Port-based adapter; incremental step wiring |
| Activate assignment apply breaks evaluations/profile | Reuse Live assignment services; extensive integration tests (write, don’t run per user rule) |
| Partial import graph cycles | Explicit dependency report; optional auto-include ancestors |
| Stale activate overwrites Live | Capture fingerprint + blocking preflight |
| Dual position–job model during transition | Compute links for UI; activate from assignments |

---

## 10. Execution order (Phases B–F)

| Phase | Deliverables |
|-------|----------------|
| **B** | Prisma + migration files; assignment snapshot tables; capture/from-base copy; draft assignment CRUD; extend content DTO; unit tests (unrun) |
| **C** | `draft/import` service + UI wizard; dedupe maps; provenance metadata |
| **D** | `StructureEditorShell`; LIVE/DRAFT ports; replace `VersionDraftEditorPanel`; remove position–job tab; draft overview step |
| **E** | Assignment preflight + `applySnapshotAssignmentsToLive`; link materialization; conflict kinds documented |
| **F** | RBAC pass; docs; final audit checklist |

---

## 11. Phase A checklist

- [x] Backend models and services reviewed
- [x] Assignment gap confirmed (no snapshot assignment tables)
- [x] PositionJobRequirement dependencies mapped
- [x] Frontend components and coupling documented
- [x] Target model and APIs sketched
- [x] Migration approach defined (files pending Phase B)
- [x] No auth/RBAC/login changes proposed
- [x] No DB execution in agent environment

**Next step:** Phase B implementation (schema + backend assignment snapshot + capture).