// Follow each subrecipe once, including shared bases used by multiple sauces.
export function allergensFor(body, cards, stock) {
  const names = new Set(),
    pending = new Set(),
    visited = new Set();
  function visit(recipe) {
    for (const line of recipe.lines) {
      if (line.recipeId) {
        if (visited.has(line.recipeId)) continue;
        visited.add(line.recipeId);
        const child = cards.find((r) => r.id === line.recipeId);
        if (!child || child.archived) pending.add(line.label);
        if (child) visit(child.body);
      } else if (line.ingredientId) {
        const item = stock.find((i) => i.id === line.ingredientId);
        if (!item?.allergens_verified || item.archived) pending.add(item?.name || line.label);
        item?.allergens.forEach((x) => names.add(x));
      } else pending.add(line.label);
    }
  }
  visit(body);
  return { names: [...names].sort(), pending: [...pending].sort() };
}

// Retain the kitchen shorthand after removing the old number from a printed label.
export function lineLabel(line, cards) {
  if (!line.recipeId) return line.label;
  const child = cards.find((c) => c.id === line.recipeId);
  if (!child) return line.label;
  const text = line.label.replace(/^[A-Z]-?\d{2}\s+/, "");
  return child.reference + " " + text;
}
