import { withTransaction, requireActiveOwner } from "./transaction.js";
import { randomUUID } from "node:crypto";
import type { KitchenSettings, PoolClient } from "./driver.js";
/** Owner recipe persistence, revision checks and validation of the kitchen dependency graph. */

export type Line = {
  ingredientId: string;
  recipeId: string;
  stage: string;
  label: string;
  amount: string;
};
export type Body = {
  name: string;
  category: string;
  yield: string;
  portion: string;
  equipment: string;
  prep: string;
  cook: string;
  lines: Line[];
  steps: string[];
  method: string;
  storage: string;
  notes: string;
  allergenNote: string;
};
export type Card = {
  reference: string;
  id: string;
  revision: number;
  archived: boolean;
  body: Body;
  has_photo: boolean;
};
export type Change = {
  intent: "create" | "edit" | "archive" | "restore";
  id: string;
  revision: number;
  body: Body;
  photo?: string | null;
};
export class RecipeError extends Error {}
export function createRecipes({ db, categories, recipeLock }: KitchenSettings) {
  async function listCards() {
    const sql = db.sql();
    return (await sql`SELECT id,reference,revision,archived,body,photo IS NOT NULL AS has_photo FROM recipe_cards ORDER BY lower(body->>'name'),id`) as Card[];
  }
  async function readPhoto(id: string) {
    const sql = db.sql();
    const [row] = await sql`SELECT photo FROM recipe_cards WHERE id=${id} AND NOT archived`;
    return row?.photo as Buffer | undefined;
  }
  function field(value: unknown, max: number, required = false) {
    if (typeof value !== "string" || value.length > max || (required && !value.trim()))
      throw new RecipeError("Check the required card fields and text lengths.");
    return value.trim();
  }
  function minutes(value: string) {
    if (value !== "" && !/^\d{1,5}$/.test(value))
      throw new RecipeError("Use whole minutes for prep and cooking.");
    return value;
  }
  function validate(b: Body): Body {
    if (!categories.includes(b?.category)) throw new RecipeError("Choose a recipe category.");
    if (
      !Array.isArray(b?.lines) ||
      !b.lines.length ||
      b.lines.length > 100 ||
      !Array.isArray(b.steps) ||
      !b.steps.length ||
      b.steps.length > 100
    )
      throw new RecipeError("Include 1–100 ingredients and 1–100 steps.");
    return {
      name: field(b.name, 120, true),
      category: field(b.category, 60, true),
      yield: field(b.yield, 300, true),
      portion: field(b.portion, 300),
      equipment: field(b.equipment, 1000),
      prep: minutes(field(b.prep, 5)),
      cook: minutes(field(b.cook, 5)),
      storage: field(b.storage, 2000),
      notes: field(b.notes, 2000),
      method: field(b.method, 20000),
      allergenNote: field(b.allergenNote, 1000),
      steps: b.steps.map((s) => field(s, 1000, true)),
      lines: b.lines.map((l) => {
        const ingredientId = field(l?.ingredientId, 200),
          recipeId = field(l.recipeId, 200),
          stage = field(l.stage, 40);
        if ((ingredientId && recipeId) || (!ingredientId && !recipeId && stage !== "serving"))
          throw new RecipeError("Choose a stock ingredient or recipe.");
        return {
          ingredientId,
          recipeId,
          stage,
          label: field(l.label, 160, true),
          amount: field(l.amount, 120, true),
        };
      }),
    };
  }
  async function checkLinks(c: PoolClient, id: string, body: Body, cards: Card[]) {
    const ids = new Set<string>();
    const graph = new Map(cards.map((r) => [r.id, r]));
    const seen = new Set<string>();
    function visit(b: Body) {
      for (const { recipeId, ingredientId } of b.lines) {
        if (ingredientId) ids.add(ingredientId);
        if (!recipeId) continue;
        if (recipeId === id)
          throw new RecipeError("A recipe cannot include itself, even through another recipe.");
        if (seen.has(recipeId)) continue;
        const child = graph.get(recipeId);
        if (!child || child.archived)
          throw new RecipeError("Replace or restore the missing recipe.");
        seen.add(recipeId);
        visit(child.body);
      }
    }
    visit(body);
    if (ids.size) {
      const found = await c.query(
        "SELECT id FROM ingredient_catalog WHERE id=ANY($1::text[]) AND NOT archived FOR SHARE",
        [[...ids]],
      );
      if (found.rowCount !== ids.size)
        throw new RecipeError("Replace or restore missing or archived ingredients before saving.");
    }
  }
  function jpeg(data: string | null) {
    if (!data) return null;
    const photo = Buffer.from(data, "base64");
    if (
      photo.length > 400000 ||
      photo.subarray(0, 3).toString("hex") !== "ffd8ff" ||
      photo.subarray(-2).toString("hex") !== "ffd9"
    )
      throw new RecipeError("Use a JPEG photo under 400 KB.");
    return photo;
  }
  async function write(c: PoolClient, change: Change, actor: string) {
    const { intent, revision, photo } = change;
    if (!["create", "edit", "archive", "restore"].includes(intent))
      throw new RecipeError("Unknown action.");
    // Serialize graph edits so concurrent A → B and B → A saves cannot both pass.
    await c.query("SELECT pg_advisory_xact_lock($1,112)", [recipeLock]);
    const cards: Card[] = (
      await c.query(
        "SELECT id,reference,body,revision,archived,photo IS NOT NULL AS has_photo FROM recipe_cards",
      )
    ).rows as Card[];
    const create = intent === "create";
    const id = create ? "R-" + randomUUID().slice(0, 8).toUpperCase() : field(change.id, 200, true);
    const current = cards.find((x) => x.id === id);
    if (
      !create &&
      (!current || current.revision !== revision || current.archived !== (intent === "restore"))
    )
      throw new RecipeError("This recipe changed. Reload before saving.");
    const archive = intent === "archive";
    if (archive) {
      const parent = cards.find((r) => !r.archived && r.body.lines.some((l) => l.recipeId === id));
      if (parent)
        throw new RecipeError("Still used by " + parent.body.name + ". Remove the link first.");
    }
    const editing = create || intent === "edit";
    const body = editing ? validate(change.body) : current!.body;
    if (!archive) await checkLinks(c, id, body, cards);
    const image = editing && photo !== undefined ? jpeg(photo) : null;
    const result = create
      ? await c.query(
          "INSERT INTO recipe_cards(id,body,updated_by,photo) VALUES($1,$2,$3,$4) RETURNING id,reference,revision,archived,body,photo IS NOT NULL AS has_photo",
          [id, JSON.stringify(body), actor, image],
        )
      : await c.query(
          `UPDATE recipe_cards SET body=$2,updated_by=$3,archived=$4,revision=revision+1,updated_at=now(),
 photo=CASE WHEN $5 THEN $6::bytea ELSE photo END WHERE id=$1 AND revision=$7 RETURNING id,reference,revision,archived,body,photo IS NOT NULL AS has_photo`,
          [
            id,
            JSON.stringify(body),
            actor,
            archive,
            editing && photo !== undefined,
            image,
            revision,
          ],
        );
    if (!result.rowCount) throw new RecipeError("Reload this recipe before saving.");
    return result.rows[0] as Card;
  }
  async function saveCard(change: Change, actor: string) {
    try {
      return await withTransaction(db, async (c) => {
        await requireActiveOwner(c, actor, () => new RecipeError("An active owner is required."));
        return write(c, change, actor);
      });
    } catch (error) {
      if ((error as { code?: string }).code === "P1200")
        throw new RecipeError(
          "This category has used all numbers from 00 to 99. Archived numbers remain reserved.",
        );
      throw error;
    }
  }

  return { listCards, readPhoto, saveCard };
}
