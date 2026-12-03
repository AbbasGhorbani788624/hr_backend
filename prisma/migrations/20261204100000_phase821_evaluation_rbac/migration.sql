-- Phase 8.2.1: evaluation cycle + assignment write permissions (idempotent catalog)

INSERT INTO "permissions" ("id", "code", "module", "action", "description")
VALUES
  (gen_random_uuid(), 'evaluation.cycles.read', 'evaluation', 'cycles.read', 'مشاهده چرخه‌های ارزیابی'),
  (gen_random_uuid(), 'evaluation.cycles.write', 'evaluation', 'cycles.write', 'ایجاد و مدیریت چرخه ارزیابی'),
  (gen_random_uuid(), 'evaluation.assignments.write', 'evaluation', 'assignments.write', 'ایجاد و مدیریت تخصیص ارزیابی')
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
    'evaluation.cycles.read',
    'evaluation.cycles.write',
    'evaluation.assignments.write'
  )
ON CONFLICT ("role_id", "permission_id", "scope") DO NOTHING;