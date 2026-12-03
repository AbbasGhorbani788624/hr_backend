-- RBAC: permission catalog for company admin; demote global HR_MANAGER to per-company custom roles.

INSERT INTO "permissions" ("id", "code", "module", "action", "description")
VALUES
  (gen_random_uuid(), 'departments.read', 'departments', 'read', 'مشاهده واحدهای سازمانی'),
  (gen_random_uuid(), 'departments.write', 'departments', 'write', 'ایجاد و ویرایش واحد سازمانی'),
  (gen_random_uuid(), 'departments.manager', 'departments', 'manager', 'تعیین پست مدیریتی واحد'),
  (gen_random_uuid(), 'goals.definitions.read', 'goals', 'definitions.read', 'مشاهده تعاریف هدف سازمانی'),
  (gen_random_uuid(), 'goals.definitions.write', 'goals', 'definitions.write', 'ویرایش پیش‌نویس تعریف هدف'),
  (gen_random_uuid(), 'goals.definitions.approve', 'goals', 'definitions.approve', 'تأیید تعریف هدف'),
  (gen_random_uuid(), 'goals.definitions.delete', 'goals', 'definitions.delete', 'حذف تعریف هدف'),
  (gen_random_uuid(), 'goals.definitions.alignment', 'goals', 'definitions.alignment', 'مدیریت ارتباط تعاریف هدف'),
  (gen_random_uuid(), 'goals.definitions.link_operational', 'goals', 'definitions.link_operational', 'اتصال هدف عملکردی به تعریف'),
  (gen_random_uuid(), 'goals.definitions.scope.company', 'goals', 'definitions.scope.company', 'تعریف هدف در سطح شرکت'),
  (gen_random_uuid(), 'goals.definitions.scope.job', 'goals', 'definitions.scope.job', 'تعریف هدف در سطح شغل'),
  (gen_random_uuid(), 'goals.definitions.scope.employee', 'goals', 'definitions.scope.employee', 'تعریف هدف در سطح کارمند')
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
    'departments.read',
    'departments.write',
    'departments.manager',
    'goals.definitions.read',
    'goals.definitions.write',
    'goals.definitions.approve',
    'goals.definitions.delete',
    'goals.definitions.alignment',
    'goals.definitions.link_operational',
    'goals.definitions.scope.company',
    'goals.definitions.scope.job',
    'goals.definitions.scope.employee'
  )
ON CONFLICT ("role_id", "permission_id", "scope") DO NOTHING;

-- Move legacy global HR_MANAGER assignments to company-scoped custom roles (non-destructive).
DO $$
DECLARE
  global_hr_id uuid;
  rec record;
  company_role_id uuid;
BEGIN
  SELECT id INTO global_hr_id
  FROM roles
  WHERE company_id IS NULL AND code = 'HR_MANAGER';

  IF global_hr_id IS NULL THEN
    RETURN;
  END IF;

  FOR rec IN
    SELECT DISTINCT company_id
    FROM user_company_roles
    WHERE role_id = global_hr_id AND company_id IS NOT NULL
  LOOP
    SELECT id INTO company_role_id
    FROM roles
    WHERE company_id = rec.company_id AND code = 'HR_MANAGER'
    LIMIT 1;

    IF company_role_id IS NULL THEN
      company_role_id := gen_random_uuid();
      INSERT INTO roles (id, company_id, name, code, description, is_system)
      VALUES (
        company_role_id,
        rec.company_id,
        'HR Manager',
        'HR_MANAGER',
        'نقش سفارشی منابع انسانی',
        false
      );
    ELSE
      UPDATE roles
      SET is_system = false,
          company_id = rec.company_id,
          name = COALESCE(name, 'HR Manager'),
          description = COALESCE(description, 'نقش سفارشی منابع انسانی')
      WHERE id = company_role_id;
    END IF;

    UPDATE user_company_roles
    SET role_id = company_role_id
    WHERE role_id = global_hr_id AND company_id = rec.company_id;
  END LOOP;

  DELETE FROM roles
  WHERE id = global_hr_id
    AND NOT EXISTS (
      SELECT 1 FROM user_company_roles WHERE role_id = global_hr_id
    );
END $$;

CREATE OR REPLACE FUNCTION assert_role_assignment(p_role_id uuid, p_company_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  role_company uuid;
  role_code text;
BEGIN
  SELECT company_id, code INTO role_company, role_code
  FROM roles
  WHERE id = p_role_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'role % not found', p_role_id
      USING ERRCODE = '23503';
  END IF;

  IF role_company IS NULL
     AND role_code NOT IN ('SUPER_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE') THEN
    RAISE EXCEPTION 'role % has no company and is not one of the system roles', p_role_id
      USING ERRCODE = '23514';
  END IF;

  IF role_company IS NOT NULL AND role_company IS DISTINCT FROM p_company_id THEN
    RAISE EXCEPTION 'role % belongs to company % and cannot be assigned in company %',
      p_role_id, role_company, p_company_id
      USING ERRCODE = '23514';
  END IF;

  IF role_code = 'SUPER_ADMIN' AND p_company_id IS NOT NULL THEN
    RAISE EXCEPTION 'SUPER_ADMIN can only be assigned globally'
      USING ERRCODE = '23514';
  END IF;

  IF p_company_id IS NULL AND role_code IS DISTINCT FROM 'SUPER_ADMIN' THEN
    RAISE EXCEPTION 'only SUPER_ADMIN can be assigned globally'
      USING ERRCODE = '23514';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_role_company_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
  assignment_company uuid;
BEGIN
  IF NEW.company_id IS NULL
     AND NEW.code NOT IN ('SUPER_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE') THEN
    RAISE EXCEPTION 'a role without a company must use a system role code'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.company_id IS NOT DISTINCT FROM OLD.company_id
       AND NEW.code IS NOT DISTINCT FROM OLD.code THEN
      RETURN NEW;
    END IF;
  END IF;

  FOR assignment_company IN
    SELECT company_id FROM user_company_roles WHERE role_id = NEW.id
  LOOP
    IF NEW.company_id IS NOT NULL AND NEW.company_id IS DISTINCT FROM assignment_company THEN
      RAISE EXCEPTION 'role % still has assignments outside company %', NEW.id, NEW.company_id
        USING ERRCODE = '23514';
    END IF;
    IF NEW.code = 'SUPER_ADMIN' AND assignment_company IS NOT NULL THEN
      RAISE EXCEPTION 'SUPER_ADMIN can only be assigned globally'
        USING ERRCODE = '23514';
    END IF;
    IF assignment_company IS NULL AND NEW.code IS DISTINCT FROM 'SUPER_ADMIN' THEN
      RAISE EXCEPTION 'only SUPER_ADMIN can be assigned globally'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;