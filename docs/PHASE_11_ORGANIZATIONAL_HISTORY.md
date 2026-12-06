# Phase 11 — Organizational History and Auditability

**Status:** Implemented  
**Migration:** `20261205130000_phase11_organization_audit`

---

## Scope decision (three layers)

| Layer | Phase 11 scope | Notes |
|-------|----------------|-------|
| **1. Historical state retrieval** | **Implemented / extended** | `asOfDate` on resolution, assignments, P–J links, entity profiles |
| **2. Human-readable audit history** | **Implemented** | `GET /api/companies/:companyId/audit-logs` |
| **3. Full org-tree reconstruction** | **Not implemented** | Documented as unnecessary — see §Tree decision |

No event sourcing. No duplicate of `AuditLog`.

---

## Coverage matrix (audit)

| Entity / concern | Existing mechanism | Historical state | Audit trail | Gap after Phase 11 |
|------------------|-------------------|------------------|-------------|-------------------|
| Department hierarchy | `Department.parentId` (current) | No time ranges on parent | None dedicated | Dept moves not in AuditLog (product backlog) |
| Position / Job | Status + CRUD | Structure is current | Partial via org APIs | No position CRUD audit (backlog) |
| Employee position assignment | Rows + `startDate`/`endDate`/`status` | **Yes** — Phase 11 resolution fix | `EMPLOYEE_POSITION_*`, legacy position-assignment | — |
| Employee job assignment | Same pattern | **Yes** — INACTIVE included | `EMPLOYEE_JOB_*` | — |
| Position–Job requirement | Phase 10 `validFrom`/`validTo` | **Yes** | **Added** `POSITION_JOB_REQUIREMENT_*` | — |
| EntityProfile | Versions + effective dates | **Yes** (`entity-profile-effective.js`) | Limited (no generic apply audit) | Profile apply/submit audit backlog |
| Goal definitions | Status on definition rows | Via profile version at `asOfDate` | None dedicated | Backlog |
| GoalAlignment | Edge table | Explicit edges only | None | Backlog |
| Competency propagation | Propagation rows + cancel audit | `asOfDate` in resolution | `DEPARTMENT_COMPETENCY_PROPAGATION_CANCELLED` | Create/patch audit backlog |
| Evaluation snapshot | Immutable JSON | Frozen at capture | `EVALUATION_SNAPSHOT_REPLACED` | — |
| workDepartment change | Assignment field | Date on assignment | `POSITION_ASSIGNMENT_WORK_DEPARTMENT_UPDATED` | — |

---

## Event catalog (immutable AuditLog)

Recorded today (non-exhaustive):

| Action | Entity type | Writer |
|--------|-------------|--------|
| `EMPLOYEE_POSITION_ASSIGNMENT_*` | `EMPLOYEE_POSITION_ASSIGNMENT` | Admin assignment services |
| `EMPLOYEE_JOB_ASSIGNMENT_*` | `EMPLOYEE_JOB_ASSIGNMENT` | Admin assignment services |
| `POSITION_ASSIGNMENT_*` | `EMPLOYEE_POSITION_ASSIGNMENT` | Legacy position-assignment |
| `POSITION_JOB_REQUIREMENT_*` | `POSITION_JOB_REQUIREMENT` | Phase 11 position-job service |
| `DEPARTMENT_COMPETENCY_PROPAGATION_CANCELLED` | propagation | propagation service |
| `EVALUATION_*` | evaluation entities | evaluation services |
| `EMPLOYEE_COMPETENCY_REJECTED` | employee competency | employee-competency service |

Each entry: `companyId`, `userId`, `action`, `entityType`, `entityId`, `oldValues`, `newValues`, `createdAt` (recorded date). No sensitive person fields beyond IDs in JSON payloads.

---

## Historical state retrieval (Step 3)

### Assignments (TEMP-01 fix)

`assignment-resolution.js`:

- Loads **ENDED / SUSPENDED** position assignments and **INACTIVE** job assignments when not deleted.
- Filters with existing `isAssignmentActiveOnDate` (inclusive `endDate` for assignments — unchanged policy).

### Position–Job (Phase 10)

- `findPositionJobRequirementOnDate` — exclusive `validTo`.
- List API: default **current** rows only (`includeHistory=true` or `asOfDate` for full/historical).

### Entity profiles & snapshots

- Unchanged: `loadProfilesEffectiveOnDate`, immutable evaluation snapshots.

---

## Audit API (Step 4)

| Method | Path | Permission |
|--------|------|------------|
| GET | `/api/companies/:companyId/audit-logs` | `organization.audit.read` |

**Query:** `entityType`, `entityId`, `actorUserId`, `action`, `fromDate`, `toDate`, `limit`, `cursor`.

**Response:** `description` (human-readable), actor summary, `oldValues` / `newValues`, `recordedAt`.

**Immutability:** No PATCH/DELETE routes; `assertAuditLogImmutable` reserved for future misuse guards.

**Tenant:** `companyId` required; `assertOrganizationPermission` + tenant gate.

---

## Organizational tree reconstruction (Step 5)

**Conclusion:** Full time-travel reconstruction of the entire department/position tree is **not required** for the current product.

Sufficient for HR matrix:

- Assignment intervals + work department on stint
- Department **current** parent (for today’s tree)
- Historical **effective** resolution at `asOfDate` (employee-centric)
- P–J validity at `asOfDate`

A separate proposal would be needed for versioned `Department.parentId` or materialized org-tree events.

---

## Authorization

- New permission: `organization.audit.read` (assignable; `COMPANY_ADMIN` seeded via migration).
- Custom HR roles need explicit grant to read audit.

---

## Tests

| File | Purpose |
|------|---------|
| `tests/assignment-resolution.historical.test.js` | ENDED assignment + past `asOfDate` |
| `tests/audit-log.service.test.js` | Permission, descriptions, tenant filter |

```bash
node --test tests/assignment-resolution.historical.test.js tests/audit-log.service.test.js
npx prisma migrate deploy
node --test tests/*.test.js test/*.test.js
```

---

## Remaining limitations

1. Department / position / goal / competency **structural** changes without dedicated AuditLog writers.
2. EntityProfile submit/apply/supersede not uniformly audited.
3. Assignment `endDate` inclusive vs P–J `validTo` exclusive — intentional dual policy (documented in Phase 10/11).
4. Audit list does not join entity titles (IDs only in payload).
5. No org-tree replay API.

---

*End of Phase 11 document.*