-- Configuration is separate from the core and operations structure comparisons.
-- Each committed revision keeps its complete, portable snapshot.
CREATE TABLE culina_config.configuration_audit (
  revision integer PRIMARY KEY CHECK (revision > 0),
  event text NOT NULL DEFAULT 'edit',
  actor text NOT NULL CHECK (length(actor) > 0),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  CHECK ((revision = 1 AND event = 'import') OR
         (revision > 1 AND event = 'edit' AND actor ~ '^[1-9][0-9]*$'))
);

-- Only this pointer moves. A missing head must never select an earlier snapshot.
CREATE TABLE culina_config.business_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  revision integer NOT NULL UNIQUE REFERENCES culina_config.configuration_audit(revision)
    DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE culina_config.module_activation (
  module text PRIMARY KEY,
  enabled boolean NOT NULL,
  revision integer NOT NULL REFERENCES culina_config.business_settings(revision)
    DEFERRABLE INITIALLY DEFERRED
);
