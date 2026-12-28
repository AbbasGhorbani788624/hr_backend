# Phase C — Selective Import

## APIs

| Method | Path | Description |
|--------|------|-------------|
| GET | `…/draft/import/sources` | Live + other versions as import sources |
| GET | `…/draft/import/catalog?source=LIVE\|VERSION&sourceVersionId=&captureAsOfDate=` | Selectable entities + dependency hints |
| POST | `…/draft/import/preview` | Dry-run plan, blocking issues, skipped duplicates |
| POST | `…/draft/import` | Apply import to PROPOSED draft |

## Selection body (POST preview/import)

```json
{
  "source": "LIVE",
  "sourceVersionId": null,
  "captureAsOfDate": "2026-12-27",
  "departmentEntityIds": [],
  "jobEntityIds": [],
  "positionEntityIds": [],
  "employeePositionAssignmentIds": [],
  "employeeJobAssignmentIds": [],
  "includeAncestorDepartments": true,
  "includeJobDependencies": true,
  "includePositionRelations": true
}
```

- **LIVE:** structural ids = Live UUIDs; assignment ids = Live assignment id (`sourceLiveAssignmentId`).
- **VERSION:** assignment ids = snapshot assignment row `id` from catalog.

## Dependencies

- Departments: optional ancestor closure; parent must be in draft or import batch.
- Jobs: optional job family/level/parent job closure.
- Positions: `departmentEntityId` must exist in draft or import.
- Assignments: position/job entity must exist in draft or import.
- Position relations: auto-included when both ends available (`includePositionRelations`).

## Dedupe

- Structural: skip if `entityId` already in target version.
- Assignments: skip if same `(employeeId, position/job, startDate)` or same `sourceLiveAssignmentId` (Live trace).

## Independence

- Only `appendOrgStructureSnapshotPartial` on draft tables; no Live/source version writes.
- New snapshot row `id` per inserted line; `entityId` preserved from source (Live/version semantics, same as full capture).
- Assignment `provenance: IMPORT`; Live `sourceLiveAssignmentId` kept when source is LIVE.