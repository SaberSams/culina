import { estimate, margin, pacificDay, validDay } from "./index.js";
import { unitDefinition } from "@sabersams/culina-core/units";
import { field, InputError, scopedQuery } from "@sabersams/culina-catalog/listings";

export const priceRows = `SELECT p.ingredient_id AS "ingredientId",i.name,i.archived,to_char(p.effective,'YYYY-MM-DD') AS date,
 p.quantity::text AS quantity,p.unit,p.dollars::text AS dollars,'USD' AS currency,p.source,p.sequence_no
 FROM __operations__.ingredient_prices p JOIN public.ingredient_catalog i ON i.id=p.ingredient_id`;
export function priceBook(run, schema) {
  const query = scopedQuery(run, schema);
  const history = () => query(priceRows + " ORDER BY p.effective DESC,p.sequence_no DESC");
  async function record(actor, form) {
    const date = field(form, "date", 10),
      quantity = field(form, "quantity", 17),
      unit = field(form, "unit", 20),
      dollars = field(form, "dollars", 13);
    if (!validDay(date) || date > pacificDay())
      throw new InputError("Choose a valid purchase date through today.");
    if (
      !/^\d{1,10}(?:\.\d{1,6})?$/.test(quantity) ||
      Number(quantity) <= 0 ||
      !/^\d{1,10}(?:\.\d{1,2})?$/.test(dollars)
    )
      throw new InputError("Enter a positive quantity and a nonnegative total in USD.");
    const dimension = unitDefinition(unit).dimension;
    const rows = await query(
      `INSERT INTO __operations__.ingredient_prices(id,ingredient_id,effective,quantity,unit,dollars,source,recorded_by)
 SELECT $1,i.id,$3,$4,$5,$6,$7,$8 FROM ingredient_catalog i WHERE i.id=$2 AND NOT i.archived AND i.unit_dimension=$9
 AND ($9<>'count' OR $5='each' OR $5=i.preferred_unit OR $5=i.package_unit)
 AND EXISTS(SELECT FROM manager_accounts WHERE github_id=$8 AND active AND role='owner' FOR SHARE)
 ON CONFLICT(id) DO NOTHING RETURNING id`,
      [
        form.get("id"),
        field(form, "ingredient", 200),
        date,
        quantity,
        unit,
        dollars,
        field(form, "source"),
        actor,
        dimension,
      ],
    );
    if (!rows.length)
      throw new InputError(
        "Check the ingredient and unit, owner access or a duplicate submission.",
      );
  }
  return { history, record };
}
/** Preserve the calculation and list prices with each plan. Older batches stay unpriced. */
export function freezeCosts(source, runs) {
  const report = estimate(source.cards, source.quotes, source.id, source.day, runs);
  return {
    ...report,
    prices: source.product.variants.map(({ units, priceCents }) => ({ units, priceCents })),
  };
}
export function performance(costing, sales) {
  if (!costing || costing.cents === null) return null;
  let revenue = 0;
  for (const sale of sales) {
    if (!sale.count) continue;
    const price = costing.prices.find((p) => p.units === sale.units)?.priceCents;
    if (!Number.isSafeInteger(price) || price < 0) return null;
    revenue += price * sale.count;
  }
  if (!Number.isSafeInteger(revenue)) return null;
  const result = margin(costing.cents, 1, 1, revenue);
  return result ? { revenue, ...result } : null;
}

/** Use recorded quantities and original prices. Reversed receipts are excluded at every cutoff. */
export async function receiptPrices(sql, locationId, timeZone = "America/Los_Angeles") {
  return sql`SELECT li.ingredient_id AS "ingredientId", i.name,i.archived,
 to_char(r.created_at AT TIME ZONE ${timeZone},'YYYY-MM-DD') AS date,
 CASE WHEN li.order_unit LIKE '% can' THEN li.order_unit ELSE li.base_unit END AS unit,
 li.quantity_base::text AS quantity, (li.quantity_ordered_unit * li.unit_price)::text AS dollars,
 o.currency_code AS currency, s.name || ' · ' || r.reference AS source,
 li.order_unit AS "orderUnit",li.quantity_ordered_unit::text AS "orderedQuantity",li.unit_price::text AS "unitPrice"
 FROM active_purchase_receipts r JOIN purchase_receipt_items li ON li.receipt_id=r.id
 JOIN purchase_order_items o ON o.id=li.order_item_id
 JOIN purchase_orders po ON po.id=r.purchase_order_id
 JOIN suppliers s ON s.id=po.supplier_id JOIN ingredient_catalog i ON i.id=li.ingredient_id
 WHERE po.destination_location_id=${locationId} ORDER BY r.created_at DESC,r.id DESC`;
}
