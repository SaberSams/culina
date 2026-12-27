-- PostgreSQL numeric sorts NaN above all finite numbers, so >= 0 alone is insufficient.
-- Validate existing rows too: remediation must be explicit, never silently rewrite stock.
ALTER TABLE inventory_balances ADD CONSTRAINT balance_quantity_finite
 CHECK (quantity >= 0 AND quantity < 'Infinity'::numeric);

ALTER TABLE inventory_transactions ADD CONSTRAINT movement_quantities_valid CHECK (
 quantity_delta > '-Infinity'::numeric AND quantity_delta < 'Infinity'::numeric
 AND quantity_after >= 0 AND quantity_after < 'Infinity'::numeric
 AND (quantity_before IS NULL OR (quantity_before >= 0 AND quantity_before < 'Infinity'::numeric))
 AND (entered_quantity IS NULL OR (entered_quantity >= 0 AND entered_quantity < 'Infinity'::numeric
   AND (kind NOT IN ('receive','use','waste') OR entered_quantity > 0)))
);

-- A fixed-scale numeric silently rounds before CHECK runs (including tiny negatives).
-- Preserve the existing representable range but reject excessive precision instead.
ALTER TABLE barcode_packages ALTER COLUMN package_quantity TYPE numeric;
ALTER TABLE inventory_count_scans ALTER COLUMN package_quantity TYPE numeric;
ALTER TABLE inventory_count_manual ALTER COLUMN entered_quantity TYPE numeric;

ALTER TABLE barcode_packages ADD CONSTRAINT barcode_quantity_finite
 CHECK (package_quantity > 0 AND package_quantity < 10000000000 AND scale(trim_scale(package_quantity)) <= 6);
ALTER TABLE inventory_count_scans ADD CONSTRAINT scan_quantities_finite
 CHECK (package_quantity > 0 AND package_quantity < 10000000000 AND scale(trim_scale(package_quantity)) <= 6
 AND quantity_base > 0 AND quantity_base < 'Infinity'::numeric);
ALTER TABLE inventory_count_manual ADD CONSTRAINT manual_quantities_valid
 CHECK (entered_quantity >= 0 AND entered_quantity < 10000000000 AND scale(trim_scale(entered_quantity)) <= 6
 AND quantity_base >= 0 AND quantity_base < 'Infinity'::numeric);
ALTER TABLE inventory_count_applied ADD CONSTRAINT applied_quantities_valid
 CHECK ((quantity_before IS NULL OR (quantity_before >= 0 AND quantity_before < 'Infinity'::numeric))
 AND quantity_after >= 0 AND quantity_after < 'Infinity'::numeric);

ALTER TABLE purchase_receipt_items ADD CONSTRAINT receipt_quantities_finite
 CHECK (quantity_ordered_unit > 0 AND quantity_ordered_unit < 'Infinity'::numeric
 AND quantity_base > 0 AND quantity_base < 'Infinity'::numeric);
ALTER TABLE purchase_order_items ADD CONSTRAINT order_quantities_finite
 CHECK (quantity_ordered < 'Infinity'::numeric AND quantity_received < 'Infinity'::numeric);
