CREATE TABLE manager_accounts (
 github_id text PRIMARY KEY CHECK (github_id ~ '^[0-9]+$'),
 role text NOT NULL CHECK (role IN ('owner','manager','employee')),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE locations (
 id text PRIMARY KEY, name text NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE TABLE ingredient_catalog (
 id text PRIMARY KEY, name text NOT NULL, unit text NOT NULL,
 par_level numeric CHECK (par_level >= 0),
 reorder_point numeric CHECK (reorder_point >= 0),
 CHECK (reorder_point <= par_level)
);
CREATE TABLE inventory_balances (
 ingredient_id text REFERENCES ingredient_catalog(id),
 location_id text REFERENCES locations(id),
 quantity numeric CHECK (quantity >= 0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (ingredient_id,location_id)
);
CREATE TABLE inventory_transactions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id),
 location_id text NOT NULL REFERENCES locations(id),
 actor_id text NOT NULL REFERENCES manager_accounts(github_id),
 kind text NOT NULL CHECK (kind IN ('count','receive','use','waste','transfer_in','transfer_out','adjust')),
 quantity_delta numeric NOT NULL,
 quantity_after numeric NOT NULL CHECK (quantity_after >= 0),
 reason text NOT NULL CHECK (length(trim(reason)) > 0),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_transactions_lookup ON inventory_transactions(ingredient_id,location_id,created_at DESC);

ALTER TABLE inventory_transactions ADD COLUMN quantity_before numeric;
ALTER TABLE inventory_transactions ADD COLUMN operation_id uuid;
CREATE INDEX inventory_operation_lookup ON inventory_transactions(operation_id);

-- Inventory and purchasing.
CREATE TABLE suppliers (
 id uuid PRIMARY KEY,
 name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
 contact_name text NOT NULL DEFAULT '' CHECK (length(contact_name) <= 120),
 email text NOT NULL DEFAULT '' CHECK (length(email) <= 254),
 phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
 website text NOT NULL DEFAULT '' CHECK (length(website) <= 300),
 delivery_notes text NOT NULL DEFAULT '' CHECK (length(delivery_notes) <= 500),
 notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX suppliers_name_unique ON suppliers (lower(btrim(name)));

CREATE TABLE supplier_ingredients (
 supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 supplier_sku text NOT NULL DEFAULT '' CHECK (length(supplier_sku) <= 100),
 PRIMARY KEY(supplier_id,ingredient_id)
);
CREATE INDEX supplier_ingredients_by_ingredient ON supplier_ingredients(ingredient_id);
CREATE TABLE ingredient_supplier_preferences (
 ingredient_id text PRIMARY KEY REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
 FOREIGN KEY(supplier_id,ingredient_id) REFERENCES supplier_ingredients(supplier_id,ingredient_id) ON DELETE RESTRICT
);
CREATE INDEX ingredient_supplier_preferences_supplier ON ingredient_supplier_preferences(supplier_id);

CREATE TABLE purchase_orders (
 id uuid PRIMARY KEY,
 supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
 destination_location_id text NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','partially_received','received','cancelled')),
 expected_at date,
 submitted_at timestamptz,
 notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
 created_by text NOT NULL REFERENCES manager_accounts(github_id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_orders_supplier_status ON purchase_orders(supplier_id,status,created_at DESC);
CREATE TABLE purchase_order_items (
 id uuid PRIMARY KEY,
 purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 quantity_ordered numeric(14,3) NOT NULL CHECK (quantity_ordered > 0),
 quantity_received numeric(14,3) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0 AND quantity_received <= quantity_ordered),
 unit_price numeric(14,4) CHECK (unit_price >= 0),
 currency_code char(3) NOT NULL DEFAULT 'USD' CHECK (currency_code ~ '^[A-Z]{3}$'),
 UNIQUE(purchase_order_id,ingredient_id)
);
CREATE INDEX purchase_order_items_by_ingredient ON purchase_order_items(ingredient_id);

-- Purchasing status history.
CREATE TABLE purchase_order_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
 actor_id text NOT NULL REFERENCES manager_accounts(github_id) ON DELETE RESTRICT,
 action text NOT NULL CHECK (action IN ('created','draft_updated','submitted','cancelled')),
 previous_status text CHECK (previous_status IN ('draft','submitted','partially_received','received','cancelled')),
 next_status text NOT NULL CHECK (next_status IN ('draft','submitted','partially_received','received','cancelled')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_order_events_by_order ON purchase_order_events(purchase_order_id,created_at DESC,id DESC);

-- Inventory and purchasing.
-- quantities, stock targets and audit history. PO quantities and their prices stay in
-- their original purchasing units, snapshotted on each PO line.
ALTER TABLE ingredient_catalog ADD COLUMN unit_dimension text;
ALTER TABLE ingredient_catalog ADD COLUMN preferred_unit text;
ALTER TABLE ingredient_catalog ADD COLUMN package_unit text;
ALTER TABLE purchase_order_items ADD COLUMN order_unit text;
ALTER TABLE inventory_transactions ADD COLUMN entered_quantity numeric;
ALTER TABLE inventory_transactions ADD COLUMN entered_unit text;

ALTER TABLE ingredient_catalog ALTER COLUMN unit_dimension SET NOT NULL;
ALTER TABLE ingredient_catalog ALTER COLUMN preferred_unit SET NOT NULL;
ALTER TABLE ingredient_catalog ADD CONSTRAINT ingredient_dimension_valid
 CHECK ((unit='g' AND unit_dimension='mass') OR
        (unit='L' AND unit_dimension='volume') OR
        (unit='each' AND unit_dimension='count'));
ALTER TABLE ingredient_catalog ADD CONSTRAINT preferred_unit_valid CHECK (
 (unit_dimension='mass' AND preferred_unit IN ('g','kg','oz','lb')) OR
 (unit_dimension='volume' AND preferred_unit IN ('L','mL','fl oz','cup','pint','quart','gallon')) OR
 (unit_dimension='count' AND preferred_unit IN ('each','piece','14 oz can','12 oz can'))
);
ALTER TABLE ingredient_catalog ADD CONSTRAINT package_unit_valid CHECK (package_unit IS NULL OR (unit_dimension='count' AND package_unit IN ('piece','14 oz can','12 oz can')));
ALTER TABLE purchase_order_items ALTER COLUMN order_unit SET NOT NULL;
ALTER TABLE inventory_transactions ADD CONSTRAINT entered_unit_present
 CHECK ((entered_quantity IS NULL) = (entered_unit IS NULL));

-- Scan-assisted physical inventory counts: scan into a draft and apply only on review.
CREATE TABLE barcode_packages (
 barcode text PRIMARY KEY CHECK (length(barcode) BETWEEN 4 AND 80 AND barcode ~ '^[A-Za-z0-9._-]+$'),
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 package_quantity numeric(16,6) NOT NULL CHECK(package_quantity > 0),
 package_unit text NOT NULL,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX barcode_packages_ingredient_idx ON barcode_packages(ingredient_id);
CREATE TABLE inventory_count_sessions (
 id uuid PRIMARY KEY,
 location_id text NOT NULL REFERENCES locations(id) ON DELETE RESTRICT,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed','cancelled')),
 actor_id text NOT NULL REFERENCES manager_accounts(github_id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz,
 notes text NOT NULL DEFAULT '' CHECK(length(notes) <= 500)
);
CREATE INDEX inventory_count_sessions_recent ON inventory_count_sessions(created_at DESC);
CREATE TABLE inventory_count_scans (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES inventory_count_sessions(id) ON DELETE RESTRICT,
 barcode text NOT NULL,
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 package_quantity numeric(16,6) NOT NULL CHECK(package_quantity > 0),
 package_unit text NOT NULL,
 quantity_base numeric NOT NULL CHECK(quantity_base > 0),
 scanned_at timestamptz NOT NULL DEFAULT now(),
 reversed_at timestamptz,
 CONSTRAINT scan_undo_valid CHECK(reversed_at IS NULL OR reversed_at>=scanned_at)
);
CREATE INDEX inventory_count_scans_session_idx ON inventory_count_scans(session_id,ingredient_id,scanned_at DESC);
CREATE TABLE inventory_count_manual (
 session_id uuid NOT NULL REFERENCES inventory_count_sessions(id) ON DELETE RESTRICT,
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 entered_quantity numeric(16,6) NOT NULL CHECK(entered_quantity>=0),
 entered_unit text NOT NULL,
 quantity_base numeric NOT NULL CHECK(quantity_base>=0),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(session_id,ingredient_id)
);
CREATE TABLE inventory_count_applied (
 session_id uuid NOT NULL REFERENCES inventory_count_sessions(id) ON DELETE RESTRICT,
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id) ON DELETE RESTRICT,
 quantity_before numeric,
 quantity_after numeric NOT NULL CHECK(quantity_after>=0),
 applied_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(session_id,ingredient_id)
);

ALTER TABLE purchase_order_events DROP CONSTRAINT purchase_order_events_action_check;
ALTER TABLE purchase_order_events ADD CONSTRAINT purchase_order_events_action_check CHECK (action IN ('created','draft_updated','submitted','cancelled','delivery_received'));
CREATE TABLE purchase_receipts (
 id uuid PRIMARY KEY,
 purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id),
 actor_id text NOT NULL REFERENCES manager_accounts(github_id),
 reference text NOT NULL CHECK(length(btrim(reference)) BETWEEN 1 AND 120),
 notes text NOT NULL DEFAULT '' CHECK(length(notes)<=1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(purchase_order_id,reference)
);
CREATE TABLE purchase_receipt_items (
 receipt_id uuid NOT NULL REFERENCES purchase_receipts(id),
 order_item_id uuid NOT NULL REFERENCES purchase_order_items(id),
 ingredient_id text NOT NULL REFERENCES ingredient_catalog(id),
 quantity_ordered_unit numeric NOT NULL CHECK(quantity_ordered_unit>0),
 quantity_base numeric NOT NULL CHECK(quantity_base>0),
 order_unit text NOT NULL,
 base_unit text NOT NULL,
 unit_price numeric CHECK(unit_price>=0),
 PRIMARY KEY(receipt_id,order_item_id)
);
CREATE INDEX receipt_ingredient_idx ON purchase_receipt_items(ingredient_id);

-- Preserve ordered quantities and original receipts when stock is corrected or a delivery is cut short.
ALTER TABLE purchase_orders DROP CONSTRAINT purchase_orders_status_check,
 ADD CHECK (status IN ('draft','submitted','partially_received','received','closed','cancelled'));
ALTER TABLE purchase_order_events
 DROP CONSTRAINT purchase_order_events_action_check,
 DROP CONSTRAINT purchase_order_events_previous_status_check,
 DROP CONSTRAINT purchase_order_events_next_status_check,
 ADD CHECK (action IN ('created','draft_updated','submitted','cancelled','delivery_received','remainder_closed','receipt_reversed')),
 ADD CHECK (previous_status IN ('draft','submitted','partially_received','received','closed','cancelled')),
 ADD CHECK (next_status IN ('draft','submitted','partially_received','received','closed','cancelled')),
 ADD COLUMN reason text CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 ADD COLUMN receipt_id uuid REFERENCES purchase_receipts(id),
 ADD CHECK (action NOT IN ('remainder_closed','receipt_reversed') OR reason IS NOT NULL),
 ADD CHECK (action <> 'receipt_reversed' OR receipt_id IS NOT NULL);

-- A unique reversal event doubles as the permanent void marker for the original receipt.
CREATE UNIQUE INDEX receipt_one_reversal ON purchase_order_events(receipt_id) WHERE action='receipt_reversed';
CREATE VIEW active_purchase_receipts AS
 SELECT r.* FROM purchase_receipts r WHERE NOT EXISTS (
  SELECT 1 FROM purchase_order_events e WHERE e.receipt_id=r.id AND e.action='receipt_reversed'
 );

-- Keep the original ingredient ID and unit dimension for every existing relationship.
ALTER TABLE ingredient_catalog
 ADD COLUMN category text NOT NULL DEFAULT 'Uncategorized' CHECK(length(btrim(category)) BETWEEN 1 AND 60),
 ADD COLUMN description text NOT NULL DEFAULT '' CHECK(length(description)<=1000),
 ADD COLUMN storage_guidance text NOT NULL DEFAULT '' CHECK(length(storage_guidance)<=500),
 ADD COLUMN allergens text[] NOT NULL DEFAULT '{}',
 ADD COLUMN allergens_verified boolean NOT NULL DEFAULT false,
 ADD COLUMN archived boolean NOT NULL DEFAULT false,
 ADD COLUMN revision integer NOT NULL DEFAULT 1,
 ADD COLUMN updated_by text REFERENCES manager_accounts(github_id),
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX ingredient_unique_name ON ingredient_catalog(lower(btrim(name)));

ALTER TABLE inventory_count_sessions ADD COLUMN shift_close boolean NOT NULL DEFAULT false;
ALTER TABLE inventory_count_sessions ALTER COLUMN shift_close SET DEFAULT true;
CREATE UNIQUE INDEX one_open_shift_per_owner ON inventory_count_sessions(actor_id)
 WHERE shift_close AND status='open';

-- Kitchen drafts are independent of the public menu and stock ledger.
CREATE TABLE recipe_cards (
  id text PRIMARY KEY,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  archived boolean NOT NULL DEFAULT false,
  body jsonb NOT NULL CHECK (jsonb_typeof(body) = 'object'
    AND length(trim(body->>'name')) > 0 AND jsonb_array_length(body->'lines') > 0),
  photo bytea CHECK (octet_length(photo) <= 400000),
  updated_by text REFERENCES manager_accounts(github_id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Keep foreign references and photos on stable IDs. Printed numbers belong to a category.
ALTER TABLE recipe_cards ADD COLUMN reference text UNIQUE CHECK (reference ~ '^[A-Z]-[0-9]{2}$');

ALTER TABLE recipe_cards ALTER COLUMN reference SET NOT NULL;
