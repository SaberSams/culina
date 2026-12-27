CREATE TABLE production (
 id uuid PRIMARY KEY,
 market_id uuid NOT NULL REFERENCES listings(id),
 product_id uuid NOT NULL REFERENCES listings(id),
 plan jsonb NOT NULL CHECK (jsonb_typeof(plan)='object'),
 actual jsonb CHECK (jsonb_typeof(actual)='object'),
 result jsonb CHECK (jsonb_typeof(result)='object'),
 state text NOT NULL DEFAULT 'planned' CHECK (state IN ('planned','packed','closed','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now(),
 created_by text NOT NULL REFERENCES public.manager_accounts(github_id),
 packed_at timestamptz,
 packed_by text REFERENCES public.manager_accounts(github_id),
 completed_at timestamptz,
 completed_by text REFERENCES public.manager_accounts(github_id),
 CHECK (market_id <> product_id),
 CHECK ((state IN ('packed','closed')) = (actual IS NOT NULL)),
 CHECK ((actual IS NULL) = (packed_at IS NULL)),
 CHECK ((actual IS NULL) = (packed_by IS NULL)),
 CHECK ((state='closed') = (result IS NOT NULL)),
 CHECK ((state IN ('closed','cancelled')) = (completed_at IS NOT NULL)),
 CHECK ((completed_at IS NULL) = (completed_by IS NULL))
);
CREATE INDEX production_history ON production(created_at DESC,id);
