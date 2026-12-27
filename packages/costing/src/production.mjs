import { priceRows, freezeCosts } from "./prices.mjs";
import { scaleLine } from "@sabersams/culina-kitchen/recipe-scale";
import { InputError, scopedQuery } from "@sabersams/culina-catalog/listings";

/** Only count finished pieces. Package counts and physical counts never share units. */
function count(form, key, positive = false) {
  const raw = form.get(key);
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw) || (positive && Number(raw) === 0))
    throw new InputError(
      positive
        ? "Enter a positive whole number."
        : "Fill in each count with a whole number, including zeros.",
    );
  return Number(raw);
}
function packs(form, sizes) {
  return sizes.map(({ units, label }) => ({ units, label, count: count(form, "pack" + units) }));
}
function pieces(items) {
  return items.reduce((sum, item) => sum + item.units * item.count, 0);
}
function checkLimit(n) {
  if (n > 999999) throw new InputError("Split runs larger than 999,999 pieces.");
}
function makePlan(source, form, packSizes) {
  const { product, market, body, reference } = source;
  const sizes = product.variants;
  if (
    !sizes.length ||
    new Set(sizes.map((v) => v.units)).size !== sizes.length ||
    sizes.some((v) => !packSizes.includes(v.units))
  )
    throw new InputError("Check listing sizes.");
  const planned = packs(form, sizes);
  const samples = count(form, "samples");
  const target = pieces(planned) + samples;
  if (!target) throw new InputError("Plan at least one piece.");
  const perBatch = count(form, "perBatch", true);
  const runs = Math.ceil(target / perBatch),
    expected = runs * perBatch;
  checkLimit(expected);
  const grams = form.get("grams") ? count(form, "grams", true) : null;
  const lines = body.lines.map((line) => {
    const amount = scaleLine(line, runs);
    return { label: line.label, amount, manual: runs > 1 && amount === line.amount };
  });
  return {
    market,
    name: product.name,
    reference,
    recipe: body.name,
    recipeRevision: source.recipe_revision,
    originalYield: body.yield,
    planned,
    samples,
    perBatch,
    target,
    runs,
    expected,
    grams,
    lines,
    steps: body.steps,
  };
}
function packing(plan, form) {
  const prepared = count(form, "prepared", true),
    loose = count(form, "loose"),
    packed = packs(form, plan.planned);
  if (pieces(packed) + loose !== prepared)
    throw new InputError("Packed pieces plus loose pieces must equal the actual yield.");
  return { prepared, loose, packed };
}
function closing(actual, form) {
  const sales = packs(form, actual.packed);
  if (sales.some((p, i) => p.count > actual.packed[i].count))
    throw new InputError("Sales exceed the number packed for a size.");
  const sold = pieces(sales),
    sampled = count(form, "sampled"),
    wasted = count(form, "wasted"),
    remaining = count(form, "remaining");
  const difference = actual.prepared - sold - sampled - wasted - remaining;
  if (difference !== 0)
    throw new InputError(
      difference > 0
        ? difference +
            (difference === 1 ? " piece is unaccounted for." : " pieces are unaccounted for.")
        : -difference +
            (difference === -1 ? " extra piece was counted." : " extra pieces were counted."),
    );
  return { sales, sold, sampled, wasted, remaining };
}
const owner =
  "EXISTS (SELECT FROM public.manager_accounts WHERE github_id=$2 AND active AND role='owner' FOR SHARE)";
function changed() {
  throw new InputError("The record or your access changed. Refresh before continuing.");
}
const columns = "id,market_id,plan,actual,result,state,created_at,completed_at";
export function production(run, schema, packSizes) {
  const query = scopedQuery(run, schema);
  const list = () =>
    query("SELECT " + columns + " FROM __operations__.production ORDER BY created_at DESC,id");
  async function create(actor, form) {
    const id = form.get("id"),
      market = form.get("market"),
      product = form.get("product");
    // Re-read trusted recipe and package details, including the versions shown in the planner.
    const [source] = await query(
      `SELECT m.draft AS market,p.draft->'product' AS product,c.body,c.reference,c.id,c.revision AS recipe_revision,
 to_char(now() AT TIME ZONE 'America/Los_Angeles','YYYY-MM-DD') AS day,
 (SELECT jsonb_agg(jsonb_build_object('id',id,'archived',archived,'body',body,'revision',revision)) FROM recipe_cards) AS cards,
 (SELECT COALESCE(jsonb_agg(q ORDER BY q.sequence_no DESC),'[]'::jsonb) FROM (${priceRows}) q) AS quotes
 FROM __operations__.listings m CROSS JOIN __operations__.listings p
 JOIN public.recipe_cards c ON c.id=p.draft->'product'->>'recipeId' AND NOT c.archived
 WHERE m.kind='market' AND m.id=$1 AND p.kind='product' AND p.id=$2
 AND m.revision=$3 AND p.revision=$4 AND c.revision=$5`,
      [
        market,
        product,
        form.get("marketRevision"),
        form.get("productRevision"),
        form.get("cardRevision"),
      ],
    );
    if (!source) changed();
    const plan = makePlan(source, form, packSizes);
    plan.costing = freezeCosts(source, plan.runs);
    const rows = await query(
      `INSERT INTO __operations__.production(id,created_by,market_id,product_id,plan)
 SELECT $1,$2,m.id,p.id,$5::jsonb FROM __operations__.listings m CROSS JOIN __operations__.listings p
 JOIN public.recipe_cards c ON c.id=p.draft->'product'->>'recipeId' AND NOT c.archived
 WHERE m.id=$3 AND p.id=$4 AND m.revision=$6 AND p.revision=$7 AND c.revision=$8 AND ${owner}
 ON CONFLICT (id) DO NOTHING RETURNING id`,
      [
        id,
        actor,
        market,
        product,
        JSON.stringify(plan),
        form.get("marketRevision"),
        form.get("productRevision"),
        source.recipe_revision,
      ],
    );
    if (!rows.length) changed();
  }
  async function advance(actor, form) {
    const id = form.get("id"),
      intent = form.get("intent");
    const [row] = await query("SELECT " + columns + " FROM __operations__.production WHERE id=$1", [
      id,
    ]);
    if (!row) changed();
    let next,
      actual = row.actual,
      result = null;
    if (intent === "pack" && row.state === "planned") {
      actual = packing(row.plan, form);
      next = "packed";
    } else if (intent === "close" && row.state === "packed") {
      result = closing(actual, form);
      next = "closed";
    } else if (intent === "cancel" && row.state === "planned") {
      next = "cancelled";
    } else changed();
    // One-way transitions are also the concurrency check. A replay cannot replace a count.
    const rows = await query(
      `UPDATE __operations__.production SET state=$3,actual=$4,result=$5,
 packed_by=CASE WHEN $3='packed' THEN $2 ELSE packed_by END,
 packed_at=CASE WHEN $3='packed' THEN now() ELSE packed_at END,
 completed_by=CASE WHEN $3 IN ('closed','cancelled') THEN $2 END,
 completed_at=CASE WHEN $3 IN ('closed','cancelled') THEN now() END
 WHERE id=$1 AND state=$6 AND ${owner} RETURNING id`,
      [
        id,
        actor,
        next,
        actual ? JSON.stringify(actual) : null,
        result ? JSON.stringify(result) : null,
        row.state,
      ],
    );
    if (!rows.length) changed();
  }
  return { list, create, advance };
}
