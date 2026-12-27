/** Server-only. Keep products, review records and evidence in a trusted store. */
import { createHash } from "node:crypto";

export type Variant = {
  id: string;
  label: string;
  units: number;
  priceCents: number | null;
  available: boolean;
};
export type Product = {
  id: string;
  recipeId: string;
  name: string;
  description: string;
  category: string;
  variants: readonly Variant[];
  photo?: string;
  badges?: readonly string[];
};
export type StatementKind = "ingredients" | "crossContact" | "dietary";
export type Statement = { kind: StatementKind; text: string };
export type Evidence = {
  cards: readonly {
    id: string;
    revision: number;
    archived: boolean;
    body: { lines: readonly { recipeId: string; ingredientId: string }[] };
  }[];
  stock: readonly {
    id: string;
    revision: number;
    archived: boolean;
    allergens_verified: boolean;
    labelVersion: string;
  }[];
};
export type Approval = { digest: string; statements: readonly (Statement & { digest: string })[] };
export type RecordForPublication = {
  product: Product;
  approval?: Approval | null;
  visible: boolean;
};
export type Listing = {
  id: string;
  name: string;
  description: string;
  category: string;
  variants: Variant[];
  photo?: string;
  badges: string[];
  statements: Statement[];
};
function digest(input: unknown) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}
function text(value: string, max: number) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw Error("Invalid listing text");
  return value.trim();
}
function slug(value: string) {
  if (typeof value !== "string" || !/^[a-z][a-z0-9-]{0,79}$/.test(value))
    throw Error("Invalid public ID");
  return value;
}
function project(product: Product): Listing {
  const id = slug(product.id);
  const recipe = text(product.recipeId, 200);
  if (id === recipe || !Array.isArray(product.variants) || !product.variants.length)
    throw Error("Use a distinct product ID and at least one variant");
  const ids = new Set<string>();
  const variants = Array.from(product.variants, (v: Variant) => {
    const key = slug(v.id);
    if (
      key === recipe ||
      ids.has(key) ||
      typeof v.available !== "boolean" ||
      !Number.isSafeInteger(v.units) ||
      v.units < 1 ||
      (v.priceCents !== null && (!Number.isSafeInteger(v.priceCents) || v.priceCents < 0))
    )
      throw Error("Invalid or duplicate variant");
    ids.add(key);
    return {
      id: key,
      label: text(v.label, 80),
      units: v.units,
      priceCents: v.priceCents,
      available: v.available,
    };
  });
  const photo = product.photo;
  if (
    photo !== undefined &&
    (typeof photo !== "string" || !/^\/products\/[a-z0-9-]+\.(webp|jpg|png)$/.test(photo))
  )
    throw Error("Expected a public product image");
  if (product.badges !== undefined && !Array.isArray(product.badges)) throw Error("Invalid badges");
  return {
    id,
    name: text(product.name, 140),
    category: text(product.category, 80),
    description: text(product.description, 1200),
    variants,
    ...(photo === undefined ? {} : { photo }),
    badges: Array.from(product.badges ?? [], (b) => text(b, 60)),
    statements: [],
  };
}
function fingerprint(product: Product, listing: Listing) {
  return digest(["listing-v1", product.recipeId, listing]);
}
/** Called only after the host authorizes publication of this exact version. */
export function approve(product: Product): Approval {
  return { digest: fingerprint(product, project(product)), statements: [] };
}
function index<T extends { id: string }>(items: readonly T[]) {
  const result = new Map<string, T>();
  for (const item of items) {
    if (!item.id || result.has(item.id)) throw Error("Ambiguous kitchen evidence");
    result.set(item.id, item);
  }
  return result;
}
/** Bind claims to every reachable recipe revision and verified supplier label. */
function evidenceKey(root: string, evidence: Evidence) {
  const cards = index(evidence.cards),
    stock = index(evidence.stock);
  const visiting = new Set<string>(),
    done = new Set<string>(),
    versions: unknown[] = [];
  function visit(id: string) {
    if (done.has(id)) return;
    const card = cards.get(id);
    if (
      !card ||
      card.archived !== false ||
      !Number.isSafeInteger(card.revision) ||
      card.revision < 1 ||
      visiting.has(id) ||
      !card.body.lines.length
    )
      throw Error("Unresolved recipe");
    visiting.add(id);
    versions.push(["card", id, card.revision]);
    for (const line of card.body.lines) {
      if (line.recipeId && !line.ingredientId) {
        visit(line.recipeId);
        continue;
      }
      const item = stock.get(line.ingredientId);
      if (
        line.recipeId ||
        !item ||
        item.archived !== false ||
        item.allergens_verified !== true ||
        !Number.isSafeInteger(item.revision) ||
        item.revision < 1
      )
        throw Error("Unverified ingredient");
      versions.push(["stock", item.id, item.revision, text(item.labelVersion, 200)]);
    }
    visiting.delete(id);
    done.add(id);
  }
  visit(root);
  return digest(versions);
}
function statement(value: Statement): Statement {
  if (!["ingredients", "crossContact", "dietary"].includes(value.kind))
    throw Error("Invalid review kind");
  return { kind: value.kind, text: text(value.text, 1000) };
}
/** Separate explicit review for each kind. A new product approval clears prior claims. */
export function reviewStatement(
  product: Product,
  approval: Approval,
  value: Statement,
  evidence: Evidence,
): Approval {
  const expected = approve(product).digest;
  if (approval.digest !== expected) throw Error("Review the updated product first");
  const clean = statement(value);
  const key = evidenceKey(product.recipeId, evidence);
  return {
    digest: expected,
    statements: [
      ...approval.statements.filter((s) => s.kind !== clean.kind),
      { ...clean, digest: digest([expected, clean, key]) },
    ],
  };
}
/** Rebuild the allowlist even for persisted records. Never spread private input into output. */
export function publish(records: readonly RecordForPublication[], evidence?: Evidence): Listing[] {
  const ids = new Set<string>(),
    listings: Listing[] = [];
  for (const { product, approval, visible } of records) {
    if (visible !== true || !approval) continue;
    const listing = project(product);
    const expected = fingerprint(product, listing);
    if (approval.digest !== expected) continue;
    if (ids.has(listing.id)) throw Error("Duplicate public product ID");
    ids.add(listing.id);
    if (evidence && approval.statements.length) {
      let key: string | undefined;
      try {
        key = evidenceKey(product.recipeId, evidence);
      } catch {
        /* Suppress unsupported statements while keeping the approved product. */
      }
      if (key)
        for (const saved of approval.statements) {
          const clean = statement(saved);
          if (saved.digest === digest([expected, clean, key])) listing.statements.push(clean);
        }
    }
    listings.push(listing);
  }
  return listings;
}
