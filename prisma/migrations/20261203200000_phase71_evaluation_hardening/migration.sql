-- Phase 7.1: evaluation RBAC permissions + bootstrap idempotency index

INSERT INTO "permissions" ("id", "code", "module", "action", "description")
VALUES
  (gen_random_uuid(), 'evaluation.assignments.read', 'evaluation', 'assignments.read', 'مشاهده تخصیص ارزیابی و Snapshot (محدوده HR)'),
  (gen_random_uuid(), 'evaluation.snapshot.capture', 'evaluation', 'snapshot.capture', 'ثبت Snapshot پروفایل برای تخصیص ارزیابی')
ON CONFLICT ("code") DO UPDATE SET
  "module" = EXCLUDED."module",
  "action" = EXCLUDED."action",
  "description" = EXCLUDED."description";

INSERT INTO "role_permissions" ("id", "role_id", "permission_id", "scope")
SELECT gen_random_uuid(), r.id, p.id, 'COMPANY'
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."company_id" IS NULL
  AND r."code" = 'COMPANY_ADMIN'
  AND p."code" IN (
    'evaluation.assignments.read',
    'evaluation.snapshot.capture'
  )
ON CONFLICT ("role_id", "permission_id", "scope") DO NOTHING;

CREATE UNIQUE INDEX IF NOT EXISTS performance_goals_cycle_employee_definition_key
  ON performance_goals (company_id, cycle_id, employee_id, goal_definition_id)
  WHERE goal_definition_id IS NOT NULL;