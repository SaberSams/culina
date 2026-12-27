CREATE OR REPLACE FUNCTION number_recipe_card() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 prefix text := upper(left(trim(NEW.body->>'category'),1));
BEGIN
 IF TG_OP='UPDATE' AND OLD.reference IS NOT NULL AND left(OLD.reference,1)=prefix THEN
   NEW.reference := OLD.reference;
   RETURN NEW;
 END IF;
 PERFORM pg_advisory_xact_lock(1129663561,112);
 IF TG_OP='INSERT' THEN
   -- Re-running the seed must also work after the last number has been taken.
   SELECT reference INTO NEW.reference FROM recipe_cards WHERE id=NEW.id;
   IF NEW.reference IS NOT NULL THEN RETURN NEW; END IF;
   IF NEW.id ~ '^[A-Z][0-9]{2}$' AND left(NEW.id,1)=prefix THEN
     NEW.reference := prefix||'-'||right(NEW.id,2);
     IF NOT EXISTS (SELECT FROM recipe_cards WHERE reference=NEW.reference) THEN RETURN NEW; END IF;
   END IF;
 END IF;
 SELECT prefix||'-'||lpad(n::text,2,'0') INTO NEW.reference
 FROM generate_series(0,99) n
 WHERE NOT EXISTS (SELECT FROM recipe_cards WHERE reference=prefix||'-'||lpad(n::text,2,'0'))
 ORDER BY n LIMIT 1;
 IF NEW.reference IS NULL THEN
   RAISE EXCEPTION 'All recipe numbers in use' USING ERRCODE='P1200';
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER assign_recipe_reference BEFORE INSERT OR UPDATE ON recipe_cards
 FOR EACH ROW EXECUTE FUNCTION number_recipe_card();

-- This business has one writable stock location. Preserve other locations for history.
ALTER TABLE locations ADD CONSTRAINT location_active_key UNIQUE (id,active);
CREATE TABLE culina_stock_location (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 location_id text UNIQUE NOT NULL,
 active boolean NOT NULL DEFAULT true CHECK(active),
 FOREIGN KEY(location_id,active) REFERENCES locations(id,active)
);

CREATE FUNCTION enforce_stock_location() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM public.culina_stock_location
   WHERE location_id = (to_jsonb(NEW)->>TG_ARGV[0])) THEN
   RAISE EXCEPTION 'Expected primary stock location' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER check_balance_location BEFORE INSERT OR UPDATE ON inventory_balances
 FOR EACH ROW EXECUTE FUNCTION enforce_stock_location('location_id');
CREATE TRIGGER check_count_location BEFORE INSERT OR UPDATE ON inventory_count_sessions
 FOR EACH ROW EXECUTE FUNCTION enforce_stock_location('location_id');
CREATE TRIGGER check_order_location BEFORE INSERT OR UPDATE ON purchase_orders
 FOR EACH ROW EXECUTE FUNCTION enforce_stock_location('destination_location_id');
CREATE TRIGGER check_movement_location BEFORE INSERT OR UPDATE ON inventory_transactions
 FOR EACH ROW EXECUTE FUNCTION enforce_stock_location('location_id');
ALTER TABLE inventory_transactions ADD CONSTRAINT no_stock_transfers
 CHECK(kind NOT IN ('transfer_in','transfer_out')) NOT VALID;
