CREATE TABLE ingredient_prices (
 id uuid PRIMARY KEY,
 sequence_no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 ingredient_id text NOT NULL REFERENCES public.ingredient_catalog(id),
 effective date NOT NULL CHECK (isfinite(effective)),
 quantity numeric NOT NULL CHECK (quantity > 0 AND quantity < 10000000000 AND quantity=trunc(quantity,6)),
 unit text NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 20),
 dollars numeric NOT NULL CHECK (dollars >= 0 AND dollars < 10000000000 AND dollars=trunc(dollars,2)),
 source text NOT NULL CHECK (length(trim(source)) BETWEEN 1 AND 120),
 recorded_by text NOT NULL REFERENCES public.manager_accounts(github_id)
);
CREATE INDEX price_history ON ingredient_prices(effective DESC,sequence_no DESC);
