/** Scales kitchen measurements from the original card, never from a rounded preview. */
import { UNIT_FACTORS } from "@sabersams/culina-core/units";
const fractions = {
  "¼": "1/4",
  "½": "1/2",
  "¾": "3/4",
  "⅓": "1/3",
  "⅔": "2/3",
  "⅛": "1/8",
  "⅜": "3/8",
  "⅝": "5/8",
  "⅞": "7/8",
  "⅙": "1/6",
  "⅚": "5/6",
};
const mass = {
  lb: "lb",
  lbs: "lb",
  pound: "lb",
  pounds: "lb",
  oz: "oz",
  ounce: "oz",
  ounces: "oz",
  kg: "kg",
  g: "g",
  grams: "g",
  gram: "g",
};
export function decimal(n) {
  return String(Number(n.toFixed(4)) || Number(n.toPrecision(3)));
}
function measurement(text) {
  const normalized = text.replace(/[¼½¾⅓⅔⅛⅜⅝⅞⅙⅚]/gu, (x) => " " + fractions[x]).trim();
  const m = normalized.match(/^(?:(?:(\d+)[ -]+)?(\d+)\/(\d+)|(\d*\.?\d+))\s*(.*)$/);
  if (!m) return null;
  const value = m[4] ? Number(m[4]) : Number(m[1] || 0) + Number(m[2]) / Number(m[3]);
  const unit = m[5];
  // Reject ranges, alternate amounts and instructions instead of guessing which numbers to change.
  if (
    !Number.isFinite(value) ||
    value <= 0 ||
    !/^([a-zA-Z]+(?: [a-zA-Z]+)?|#\d+)?$/.test(unit) ||
    /\b(per|to|or|and|each serving)\b/i.test(unit)
  )
    return null;
  return { value, unit };
}
function scaled(text, factor) {
  const m = measurement(text);
  if (!m) return null;
  const n = decimal(m.value * factor);
  const unit = m.unit.replace(
    /^(cup|piece|gallon|order|preportioned container)s?$/i,
    (_, base) => base + (n === "1" ? "" : "s"),
  );
  return [n, unit].filter(Boolean).join(" ");
}
export function scaleLine(line, factor) {
  const text = line.amount;
  if (factor === 1 || line.stage === "serving" || /\bper\b/i.test(text)) return text;
  const choices = text.split(" / ");
  if (choices.length === 2) {
    const parts = choices.map((x) => scaled(x, factor));
    return parts.every(Boolean) ? parts.join(" / ") : text;
  }
  const [, prefix, value, tail] = text.match(/^(To )?([^;]+)(;.*)?$/i) || [];
  const result = value && scaled(value, factor);
  return result ? (prefix || "") + result + (tail || "") : text;
}
export function weightTargets(body) {
  const targets = [];
  for (const line of body.lines) {
    const m = measurement(line.amount);
    const unit = m && mass[m.unit.toLowerCase()];
    if (unit && line.stage !== "serving" && !line.recipeId)
      targets.push({ label: line.label, value: m.value, unit });
  }
  // The marinade cards describe the protein weight in their portion instructions.
  const total = body.portion.match(/per [\d.]+ lb (.+?) \(([\d.]+) lb total\)$/i);
  if (total && Number(total[2]) > 0)
    targets.unshift({ label: total[1], value: Number(total[2]), unit: "lb" });
  return targets;
}
export function packageFactor(target, weight, unit) {
  return (
    (Number(weight) * Number(UNIT_FACTORS[unit].factor)) /
    (target.value * Number(UNIT_FACTORS[target.unit].factor))
  );
}
export function batch(body, factor) {
  if (factor === 1) return body;
  const multiply = (n) => decimal(Number(n) * factor);
  let portion = body.portion;
  let yieldText = body.yield;
  if (/^4 equal (marinade|dressing) containers/.test(yieldText)) {
    // Keep four containers, adjusting how much product each container covers.
    portion = portion.replace(
      /(per )([\d.]+)( lb .+? \()([\d.]+)( lb total\))$/,
      (_, a, b, c, d, e) => a + multiply(b) + c + multiply(d) + e,
    );
  } else if (
    /^(Target |About |Up to )?\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)? (?:oz cooked|fl oz|cups (?:cooked|dressed|brewed)|gallons? base|orders? \()/i.test(
      yieldText,
    )
  ) {
    yieldText = yieldText
      .replace(
        /\d+(?:\.\d+)?(?=–| (?:oz|fl oz|portions|cups|entree portions|gallons?|drinks|orders?|pieces)\b)/g,
        multiply,
      )
      .replace(
        /([\d.]+) (gallon|order)s?\b/g,
        (_, n, unit) => n + " " + unit + (n === "1" ? "" : "s"),
      );
  } else {
    yieldText = scaled(yieldText, factor) || decimal(factor) + " × (" + yieldText + ")";
  }
  return {
    ...body,
    yield: yieldText,
    portion,
    lines: body.lines.map((l) => ({ ...l, amount: scaleLine(l, factor) })),
  };
}
