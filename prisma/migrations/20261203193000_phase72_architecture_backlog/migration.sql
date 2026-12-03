INSERT INTO "permissions" ("id", "code", "module", "action", "description")
VALUES
  (gen_random_uuid(), 'competencies.read', 'competencies', 'read', 'مشاهده شایستگی‌های شرکت'),
  (gen_random_uuid(), 'competencies.write', 'competencies', 'write', 'ایجاد و ویرایش شایستگی‌های شرکت'),
  (gen_random_uuid(), 'employees.read', 'employees', 'read', 'مشاهده کارکنان شرکت'),
  (gen_random_uuid(), 'employees.write', 'employees', 'write', 'ایجاد و ویرایش کارکنان'),
  (gen_random_uuid(), 'positions.read', 'positions', 'read', 'مشاهده پست‌های سازمانی'),
  (gen_random_uuid(), 'positions.write', 'positions', 'write', 'ایجاد و ویرایش پست‌های سازمانی'),
  (gen_random_uuid(), 'jobs.read', 'jobs', 'read', 'مشاهده مشاغل'),
  (gen_random_uuid(), 'jobs.write', 'jobs', 'write', 'ایجاد و ویرایش مشاغل'),
  (gen_random_uuid(), 'competency_categories.read', 'competency_categories', 'read', 'مشاهده دسته‌بندی شایستگی'),
  (gen_random_uuid(), 'competency_categories.write', 'competency_categories', 'write', 'ایجاد و ویرایش دسته‌بندی شایستگی'),
  (gen_random_uuid(), 'company_profile.read', 'company_profile', 'read', 'مشاهده پروفایل شرکت'),
  (gen_random_uuid(), 'company_profile.write', 'company_profile', 'write', 'ویرایش پروفایل شرکت'),
  (gen_random_uuid(), 'position_assignments.read', 'position_assignments', 'read', 'مشاهده انتساب‌های پست (ادمین)'),
  (gen_random_uuid(), 'position_assignments.write', 'position_assignments', 'write', 'اصلاح، لغو و تنظیم انتساب پست'),
  (gen_random_uuid(), 'employee_competencies.read', 'employee_competencies', 'read', 'مشاهده شایستگی ارزیابی‌شده کارکنان'),
  (gen_random_uuid(), 'employee_competencies.approve', 'employee_competencies', 'approve', 'تأیید یا رد شایستگی ارزیابی‌شده کارکنان'),
  (gen_random_uuid(), 'profile.ai_compare.read', 'profile', 'ai_compare.read', 'مقایسه read-only پروفایل انسانی با تعاریف سازمانی/AI')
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
    'competencies.read',
    'competencies.write',
    'employees.read',
    'employees.write',
    'positions.read',
    'positions.write',
    'jobs.read',
    'jobs.write',
    'competency_categories.read',
    'competency_categories.write',
    'company_profile.read',
    'company_profile.write',
    'position_assignments.read',
    'position_assignments.write',
    'employee_competencies.read',
    'employee_competencies.approve',
    'profile.ai_compare.read'
  )
ON CONFLICT ("role_id", "permission_id", "scope") DO NOTHING;