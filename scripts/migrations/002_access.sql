CREATE TABLE culina_config.access_audit (
  revision integer PRIMARY KEY CHECK (revision > 0),
  actor text NOT NULL,
  target text NOT NULL,
  prior_role text,
  prior_active boolean,
  new_role text NOT NULL,
  new_active boolean NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Serialize the whole owner set before checking either account. The primary key
-- also rejects competing snapshots under higher transaction isolation.
CREATE FUNCTION culina_config.change_access(
  acting text, account text, proposed text, enabled boolean, expected integer, adding boolean
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER STRICT
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  previous public.manager_accounts%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(1129663561, 286);
  PERFORM 1 FROM public.manager_accounts
    WHERE github_id=acting AND active AND role='owner' FOR UPDATE;
  IF NOT FOUND THEN RETURN 'denied'; END IF;
  IF account !~ '^[1-9][0-9]{0,19}$' OR proposed NOT IN ('owner','manager','employee')
     OR (adding AND NOT enabled) THEN RETURN 'invalid'; END IF;
  IF expected <> (SELECT coalesce(max(revision),0) FROM culina_config.access_audit)
    THEN RETURN 'conflict'; END IF;
  SELECT * INTO previous FROM public.manager_accounts WHERE github_id=account FOR UPDATE;
  IF FOUND = adding THEN RETURN 'conflict'; END IF;
  IF previous.active AND previous.role='owner' AND (NOT enabled OR proposed <> 'owner') THEN
    PERFORM 1 FROM public.manager_accounts
      WHERE active AND role='owner' AND github_id<>account LIMIT 1 FOR SHARE;
    IF NOT FOUND THEN RETURN 'last'; END IF;
  END IF;
  IF adding THEN
    INSERT INTO public.manager_accounts(github_id,role,active) VALUES(account,proposed,enabled);
  ELSE
    UPDATE public.manager_accounts SET role=proposed,active=enabled WHERE github_id=account;
  END IF;
  INSERT INTO culina_config.access_audit
    (revision,actor,target,prior_role,prior_active,new_role,new_active)
    VALUES(expected+1,acting,account,previous.role,previous.active,proposed,enabled);
  RETURN 'saved';
END $$;
REVOKE ALL ON FUNCTION culina_config.change_access(text,text,text,boolean,integer,boolean) FROM PUBLIC;
