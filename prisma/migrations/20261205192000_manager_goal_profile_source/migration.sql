DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "performance_goal_definitions" d
    JOIN "entity_profiles" p ON p."id" = d."profile_id"
    WHERE d."source" <> 'MANAGER'
       OR p."content_source" <> 'MANAGER'
       OR d."company_id" <> p."company_id"
  ) THEN
    RAISE EXCEPTION 'existing performance goals do not match manager-owned profiles';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION enforce_manager_goal_profile_source()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  profile_company_id uuid;
  profile_source "EntityProfileContentSource";
BEGIN
  SELECT "company_id", "content_source"
  INTO profile_company_id, profile_source
  FROM "entity_profiles"
  WHERE "id" = NEW."profile_id";

  IF NOT FOUND
     OR profile_company_id <> NEW."company_id"
     OR profile_source <> 'MANAGER'
     OR NEW."source" <> 'MANAGER' THEN
    RAISE EXCEPTION 'performance goal must belong to a manager-owned profile'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER "performance_goal_definitions_manager_profile_source"
BEFORE INSERT OR UPDATE OF "company_id", "profile_id", "source"
ON "performance_goal_definitions"
FOR EACH ROW EXECUTE FUNCTION enforce_manager_goal_profile_source();
