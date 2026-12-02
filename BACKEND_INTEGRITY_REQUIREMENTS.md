# Backend integrity requirements

These rules belong in the database or in the transaction that writes the business row. They are not frontend checks.

`database_constraints.sql` is the readable source of the integrity section in `prisma/migrations/20261123150000_init`. That migration requires PostgreSQL 15 or newer. It does not change business rows. It stops when existing data would violate a new rule, and when an existing constraint or index has the right name but a different definition. Apply it with Prisma Migrate, not by running the SQL file a second time.

The `src` tree is a separate listing application, not the full HR service layer. It exposes `POST /api/admin/companies` for a global `SUPER_ADMIN` to create a company and its `COMPANY_ADMIN`, and `POST /api/companies/:companyId/employees` for a `COMPANY_ADMIN` to create an employee only in a company where they hold that role. The employee route creates the person, user, employee record, `EMPLOYEE` assignment, and audit record in one transaction; the company ID comes from the path and is checked against the admin's membership. Both endpoints hash passwords and enforce bcrypt's 72-byte limit; the employee password must be at least 5 characters.

The transactional rules below are what an HR service must do when it is built. The database already enforces the rules that can be expressed as constraints or triggers.

Job and Position stay independent. A job assignment is not a position assignment, and neither is derived from the other.

## Tenant keys

Company-owned parents expose `@@unique([id, companyId])` so a child can use a composite foreign key. The same `companyId` is shared by those relations. Optional composite foreign keys use `Restrict`, because `SetNull` would clear the required company id.

A row must not reference another company's job, position, department, employee, competency, workflow, or evaluation.

## Roles

The only system role codes are `SUPER_ADMIN`, `COMPANY_ADMIN`, `HR_MANAGER`, and `EMPLOYEE`. Their `roles.company_id` is null. Do not add role codes.

- `SUPER_ADMIN` is assigned only with `user_company_roles.company_id` null.
- `COMPANY_ADMIN`, `HR_MANAGER`, and `EMPLOYEE` are assigned with a company id. They are shared definitions, not global assignments.
- A role with a company id can be assigned only in that company.
- A role with a null company id and any other code is rejected.
- PostgreSQL treats nulls as distinct in a normal unique constraint. Partial unique indexes `roles_system_code_key` and `user_company_roles_global_assignment_key` close that for global rows.
- Company assignments stay unique on `(user_id, company_id, role_id)` in the Prisma schema.

Assigning a role locks that role row until commit. Changing the role code or company waits for in-flight assignments, then checks the rows that committed. Do not assign a role from a snapshot taken before that lock.

`assert_user_company_access` passes a null user, a global `SUPER_ADMIN` assignment, or a `user_company_roles` row for that company.

Seed order: system role rows with null company, then the person and user, then the global `SUPER_ADMIN` assignment, then companies.

## User position scope

`position_id` stays required for every scope type.

- The user must already have a `user_company_roles` row for that company. A global `SUPER_ADMIN` assignment does not count. The scope write share-locks those role rows.
- There is no foreign key from a scope to one role row, because the user may hold more than one role in the company. Deleting or moving the last role for that user and company is rejected while a scope exists. Remove the scope first. A second role in the same company may be removed.
- `DEPARTMENT` requires `department_id`.
- When `department_id` is set, it must be the position's department, or the department whose `manager_position_id` is that position.
- Duplicate scopes, including a null department, are rejected by `user_position_scopes_assignment_key` (`NULLS NOT DISTINCT`).
- Position and department company match is a composite foreign key.

## Assignments, capacity, and dates

Date ranges are inclusive. A null end is open-ended. Adjacent ranges do not overlap: an end on day D and a start on D+1 are valid. `hr_assignment_range` returns null for an inverted range so the GiST index does not fire before the date check.

