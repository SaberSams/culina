-- The revision changes even if a receipt is reversed, a count sets the same
-- quantity or a row is removed and recreated. It carries no ordering semantics.
ALTER TABLE inventory_balances ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION revise_inventory_balance() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
 NEW.revision := gen_random_uuid();
 RETURN NEW;
END $$;
CREATE TRIGGER revise_balance BEFORE UPDATE ON inventory_balances
 FOR EACH ROW EXECUTE FUNCTION revise_inventory_balance();

-- Capture only committed revisions visible when the count opens. Do not backfill
-- old sessions: their opening state is unknowable and they must be recounted.
ALTER TABLE inventory_count_sessions ADD COLUMN opening_revisions jsonb;

CREATE FUNCTION capture_count_revisions() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
 SELECT jsonb_object_agg(ingredient_id,revision) INTO NEW.opening_revisions
 FROM public.inventory_balances WHERE location_id=NEW.location_id;
 RETURN NEW;
END $$;
CREATE TRIGGER capture_count_revisions BEFORE INSERT ON inventory_count_sessions
 FOR EACH ROW EXECUTE FUNCTION capture_count_revisions();
