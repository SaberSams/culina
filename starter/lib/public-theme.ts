/** Public presentation only. Names select reviewed code, never URLs or import paths. */
export type PublicTheme = Readonly<{
  tokens: Readonly<{
    accent: string;
    paper: "cream" | "white";
    heading: "system" | "serif";
  }>;
  slots: Readonly<{
    hero: "classic" | "centered";
    listings: "grid" | "stack";
  }>;
}>;

export type ThemeOptions = { readonly [K in keyof PublicTheme]?: Partial<PublicTheme[K]> };

export const defaultTheme: PublicTheme = Object.freeze({
  tokens: Object.freeze({ accent: "#146452", paper: "cream", heading: "system" }),
  slots: Object.freeze({ hero: "classic", listings: "grid" }),
});

function fields(input: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(input))
  )
    return null;
  const values: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== "string" || !keys.includes(key)) return null;
    const field = Object.getOwnPropertyDescriptor(input, key);
    if (!field?.enumerable || !("value" in field) || field.value === undefined) return null;
    values[key] = field.value;
  }
  return values;
}

/** Missing fields inherit defaults. Reject the entire customization on invalid input. */
export function resolvePublicTheme(input: unknown = defaultTheme): PublicTheme {
  const root = fields(input, ["tokens", "slots"]);
  if (!root) return defaultTheme;
  const tokens = fields(
    root.tokens === undefined ? {} : root.tokens,
    Object.keys(defaultTheme.tokens),
  );
  const slots = fields(root.slots === undefined ? {} : root.slots, Object.keys(defaultTheme.slots));
  if (!tokens || !slots) return defaultTheme;
  const { accent, paper, heading } = { ...defaultTheme.tokens, ...tokens };
  const { hero, listings } = { ...defaultTheme.slots, ...slots };
  if (
    typeof accent !== "string" ||
    !/^#[a-f0-9]{6}$/i.test(accent) ||
    (paper !== "cream" && paper !== "white") ||
    (heading !== "system" && heading !== "serif") ||
    (hero !== "classic" && hero !== "centered") ||
    (listings !== "grid" && listings !== "stack")
  )
    return defaultTheme;
  return Object.freeze({
    tokens: Object.freeze({ accent: accent.toLowerCase(), paper, heading }),
    slots: Object.freeze({ hero, listings }),
  });
}

export type BrandImage = Readonly<{ id: string; alt: string }>;
export type Branding = Readonly<
  Pick<PublicTheme["tokens"], "paper" | "heading"> & { logo?: BrandImage; hero?: BrandImage }
>;
export function assetPath(id: string) {
  if (
    typeof id !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)
  )
    throw Error("Invalid image identifier");
  return "/brand/" + id;
}

export const weekdays = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
export function socialProfile(link: string, network: "instagram" | "facebook") {
  const match =
    /^https:\/\/(?:www\.)?(instagram|facebook)\.com\/([a-z0-9_][a-z0-9._-]{0,79})\/?$/i.exec(link);
  if (!match || match[1]!.toLowerCase() !== network || match[2]!.includes(".."))
    throw Error("Invalid social profile");
  return "https://www." + network + ".com/" + match[2];
}