- One active primary job per employee. A second non-primary job may overlap.
- The same employee cannot hold the same job twice in an overlapping active range.
- One primary position flag per employee across `ACTIVE` and `ENDED` ranges. `SUSPENDED` is outside that exclusion. The same employee cannot hold the same position twice in an overlapping active or ended range.
- `assignmentType` and `isPrimary` are different. Only `PRIMARY` plus `ACTIVE` consumes a seat. `TEMPORARY` and `PROJECT` do not. `Position.capacity` is a headcount, not a sum of `allocationPercentage`. Allocation is 0–100 or null.
- Capacity and hierarchy triggers are correct under `READ COMMITTED`. Do not run them in `REPEATABLE READ`. If one transaction takes both locks, take the company advisory lock first, then the position row lock. A hierarchy or position-relation change that moves a row between companies locks both companies, lower uuid first.
- `ENDED` position assignments require `end_date`.
- One active primary managerial relation per child position. Reporting, supervisory, and non-primary managerial relations may overlap.

Direct self-parents are check constraints. Indirect cycles use recursive triggers and a company advisory lock. Position-relation cycles follow only active edges whose dates intersect the new edge.

## Evaluations

One performance evaluation and one competency assessment per cycle, employee, and position assignment. A null assignment is a separate partial unique index, because a normal unique constraint treats nulls as different. The same pattern covers evaluation assignments when one or both position assignments are null.

If both the evaluation item and the assignment name a position assignment, those ids must match.

## Workflow

A task has `assigned_user_id` or `assigned_employee_id`, not both. A `PENDING` task may have neither. Any other status needs one. The user assignee must have access to the task company. The employee assignee is the same company through the composite foreign key. A user-only assignment is the system-level form; global `SUPER_ADMIN` access still applies.

History may record both a user and an employee when they are the same person. History is append-only.

Insert a task, then its history row with `from_status` null, then commit. On a transition, update the task and insert history from the old status to the new status in the same transaction. The history row must be inserted after that statement. An older row with the same from-status and to-status does not count, including when the task returns to a status it already left. The same rule applies to an employee competency level change. The check is deferred. Do not run `SET CONSTRAINTS ALL IMMEDIATE` before that history insert; it stays immediate for the rest of the transaction.

`WorkflowStep.sequence` is unique per workflow and must be at least 1. `WorkflowDefinition.version` must be at least 1. While any instance of that workflow is `PENDING` or `RUNNING`, the definition's name, module, description, version, and company are frozen, and its steps cannot be inserted, updated, or deleted. Opening an instance takes a share lock on the definition. Changing the definition or a step takes an exclusive lock on that same row, so the two cannot commit together. `isActive` may still change so the definition can be retired. Completed and cancelled instances do not freeze the definition. Do not add a version model.

Step and instance already share workflow and company through composite foreign keys. A task step belongs to the same workflow and company as its instance.

To reorder steps, move one sequence to an unused number first. The unique constraint is not deferred.

## Files, notifications, and audit

`File.uploadedById` references a user and is restricted on delete. When it is set, that user must have access to the file's company.

`Notification.userId` must have access to `Notification.companyId`. `referenceType` and `referenceId` are both null or both set. They are not a foreign key. Do not add a polymorphic attachment model.

`audit_logs` is append-only for update, delete, and truncate. `companyId` and `userId` stay nullable so a security event can be stored without a company membership check. Write the audit row in the same transaction as the change it describes. There is no HR service doing that yet.

## Competency plans

`currentLevelId` and `targetLevelId` belong to the plan's competency through composite foreign keys. Plan end is not before start. Employee and competency share a company on the plan row. `trainingId` stays a plain uuid. There is no training-course table, and it must not become a foreign key to one.

An employee competency insert needs a history row in the same transaction with a null previous level. A level change needs a history row from the old level to the new level. That trigger is deferred. History is append-only.

## What the database does not decide

Birth date versus hire date, whether a termination status agrees with a termination date, whether a contract sits inside employment, and unbounded scores or weights are service checks. Record them in the same transaction as the row. Do not move them to the client only.

Polymorphic reference pairs on workflow instances, notifications, and audit logs stay unconstrained beyond "both present or both empty" where that pair rule exists. Do not invent a type catalog.
