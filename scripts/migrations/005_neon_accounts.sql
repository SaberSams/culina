-- Historical numeric actor keys remain stable across the identity migration.
-- Only the operator may bind a pre-existing actor to a Neon identity.
CREATE TABLE culina_config.neon_accounts (
  actor_id text PRIMARY KEY REFERENCES public.manager_accounts(github_id),
  issuer text NOT NULL CHECK (length(issuer) BETWEEN 10 AND 500),
  subject uuid NOT NULL,
  UNIQUE(issuer, subject)
);
REVOKE ALL ON culina_config.neon_accounts FROM PUBLIC;

CREATE SEQUENCE culina_config.actor_ids START WITH 1000000000000000000;
CREATE FUNCTION culina_config.add_neon_member(
  acting text, account uuid, proposed text, expected integer
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER STRICT
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  authority text;
  new_actor text;
  result text;
BEGIN
  PERFORM pg_advisory_xact_lock(1129663561, 286);
  SELECT n.issuer INTO authority FROM culina_config.neon_accounts n
    JOIN public.manager_accounts a ON a.github_id=n.actor_id
    WHERE n.actor_id=acting AND a.active AND a.role='owner' FOR UPDATE OF a;
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  IF EXISTS (SELECT 1 FROM culina_config.neon_accounts
             WHERE issuer=authority AND subject=account) THEN RETURN 'conflict'; END IF;
  LOOP
    new_actor := nextval('culina_config.actor_ids')::text;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.manager_accounts WHERE github_id=new_actor);
  END LOOP;
  result := culina_config.change_access(acting,new_actor,proposed,true,expected,true);
  IF result='saved' THEN
    INSERT INTO culina_config.neon_accounts(actor_id,issuer,subject) VALUES(new_actor,authority,account);
  END IF;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION culina_config.add_neon_member(text,uuid,text,integer) FROM PUBLIC;
