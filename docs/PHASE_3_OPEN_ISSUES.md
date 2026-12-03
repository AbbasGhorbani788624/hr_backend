# Phase 3 — Open issues

> **Historical — superseded (Phase 5.1):** Item 15.1 / HR_MANAGER middleware notes are outdated. See `docs/BUSINESS_RULES_PHASE1.md` §15 and `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md`. (updated after 3.1)

| ID | Topic | Status after 3.1 |
|----|--------|------------------|
| 15.1 | RBAC vs legacy middleware | **See** `BUSINESS_RULES_PHASE1.md` §15.1 and `docs/PHASE_5.1_ARCHITECTURE_AUDIT_REPORT.md` §4 |
| 15.3 | Position SUBORDINATES write matrix | **Open** — only OWN_POSITION + DEPARTMENT implemented |
| 15.9 | Approval actor codes for employee AI | **Partially closed** — employee subject blocked on AI+protected status; approver matrix still HR/Admin |
| P3-D1 | Partial unique on active definition title | **Open** |
| P3-D2 | PositionResponsibility junction | **Deferred** (Phase 3 scope) |
| P3-D4 | Line ACTIVE on DRAFT profile | **Documented** — allowed; profile Apply still future |
| P3-D5 | EvaluationCycle bootstrap snapshot | **Deferred** Phase 7 |
| SM-EP-* | Cross state machine enforcement | **Deferred** Apply phase |
| 15.4 | Junction versioning uniques | Phase 4 gate |
| AUD-P3-1 | PERFORMANCE section guard | **Closed** in 3.1 |