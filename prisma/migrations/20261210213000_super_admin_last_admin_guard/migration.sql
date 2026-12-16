CREATE OR REPLACE FUNCTION prevent_last_active_super_admin_removal()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  target_user_id UUID;
  target_is_active BOOLEAN;
  old_assignment_is_super_admin BOOLEAN;
  new_assignment_is_super_admin BOOLEAN;
  active_super_admin_count BIGINT;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('super_admin_active_roster'));

  IF TG_TABLE_NAME = 'users' THEN
    IF TG_OP = 'UPDATE' AND NOT (OLD.is_active AND NOT NEW.is_active) THEN
      RETURN NEW;
    END IF;
    target_user_id := OLD.id;
  ELSE
    IF OLD.company_id IS NOT NULL THEN
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END IF;

    SELECT EXISTS (
      SELECT 1
      FROM roles
      WHERE id = OLD.role_id
        AND company_id IS NULL
        AND code = 'SUPER_ADMIN'
    ) INTO old_assignment_is_super_admin;

    IF NOT old_assignment_is_super_admin THEN
      IF TG_OP = 'DELETE' THEN
        RETURN OLD;
      END IF;
      RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
      SELECT EXISTS (
        SELECT 1
        FROM roles
        WHERE id = NEW.role_id
          AND company_id IS NULL
          AND code = 'SUPER_ADMIN'
      ) AND NEW.company_id IS NULL AND NEW.user_id = OLD.user_id
        INTO new_assignment_is_super_admin;

      IF new_assignment_is_super_admin THEN
        RETURN NEW;
      END IF;
    END IF;

    target_user_id := OLD.user_id;
  END IF;

  SELECT is_active INTO target_is_active
  FROM users
  WHERE id = target_user_id;

  IF target_is_active IS DISTINCT FROM TRUE THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM user_company_roles ucr
    JOIN roles r ON r.id = ucr.role_id
    WHERE ucr.user_id = target_user_id
      AND ucr.company_id IS NULL
      AND r.company_id IS NULL
      AND r.code = 'SUPER_ADMIN'
  ) THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    RETURN NEW;
  END IF;

  SELECT COUNT(DISTINCT u.id) INTO active_super_admin_count
  FROM users u
  JOIN user_company_roles ucr ON ucr.user_id = u.id
  JOIN roles r ON r.id = ucr.role_id
  WHERE u.is_active = TRUE
    AND ucr.company_id IS NULL
    AND r.company_id IS NULL
    AND r.code = 'SUPER_ADMIN';

  IF active_super_admin_count <= 1 THEN
    RAISE EXCEPTION 'LAST_SUPER_ADMIN'
      USING ERRCODE = '23514',
            CONSTRAINT = 'last_active_super_admin';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_prevent_last_active_super_admin_removal
BEFORE UPDATE OF is_active OR DELETE ON users
FOR EACH ROW
EXECUTE FUNCTION prevent_last_active_super_admin_removal();

CREATE TRIGGER user_company_roles_prevent_last_active_super_admin_removal
BEFORE UPDATE OR DELETE ON user_company_roles
FOR EACH ROW
EXECUTE FUNCTION prevent_last_active_super_admin_removal();
