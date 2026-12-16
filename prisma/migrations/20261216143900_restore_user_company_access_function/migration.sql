CREATE OR REPLACE FUNCTION assert_user_company_access(
  p_user_id uuid,
  p_company_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM user_company_roles ucr
    JOIN roles r ON r.id = ucr.role_id
    WHERE ucr.user_id = p_user_id
      AND ucr.company_id IS NULL
      AND r.company_id IS NULL
      AND r.code = 'SUPER_ADMIN'
  ) THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM user_company_roles ucr
    WHERE ucr.user_id = p_user_id
      AND ucr.company_id = p_company_id
  ) THEN
    RETURN;
  END IF;

  RAISE EXCEPTION 'user % has no role in company %', p_user_id, p_company_id
    USING ERRCODE = '23514';
END;
$$;
