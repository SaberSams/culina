import { websiteContent, type BusinessSettings } from "./business-settings.ts";
import { weekdays } from "./public-theme.ts";

export function draftLimit(name: string) {
  if (name === "locations") return 2500;
  // All 84 allowed shifts may fall on one day after overnight normalization.
  return weekdays.some((day) => day === name) ? 1100 : 300;
}

export const draftFields = [
  "headline",
  "description",
  "timeZone",
  "email",
  "phone",
  "address",
  "locations",
  "instagram",
  "facebook",
  ...weekdays,
];

// Weekly civil times do not move with the server clock or daylight saving changes.
// Split an overnight shift so the shared validator can detect next-day overlaps.
function shifts(day: number, value: string) {
  if (!value) return [];
  return value.split(",").flatMap((range) => {
    const match = /^([0-9]{2}:[0-9]{2})\s*[-–]\s*([0-9]{2}:[0-9]{2})$/.exec(range.trim());
    if (!match) throw Error("Use 09:00-17:00");
    const opens = match[1]!,
      closes = match[2]!;
    if (closes >= opens) return [{ day, opens, closes }];
    return [
      { day, opens, closes: "24:00" },
      ...(closes === "00:00" ? [] : [{ day: (day % 7) + 1, opens: "00:00", closes }]),
    ];
  });
}

export function websiteChange(settings: BusinessSettings, kind: string, form: FormData) {
  const { website } = settings;
  if (kind === "publish") {
    if (!website.draft) throw Error("Save a draft first");
    return { ...website, published: website.draft };
  }
  if (kind === "withdraw") {
    if (website.published === null) throw Error("Already withdrawn");
    return { ...website, published: null };
  }
  if (kind !== "draft" || draftFields.some((key) => !form.has(key)))
    throw Error("Incomplete draft");
  const field = (key: string) => String(form.get(key)).trim();
  function optional(keys: string[]) {
    return Object.fromEntries(keys.filter((k) => field(k)).map((k) => [k, field(k)]));
  }
  const draft = websiteContent({
    headline: field("headline"),
    description: field("description"),
    timeZone: field("timeZone"),
    contact: optional(["email", "phone", "address"]),
    social: optional(["instagram", "facebook"]),
    locations: field("locations")
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(Boolean),
    hours: weekdays
      .flatMap((name, index) => shifts(index + 1, field(name)))
      .sort((a, b) => a.day - b.day || a.opens.localeCompare(b.opens)),
  });
  return { ...website, draft };
}
