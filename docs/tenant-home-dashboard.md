# Tenant Home Dashboard — Evaluation Metrics

## Stopped evaluations (ارزیابی‌های متوقف‌شده)

- **Domain status:** `EvaluationAssignment.status = CLOSED` (incomplete stop; not `COMPLETED`).
- **Default scope:** the company's **active** evaluation cycle (`EvaluationCycle.status = ACTIVE`). If there is no active cycle, the count is **0** and lists are empty.
- **Reasons:** `EvaluationCloseReason` + optional `closeReasonDetail`; UI uses `participationAssignmentCloseSummary` / `formatAssignmentCloseReasonDetail`.

### API

- **Overview (aggregate):** `GET /api/companies/:companyId/home/overview` → `stoppedEvaluations: { count, cycleId, cycleName, cycleNumber }`
- **Detail (paginated):** `GET /api/companies/:companyId/evaluation/stopped-assignments?cycleId=&page=&pageSize=`
  - Default `cycleId`: active cycle
  - Only `CLOSED` assignments; `COMPLETED` and `CANCELLED` are excluded

## Top managers by evaluation completion

- **Title (FA):** عملکرد مدیران در تکمیل فرایند ارزیابی — **not** leadership quality or HR effectiveness.
- **Scope:** active cycle only; `TOP_DOWN` assignments where `evaluatorEmployeeId` is the official department manager (`department.managerPositionId` → `resolveDepartmentManager`).
- **Excluded:** PEER, BOTTOM_UP, INTERNAL_CUSTOMER, EXTERNAL_CUSTOMER; cancelled assignments; historical cycles.
- **Minimum sample:** `total >= 3` eligible assignments (non-cancelled TOP_DOWN for that manager).
- **Formula:**
  - `completionRate = completed / total`
  - `stoppedRate = closed / total`
  - `score = clamp(completionRate - 0.5 * stoppedRate, 0, 1)`
- **Ranking:** higher score; tie → fewer `closed`; tie → more `completed`; max **3** managers.
- **Overview field:** `topManagersByEvaluationCompletion[]` with manager/department names, counts, `completionRate`, `score`.