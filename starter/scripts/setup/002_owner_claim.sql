-- Existing installations retain their membership. Only an unfinished core has no owner yet.
ALTER TABLE culina_setup.installation ADD COLUMN owner_pending boolean NOT NULL DEFAULT false;
UPDATE culina_setup.installation SET owner_pending=true WHERE stage='core';

CREATE TABLE culina_setup.owner_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  installation_id uuid NOT NULL REFERENCES culina_setup.installation(id),
  subject text NOT NULL CHECK (subject ~ '^[1-9][0-9]{0,19}$'),
  issued_by text NOT NULL DEFAULT current_user,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  consumed_at timestamptz,
  CHECK (issued_at < expires_at),
  CHECK (revoked_at IS NULL OR consumed_at IS NULL),
  UNIQUE (installation_id, id)
);
CREATE UNIQUE INDEX one_current_claim ON culina_setup.owner_claims(installation_id)
  WHERE revoked_at IS NULL;
ALTER TABLE culina_setup.installation ADD COLUMN claim_id uuid,
  ADD FOREIGN KEY (id,claim_id) REFERENCES culina_setup.owner_claims(installation_id,id),
  ADD CHECK (NOT owner_pending OR initial_owner IS NOT NULL),
  ADD CHECK (owner_pending OR claim_id IS NULL);
REVOKE ALL ON culina_setup.owner_claims FROM PUBLIC;

-- Only the trusted callback passes a provider-verified subject. The operator pins
-- the subject and installation outside the web process. Never update membership.
CREATE FUNCTION culina_setup.accept_owner(expected uuid, attempt uuid, verified text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER STRICT
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(1129663561,1);
  PERFORM 1 FROM culina_setup.installation
    WHERE singleton AND id=expected AND database_name=current_database()
      AND runtime_login=session_user AND stage='ready' AND owner_pending
      AND claim_id=attempt AND initial_owner=verified FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;

  LOCK TABLE public.manager_accounts IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT FROM public.manager_accounts)
     OR EXISTS (SELECT FROM culina_config.access_audit)
     OR NOT EXISTS (
       SELECT FROM public.culina_stock_location s
       JOIN public.locations l ON l.id=s.location_id AND l.active
       JOIN culina_config.configuration_audit a ON a.revision=1
         AND a.snapshot->>'primaryLocationId'=s.location_id
       WHERE s.singleton
     ) THEN RETURN false; END IF;

  UPDATE culina_setup.owner_claims SET consumed_at=clock_timestamp()
    WHERE id=attempt AND installation_id=expected AND subject=verified
      AND consumed_at IS NULL AND revoked_at IS NULL
      AND issued_at<=clock_timestamp() AND expires_at>clock_timestamp();
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.manager_accounts(github_id,role) VALUES(verified,'owner');
  UPDATE culina_setup.installation SET owner_pending=false,claim_id=NULL,updated_at=clock_timestamp()
    WHERE id=expected AND owner_pending AND claim_id=attempt;
  IF NOT FOUND THEN RAISE EXCEPTION 'Owner setup conflict'; END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION culina_setup.accept_owner(uuid,uuid,text) FROM PUBLIC;
