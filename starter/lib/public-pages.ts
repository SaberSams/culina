import type { Listing } from "@sabersams/culina-catalog";
import type { market } from "@sabersams/culina-catalog/listings";
import { moduleActivation } from "@sabersams/culina-admin/registry";
import {
  defaultListings,
  parseBusinessSettings,
  type BusinessSettings,
  type ListingOptions,
} from "./business-settings.ts";

export const publicPaths = ["/", "/menu", "/schedule"] as const;
export function websitePaths(published: boolean, section: "pages" | "website") {
  const paths = ["/admin/settings/" + section, "/admin/settings"];
  if (published) paths.push(...(section === "pages" ? publicPaths : ["/"]));
  return paths;
}

export const pageFields = ["destinations", "menuOrder", "marketDates"];
export const destinations = [
  ["menu,schedule", "Menu first, then schedule"],
  ["schedule,menu", "Schedule first, then menu"],
  ["menu", "Menu only"],
  ["schedule", "Schedule only"],
  ["home", "Home only"],
] as const;

export function pageAction(kind: unknown) {
  return kind === "pages-draft" || kind === "pages-publish" || kind === "pages-withdraw";
}

export function currentPages(settings: BusinessSettings) {
  return { ...defaultListings, ...settings.website.listings, navigation: settings.navigation };
}

// Both preview and publication apply the saved choices to the current catalog, never a snapshot of it.
export function applyPageDraft(settings: BusinessSettings) {
  const { website } = settings;
  if (!moduleActivation(settings.enabledModules).publicCatalog || !website.pagesDraft)
    throw Error("No available page draft");
  const { navigation, menuOrder, marketDates } = website.pagesDraft;
  return parseBusinessSettings({
    ...settings,
    navigation,
    website: { ...website, listings: { menuOrder, marketDates } },
  });
}

export function changePages(settings: BusinessSettings, kind: string, form: FormData) {
  if (!moduleActivation(settings.enabledModules).publicCatalog) throw Error("Catalog disabled");
  const { website } = settings;
  if (kind === "pages-publish") return applyPageDraft(settings);
  if (kind === "pages-withdraw") {
    if (settings.navigation.length === 1) throw Error("Pages already hidden");
    return parseBusinessSettings({
      ...settings,
      navigation: ["home"],
      website: { ...website, pagesDraft: website.pagesDraft ?? currentPages(settings) },
    });
  }
  const selected = form.get("destinations");
  if (
    kind !== "pages-draft" ||
    typeof selected !== "string" ||
    !destinations.some(([key]) => key === selected)
  )
    throw Error("Invalid page selection");
  const pagesDraft = {
    navigation: selected === "home" ? ["home"] : ["home", ...selected.split(",")],
    menuOrder: form.get("menuOrder"),
    marketDates: form.get("marketDates"),
  };
  return parseBusinessSettings({ ...settings, website: { ...website, pagesDraft } });
}

const compare = new Intl.Collator("en-US", { numeric: true }).compare;

// Filter and order only after the catalog has checked approval, evidence and local closing times.
export function arrangeListings(
  view: { products: Listing[]; markets: ReturnType<typeof market>[] },
  { menuOrder, marketDates }: ListingOptions = defaultListings,
) {
  const { products, markets } = view;
  return {
    products:
      menuOrder === "recent"
        ? products
        : [...products].sort(
            (a, b) =>
              (menuOrder === "category" ? compare(a.category, b.category) : 0) ||
              compare(a.name, b.name) ||
              compare(a.id, b.id),
          ),
    markets:
      marketDates === "next" ? markets.filter((event) => event.date === markets[0]?.date) : markets,
  };
}
