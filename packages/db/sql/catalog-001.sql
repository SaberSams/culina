CREATE TABLE listings (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK (kind IN ('market','product')),
 draft jsonb NOT NULL CHECK (jsonb_typeof(draft)='object'),
 approval jsonb CHECK (jsonb_typeof(approval)='object'),
 visible boolean NOT NULL DEFAULT false,
 revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
 updated_by text NOT NULL REFERENCES public.manager_accounts(github_id),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (visible = (approval IS NOT NULL))
);
CREATE INDEX listings_updated ON listings(updated_at DESC);
