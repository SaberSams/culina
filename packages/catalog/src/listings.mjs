import { randomUUID } from "node:crypto";
import { approve, reviewStatement, publish } from "./index.js";
import { resolvePrincipal } from "@sabersams/culina-auth";
export class InputError extends Error {}
export function field(form, key, max = 120, optional = false) {
  const value = String(form.get(key) ?? "").trim();
  if ((!value && !optional) || value.length > max)
    throw new InputError("Check the " + key + " field.");
  return value;
}
export function market(form) {
  const date = field(form, "date", 10),
    start = field(form, "start", 5),
    end = field(form, "end", 5);
  if (
    !/^\d{4}-\d\d-\d\d$/.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    ![start, end].every((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)) ||
    start >= end
  )
    throw new InputError("Check the date and opening hours.");
  return { name: field(form, "name"), address: field(form, "address", 250), date, start, end };
}
export function product(form, sizes, prefix) {
  const variants = [];
  for (const units of Object.keys(sizes).map(Number)) {
    const value = field(form, "price" + units, 10, true);
    if (!value) continue;
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(value))
      throw new InputError("Enter prices in dollars and cents.");
    variants.push({
      id: "pack-" + units,
      label: sizes[units],
      units,
      priceCents: Math.round(Number(value) * 100),
      available: !form.has("sold" + units),
    });
  }
  if (!variants.length) throw new InputError("Add a price for at least one size.");
  const draft = {
    id: prefix + randomUUID(),
    recipeId: field(form, "recipe"),
    category: field(form, "category", 60),
    name: field(form, "name"),
    description: field(form, "description", 600),
    variants,
  };
  const claims = ["ingredients", "crossContact", "dietary"]
    .map((kind) => ({ kind, text: field(form, kind, 600, true) }))
    .filter((s) => s.text);
  return { product: draft, claims };
}
export function evidence(cards, stock) {
  return { cards, stock: stock.map((i) => ({ ...i, labelVersion: String(i.revision) })) };
}
export function review(draft, source) {
  const p = draft.product;
  if (!source.cards.some((c) => c.id === p.recipeId && !c.archived))
    throw new InputError("Select an active recipe.");
  let approval = approve(p);
  for (const statement of draft.claims) {
    try {
      approval = reviewStatement(p, approval, statement, source);
    } catch {
      throw new InputError("Verify all linked labels and subrecipes before making statements.");
    }
  }
  return approval;
}
function marketClock(now, timeZone) {
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  // Compare civil minutes on a common scale, independent of the host zone and locale separators.
  function wallTime(instant) {
    const parts = Object.fromEntries(clock.formatToParts(instant).map((p) => [p.type, p.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  }
  const instant = Math.floor(Number(now) / 60000) * 60000;
  const local = wallTime(instant);
  const yesterday = instant - 86400000;
  const previousOffset = wallTime(yesterday) - yesterday;
  return ({ date, end }) => {
    const close = Date.parse(date + "T" + end + "Z");
    if (close <= local) return false;
    // At a backward clock change a closing minute can happen twice. Verify that the
    // earlier offset actually reached this minute before excluding a later closing.
    if (previousOffset <= local - instant) return true;
    const first = close - previousOffset;
    return first > instant || wallTime(first) !== close;
  };
}

export function storefront(rows, source, now = new Date(), timeZone = "America/Los_Angeles") {
  const stillUpcoming = marketClock(now, timeZone);
  const records = [],
    markets = [];
  for (const row of rows) {
    if (row.visible !== true || !row.approval) continue;
    if (row.kind === "market") {
      if (row.approval.reviewed !== true || !row.draft) continue;
      const { name, address, date, start, end } = row.draft;
      if (![name, address, date, start, end].every((value) => typeof value === "string")) continue;
      try {
        const clean = market(new Map(Object.entries({ name, address, date, start, end })));
        if (stillUpcoming(clean)) markets.push(clean);
      } catch (error) {
        if (!(error instanceof InputError)) throw error;
      }
    } else if (
      row.kind === "product" &&
      row.draft?.product &&
      source.cards.some((c) => c.id === row.draft.product.recipeId && c.archived === false)
    ) {
      records.push({ product: row.draft.product, approval: row.approval, visible: true });
    }
  }
  return {
    products: publish(records, source),
    markets: markets.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)),
  };
}
/** Schema and stock location are deployment settings, never form values. */
export function listingStore(run, schema, location) {
  const query = scopedQuery(run, schema);
  const owner = (subject) =>
    resolvePrincipal("github", subject, async (id) => {
      const [row] = await query(
        "SELECT github_id FROM manager_accounts a JOIN culina_stock_location l ON l.location_id=$2 WHERE a.github_id=$1 AND a.active AND a.role='owner'",
        [id.subject, location],
      );
      return row ? { active: true, role: "owner", actorId: row.github_id } : null;
    });
  const list = (onlyPublic = false) =>
    query(
      "SELECT id,kind,draft,approval,visible,revision FROM __operations__.listings WHERE (NOT $1::boolean OR visible) ORDER BY updated_at DESC",
      [onlyPublic],
    );
  async function save(actor, kind, draft, id = "", revision = 0) {
    const values = [id || randomUUID(), kind, JSON.stringify(draft), actor];
    const allowed =
      "EXISTS(SELECT FROM manager_accounts WHERE github_id=$4 AND active AND role='owner' FOR SHARE)";
    const result = id
      ? await query(
          "UPDATE __operations__.listings SET draft=$3,visible=false,approval=NULL,revision=revision+1,updated_at=now(),updated_by=$4 WHERE id=$1 AND kind=$2 AND revision=$5 AND " +
            allowed +
            " RETURNING id",
          [...values, revision],
        )
      : await query(
          "INSERT INTO __operations__.listings(id,kind,draft,updated_by) SELECT $1,$2,$3,$4 WHERE " +
            allowed +
            " RETURNING id",
          values,
        );
    if (!result.length) throw new InputError("Access or draft changed. Refresh before editing.");
    return result[0].id;
  }
  async function change(actor, id, revision, approval) {
    const result = await query(
      "UPDATE __operations__.listings SET visible=$3,approval=$4,revision=revision+1,updated_by=$5,updated_at=now() WHERE id=$1 AND revision=$2 AND EXISTS(SELECT FROM manager_accounts WHERE github_id=$5 AND active AND role='owner' FOR SHARE) RETURNING id",
      [id, revision, !!approval, approval ? JSON.stringify(approval) : null, actor],
    );
    if (!result.length) throw new InputError("Access or draft changed. Refresh before publishing.");
  }
  return { owner, list, save, change };
}

// Only replace the fixed identifier in package SQL. All user data stays parameterized.
export function scopedQuery(run, schema) {
  if (
    typeof schema !== "string" ||
    !/^[a-z][a-z0-9_]{0,62}$/.test(schema) ||
    schema.startsWith("pg_") ||
    schema === "information_schema"
  )
    throw Error("Invalid operations schema");
  return (text, values = []) =>
    run(text.replaceAll("__operations__.", '"' + schema + '".'), values);
}
