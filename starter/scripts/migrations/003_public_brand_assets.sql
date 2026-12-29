-- Only the current, re-encoded public images. Revision snapshots retain
-- publication metadata, never source files, embedded metadata or image bytes.
CREATE TABLE culina_config.brand_assets (
  slot text PRIMARY KEY CHECK (slot IN ('logo','hero')),
  id uuid NOT NULL UNIQUE,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152)
);
