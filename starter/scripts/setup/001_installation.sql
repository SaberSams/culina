-- Operator-owned checkpoints stay outside core, module and configuration histories.
CREATE TABLE culina_setup.installation (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  id uuid NOT NULL UNIQUE,
  database_name text NOT NULL,
  runtime_login text NOT NULL,
  operator_login text NOT NULL CHECK (operator_login <> runtime_login),
  initial_owner text CHECK (initial_owner ~ '^[1-9][0-9]{0,19}$'),
  profile_digest text,
  stage text NOT NULL CHECK (stage IN ('core','configured','installed','ready')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (stage NOT IN ('core','configured') OR initial_owner IS NOT NULL),
  CHECK ((stage='core') = (profile_digest IS NOT NULL))
);
REVOKE ALL ON SCHEMA culina_setup FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA culina_setup FROM PUBLIC;
