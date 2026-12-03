# Entity profile state machines (design — Phase 2.1)

**Status:** Design reference only. **Apply / approval services are not implemented** until a later phase.

**Sources:** `text.txt` Phase 2 (lines 141–156), `docs/BUSINESS_RULES_PHASE1.md` §6.

Three **independent** lifecycles: `AiRun`, `EntityProfile`, `EntityProfileSection`.

---

## 1. AiRun (`AiRunStatus`)

**States (from `text.txt`):**  
`PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`, `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `APPLIED`

### Allowed transitions (documented intent; not enforced in DB yet)

| From | To | Meaning |
|------|-----|---------|
| PENDING | PROCESSING | Worker started |
| PROCESSING | COMPLETED | Model finished successfully |
| PROCESSING | FAILED | Model error |
| COMPLETED | PENDING_APPROVAL | Submitted for human review |
| PENDING_APPROVAL | APPROVED | Approver accepted output |
| PENDING_APPROVAL | REJECTED | Approver rejected output |
| APPROVED | APPLIED | Apply transaction committed (future phase) |

### Disallowed (non-exhaustive)

- `FAILED` → `APPLIED` without new run
- `REJECTED` → `APPLIED`
- `APPLIED` → any other status (terminal)
- Skipping `COMPLETED` → `APPROVED` while claiming AI success (must reflect review step when used)

### Rules from `text.txt`

- Successful AI completion **does not** imply `EntityProfile.ACTIVE`.
- Operations should be **idempotent** (`idempotencyKey` + `inputHash`; see service).
- Raw output lives on `AiRun`; applying to profile/junctions is a **separate** transactional step (not Phase 2.1).

### Open issues (no invented policy)

| ID | Topic |
|----|--------|
| SM-AI-1 | Who may transition to `PENDING_APPROVAL` / `APPROVED` (role matrix) — not in `text.txt` |
| SM-AI-2 | Whether `COMPLETED` may go directly to `REJECTED` without `PENDING_APPROVAL` |
| SM-AI-3 | Whether `FAILED` runs may be retried in-place vs new `AiRun` row |

---

## 2. EntityProfile (`EntityProfileStatus`)

**States:** `DRAFT`, `PENDING_APPROVAL`, `ACTIVE`, `SUPERSEDED`, `ARCHIVED`

### Allowed transitions (design)

| From | To | Meaning |
|------|-----|---------|
| DRAFT | PENDING_APPROVAL | Ready for approval |
| PENDING_APPROVAL | ACTIVE | Approved and activated (future Apply) |
| PENDING_APPROVAL | DRAFT | Sent back for edits (if product allows) |
| ACTIVE | SUPERSEDED | New version activated for same owner |
| ACTIVE | ARCHIVED | Retired without replacement |
| SUPERSEDED | ARCHIVED | Housekeeping |

### Disallowed

- `SUPERSEDED` → `ACTIVE` (reuse version row)
- In-place content UPDATE on `ACTIVE` rows that should be immutable per `text.txt` (future Apply must use new version)
- Two `ACTIVE` rows per owner (enforced by **partial unique indexes** in DB)

### ACTIVE conditions (from Phase 1 + `text.txt`)

- Transition to `ACTIVE` happens only through **approval + Apply** (not implemented in 2.1).
- `activatedAt` should be set when entering `ACTIVE` (implementation: future phase).
- Regenerating AI → **new** `EntityProfile` **version** row, not UPDATE of prior `ACTIVE`.

### `approvedAt` / `approvedById`

| Field | When set (design) |
|-------|-------------------|
| `approvedById` / `approvedAt` on **EntityProfile** | When approver accepts the **profile version** for activation (future approval service) |
| `approvedById` / `appliedAt` on **AiRun** | When approver accepts **AI output** before Apply |

**Open issues:**

| ID | Topic |
|----|--------|
| SM-EP-1 | Exact transition `DRAFT` → `ACTIVE` without `PENDING_APPROVAL` allowed or not |
| SM-EP-2 | Whether `ARCHIVED` is user-triggered only or automatic after SUPERSEDED |
| SM-EP-3 | Interaction: profile `PENDING_APPROVAL` while linked `AiRun` is still `PROCESSING` |

---

## 3. EntityProfileSection (`EntityProfileSectionStatus`)

**States:** `DRAFT`, `PENDING_APPROVAL`, `ACTIVE`, `SUPERSEDED` (no `ARCHIVED` on section enum — intentional asymmetry with profile)

### Allowed transitions (design)

| From | To | Notes |
|------|-----|-------|
| DRAFT | PENDING_APPROVAL | Section ready for review |
| PENDING_APPROVAL | ACTIVE | Section approved |
| ACTIVE | SUPERSEDED | New section row/version on profile supersede |

### Disallowed

- Section `ACTIVE` while parent `EntityProfile` is `DRAFT` (should be enforced in future transition service)
- Storing competency/goal **lines** in `metadata` as canonical source (junction / goal tables remain source of truth per Phase 1)

### Open issues

| ID | Topic |
|----|--------|
| SM-ES-1 | Add `ARCHIVED` to section enum or always inherit from profile archival |
| SM-ES-2 | Independent section approval vs single profile-level approval |

---

## 4. Cross-machine rules (`text.txt` + Phase 1)

1. `AiRun.status = COMPLETED` ≠ `EntityProfile.status = ACTIVE`.
2. Apply is **one transaction** across profile, sections, junctions, and `AiRun` → `APPLIED` (future).
3. Section `companyId` must match profile: enforced by composite FK `(profile_id, company_id)`.

---

*Implementation of transition validators and Apply belongs to Phase 3+ / Phase 4 per project plan.*