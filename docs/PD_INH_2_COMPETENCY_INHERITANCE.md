# PD-INH-2 — Hierarchical Competency Inheritance

## Rules at resolution (`asOfDate`)

Effective expectations are built from **contributions** (no junction copy), then merged by `competencyId`:

| Source | How included |
|--------|----------------|
| COMPANY | Active lines on company junction; marked `INHERITED` in contributions |
| DEPARTMENT (work unit profile) | Direct load for `workDepartmentId` |
| DEPARTMENT (propagation) | Lines from `sourceProfileId` when an ACTIVE propagation matches employee primary position |
| POSITION | Direct active lines |
| JOB | Direct active lines |
| EMPLOYEE | Direct active lines |

Job and position remain independent entities; job expectations enter via primary job assignment (unchanged).

## Merge / conflict

- **Dedup:** one output row per `competencyId`
- **Level:** `MAX_LEVEL` by `CompetencyLevel.level` integer across contributions
- **Provenance:** `provenance.contributions[]` lists each source (scope, profileId, version, relationshipType, propagationId)
- **relationshipType:** `DIRECT` | `INHERITED` | `MERGED`

## Output shape (employee / position effective)

Each competency item includes:

```json
{
  "kind": "COMPETENCY_EXPECTATION",
  "data": { "competencyId", "levelId", "..." },
  "relationshipType": "MERGED",
  "provenance": {
    "finalLevelId": "...",
    "finalLevelRank": 4,
    "mergeRule": "MAX_LEVEL",
    "contributions": [ ... ]
  }
}
```

## APIs

| Method | Path | Permission |
|--------|------|------------|
| GET | `/positions/:positionId/effective-competencies?asOfDate=` | `competency.effective.read` |
| GET | `/employees/:employeeId/effective-competencies?asOfDate=` | `competency.effective.read` |
| GET | `/employees/:employeeId/profile-resolution` | (existing auth) — competencies now merged |

`profile-resolution` goals and `GoalAlignment` logic are unchanged.

## Limitations

- **Explicit competency overrides** (silent removal of inherited requirements) are not implemented; requires product decision + permission model extension.
- Department profile on work department and propagated lines may both contribute; merge dedupes by competency id.