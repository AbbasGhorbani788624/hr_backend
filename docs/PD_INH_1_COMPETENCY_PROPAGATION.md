# PD-INH-1 — Department → Position Competency Propagation

## Business rules

- Department competency lines stay on the **source** `EntityProfile` (`scope: DEPARTMENT`); nothing is copied to `position_competencies`.
- A propagation record links `sourceProfileId` → positions via scope mode:
  - `DIRECT_POSITIONS` — positions whose `departmentId` equals the propagation department
  - `SUBTREE_POSITIONS` — positions in the department subtree (recursive `parentId`)
  - `SELECTED_POSITIONS` — explicit list in `department_competency_propagation_positions`
- `includeFuturePositions` (default `true`): new positions matching scope are included at resolution time without a new row.
- Effective dating: optional `effectiveFrom` / `effectiveTo`; inactive or cancelled propagations do not apply.
- Cancel sets `status: CANCELLED`; history and source profile are preserved.

## Data model

| Table | Purpose |
|--------|---------|
| `department_competency_propagations` | Rule metadata |
| `department_competency_propagation_positions` | Targets for `SELECTED_POSITIONS` only |

Partial unique index: one `ACTIVE` row per `(company_id, department_id, source_profile_id, scope_mode)`.

## API (prefix `/api/companies/:companyId`)

| Method | Path | Permission |
|--------|------|------------|
| GET | `/departments/:departmentId/competency-propagations` | `competency.propagation.read` |
| POST | `/departments/:departmentId/competency-propagations` | `competency.propagation.write` |
| PATCH | `/departments/:departmentId/competency-propagations/:propagationId` | `competency.propagation.write` |
| POST | `.../:propagationId/cancel` | `competency.propagation.write` |
| POST | `/departments/:departmentId/competency-propagations/preview` | `competency.propagation.read` |
| GET | `/departments/:departmentId/competency-propagations/positions` | `competency.propagation.read` |

### Create body

```json
{
  "sourceProfileId": "uuid",
  "scopeMode": "DIRECT_POSITIONS",
  "includeFuturePositions": true,
  "effectiveFrom": "2024-01-01",
  "effectiveTo": null,
  "positionIds": []
}
```

Response includes `propagation`, `matchedPositionIds`, `positionConflicts`.

## Limitations

- No competency line override/exclusion table in this phase (see PD-INH-2 doc).
- Source profile must be `ACTIVE` or `SUPERSEDED` with `scope: DEPARTMENT` and matching `departmentId`.