-- Catalog system-only permissions (not assignable to custom roles; not synced to COMPANY_ADMIN role_permissions).

INSERT INTO "permissions" ("id", "code", "module", "action", "description")
VALUES
  (gen_random_uuid(), 'rbac.roles.manage', 'rbac', 'roles.manage', 'مدیریت نقش‌ها و مجوزهای شرکت (فقط مسیر مدیر شرکت)')
ON CONFLICT ("code") DO UPDATE SET
  "module" = EXCLUDED."module",
  "action" = EXCLUDED."action",
  "description" = EXCLUDED."description";