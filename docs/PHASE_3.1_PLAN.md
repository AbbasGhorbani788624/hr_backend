# Phase 3.1 — Decision table (pre-implementation)

> **Historical — superseded (Phase 5.1):** `HR_MANAGER` rows in the matrix are obsolete. See `docs/RBAC_ARCHITECTURE.md`.

References: `text.txt` §176–247, §238–241, §590–599; `BUSINESS_RULES_PHASE1.md` §1.2, §2.4, §15–16; `PHASE_3_PLAN.md`; audit Phase 3.

## Decision matrix (audit → action)

| Finding | text.txt | BUSINESS_RULES | Plan deferral | Conflict? | Phase 3.1 action |
|---------|----------|----------------|---------------|-----------|-------------------|
| Admin-only routes | §238–241 **Yes** | §1.2, §436 **Yes** | P3-D3 allowed admin V1 | Plan vs text | **Implement** §1.2 matrix in service |
| HR_MANAGER | §238 fallback | §2.4, §1.2 Job/Dept **Yes** | P3-D3 partial | None | **Implement** company role check |
| UserPositionScope | §238–241 | §2.4 **Yes** | 15.3 open | Position matrix incomplete | **Implement** DEPARTMENT + OWN_POSITION; **Open** SUBORDINATES |
| Employee §241 AI edit | §241 **Yes** | §1.2 **Yes** | — | None | **Implement** in service |
| approve + profile status | — | State machines design | P3-D4 open | SM-EP vs line approve | **Allow** profile `DRAFT`/`PENDING_APPROVAL`/`ACTIVE`; **deny** `SUPERSEDED`/`ARCHIVED` |
| PENDING_APPROVAL profile writable | — | SM design | Plan §3.1 said DRAFT only | Plan vs SM | **Resolve:** writable = `DRAFT` + `PENDING_APPROVAL` (per state machine) |
| PERFORMANCE section only | Audit checklist | §6.1 sections | — | Not in text §176–247 | **Implement** as structural guard (profile has PERFORMANCE section) |
| EvaluationCycle snapshot | §236 **Yes** | — | Phase 7 **Yes** | None | **Defer** (documented) |
| PositionResponsibility junction | §214 optional | — | P3-D2 **Yes** | None | **Defer** |
| Apply profile transaction | — | §6.3 | Phase 4+ | None | **Defer** |
| catalog SQL Phase 3 | §514 | — | Plan §4 **Yes** | None | **Implement** |
| SUPERSEDED definition lifecycle | §9 versioning | §6.3 | Apply future | None | **Block** write/approve on SUPERSEDED/ARCHIVED profile |
| Link def status ACTIVE | Audit | — | — | None | **Require** ACTIVE for operational link |
| Middleware parallel RBAC | — | — | — | None | **Use** service auth + thin tenant gate (documented) |

## Authorization matrix (implemented)

| Profile scope | READ | WRITE / DELETE | APPROVE | Alignments |
|---------------|------|----------------|---------|------------|
| COMPANY | Admin, HR | **Admin only** | Admin | same as WRITE |
| DEPARTMENT | Admin, HR, DEPARTMENT scope | Admin, HR, DEPARTMENT scope | same | same |
| POSITION | Admin, HR, OWN_POSITION or DEPARTMENT scope on position | Admin, OWN_POSITION, DEPARTMENT scope | same | same |
| JOB | Admin, HR | Admin, HR | Admin, HR | same |
| EMPLOYEE | Admin, HR, subject employee | Admin, HR (+ scopes); **not** subject employee on AI+approved | Admin, HR | same |

Operational goal link: **COMPANY_ADMIN** or **HR_MANAGER** only (no per-employee cycle API yet).

## Out of scope (unchanged)

Phase 4 junction versioning, Apply, EvaluationCycle bootstrap, PositionResponsibility junction.