# Phase B — Snapshot employee assignments

## Capture (from-live)

`captureLiveEmployeeAssignmentsSnapshot` loads all `employee_position_assignments` with `deletedAt IS NULL` and all `employee_job_assignments` for the company. Denormalizes employee name/code; maps Live `positionId`/`jobId`/`workDepartmentId` to `*EntityId` fields; sets `provenance: LIVE_CAPTURE` and `sourceLiveAssignmentId`.

Merged into `captureLiveOrgStructureSnapshot` payload → `persistOrgStructureSnapshot` inserts into `org_structure_version_employee_*` tables with **new UUID row ids**.

`createOrgStructureVersionFromLive` sets `liveCaptureCompletedAt` on the version header.

## Copy (from-base)

`getOrgStructureVersionContent` includes `employeePositionAssignments` / `employeeJobAssignments`. `createOrgStructureVersionFromBase` passes `assignmentSnapshotRowsForPersist` with `provenance: BASE_COPY` and new row ids on persist (base version unchanged).

## Draft CRUD

Service: `org-structure-version-draft-assignments.service.js`. Writes only snapshot tables; employee master read from Live for existence + display name at create time.

Validation: `position-assignment.rules.js` / `job-assignment.rules.js` on snapshot row shapes; entity references must exist in **same version** snapshot positions/jobs/departments.

## APIs

| Method | Path |
|--------|------|
| GET | `…/draft/employees/:employeeId/assignments` |
| POST | `…/draft/employees/:employeeId/placement` |
| POST | `…/draft/employees/:employeeId/position-assignments` |
| PATCH | `…/draft/employee-position-assignments/:assignmentRowId` |
| POST | `…/draft/employee-position-assignments/:assignmentRowId/end` |
| POST | `…/draft/employees/:employeeId/job-assignments` |
| POST | `…/draft/employees/:employeeId/job-assignments/:assignmentRowId/change` |

`GET …/content` and `GET …/draft/content` include assignment arrays via extended `loadOrgStructureVersionSnapshotContent`.

## Not in Phase B

- Activate / preflight assignment apply
- Import انتخابی
- Frontend
- Removing position-job-link draft UI/API
- `allocationPercentage`, job `proficiencyLevel` on snapshot rows