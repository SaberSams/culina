# Public themes

The [public shell](../starter/app/public-shell.tsx) renders a typed `PublicView` for home, menu or schedule. A preset gives all three pages a consistent layout while keeping the owner's accent, background, heading font, logo and homepage image.

## Preview and switch

1. Sign in as an owner and open **Business settings → Storefront themes**. Classic is the original appearance. Every business can use any preset.
2. Open a preview. Follow the storefront links to check visible pages with published content and current, approved listings. The preview is private. It does not save a draft or expose unpublished edits.
3. Check **Apply** and select **Use** for the chosen theme. This updates all live pages together. If another edit wins, reload settings and preview again.
4. To undo the change, preview and apply the previous preset. Applying Classic removes the selection from the current settings.

| Theme | Preset ID | Homepage | Menu and schedule |
| --- | --- | --- | --- |
| Classic | `classic` | Original welcome | Card grid |
| Food truck | `food-truck` | Bold uppercase headline | Square cards with offset shadows |
| Bakery | `bakery` | Centered welcome with a dotted rule | Rounded card grid |
| Restaurant | `restaurant` | Centered welcome with wider type spacing | One column with fine rules |
| Café | `cafe` | Warm brown type and a vertical rule | Compact stacked cards |
| Market vendor | `market-vendor` | Striped canopy | Grid with highlighted market dates |

Without images the headline and text use the available space. Names wrap, the business name remains the home link and empty menus and schedules retain their availability messages. Presets use fixed contrasting text, button and focus colors. The business accent decorates edges and patterns.

Press Tab to reveal **Skip to content**, then Enter to move to the main landmark. In a private preview the owner's controls come first. The same bypass works on home, menu and schedule, including the fallback theme. Keep one storefront per page and reserve the `store-content` ID for its main landmark. See the [accessibility checks](verification.md#responsive-layout-and-accessibility) before changing a layout.

## Choosing a presentation

Pass a partial `ThemeOptions` object as the shell's `theme` prop. The [resolver](../starter/lib/public-theme.ts) uses the selected preset's layouts and the standard token defaults. Explicit tokens and slots take precedence. This example keeps the bakery welcome and switches listings to one column.

```json
{
  "preset": "bakery",
  "tokens": { "accent": "#803456", "paper": "white", "heading": "serif" },
  "slots": { "listings": "stack" }
}
```

| Field | Default | Accepted values |
| --- | --- | --- |
| preset | classic | The six IDs above |
| tokens.accent | #146452 | Six hexadecimal digits after #. Used for decorative edges. |
| tokens.paper | cream | cream, white |
| tokens.heading | system | system, serif |
| slots.hero | From preset | classic, centered |
| slots.listings | From preset | grid, stack |

An unknown field, unsafe color, accessor or unsupported component discards the entire customization. The shell then renders the default theme without echoing the rejected value. This fallback applies only to presentation. Invalid [stored settings](business-configuration.md) still fail closed.

## Data boundary

The host selects the installation and supplies only enabled navigation destinations. The [shared page renderer](../starter/app/store-page.tsx) checks destination visibility before calling the existing public projection. The header and both heroes follow the [published page order](business-configuration.md#menu-schedule-and-navigation). In the private page preview their storefront links stay within the owner route. Public query parameters cannot select a preview. Keep approval, withdrawal and evidence checks there. The shell cannot authorize a listing. Never pass raw store rows, settings snapshots, account or dashboard data to a theme.

The home view receives the original public description until the first publication or withdrawal. Only published homepage content can supply a headline, contact details, weekly hours, sales locations and social links. The [owner preview](business-configuration.md#homepage-publication) passes a saved draft to the same renderer on a separate private route. Public routes ignore preview parameters. Product cards use display text, variant labels, availability, USD prices and reviewed statements. Events use public names, addresses, dates, local hours and the displayed time zone. React escapes text. Slot choices cannot add destinations, fetch records or load external code.

## Extending and checking

1. Add a literal option to the type and the resolver allowlist. Keep the existing default for older installations.
2. Implement a hero in the typed hero table or a listing layout in [storefront CSS](../starter/app/storefront.css). Keep keyboard navigation, visible focus and meaningful headings. Use reviewed local components and fixed CSS rules.
3. Run `node --test tests/public-theme.test.mjs` after the workspace build. Check both business profiles, missing and invalid options, empty pages, long text and hidden navigation. Follow the [host verification guide](verification.md) for source and export checks.

To roll back a code customization, omit its overrides. Review [preset upgrade and rollback](business-configuration.md#storefront-themes) before reverting the host.

## Owner branding

After the [branding upgrade](database.md#public-brand-images), open **Overview → Business settings**. Choose a cream or white background and system or serif headings. Accent colors decorate the public site. Body text, buttons and focus outlines keep contrasting foregrounds. The sidebar color and static dashboard logo remain separate from public uploads.

In **Branding**, select a logo for all public pages or a homepage image. Describe its meaning for someone who cannot see it. Check the image and description before confirming publication. Save one image at a time. To change the description, replace the image and enter the new text. Reload after a conflict. Removal retires the old URL but cannot recall downloaded copies.

- Upload a static PNG or JPEG up to 2 MiB, 4096 pixels per side and 8 million pixels total. The [decoder](../starter/lib/brand-images.ts) checks type and file contents, applies orientation, limits the logo to 512 pixels and the homepage image to 1600 pixels on the longest edge, and writes metadata-free WebP. Descriptions require meaningful text up to 160 characters. The owner must verify accuracy.
- Only a verified active owner can publish, replace or remove an image. The host checks the exact Origin and bounds the body before parsing. The server generates a fresh image ID and reads the installation from trusted configuration. Never submit a URL, storage path, HTML, CSS or font file.
- Public responses use the current local image ID, a fixed WebP content type, no-store and nosniff. This route cannot load private recipe photos. Keep native platform dependencies available when installing the pinned Sharp version.

Run `node --test tests/brand-images.test.mjs tests/configuration.test.mjs tests/public-theme.test.mjs tests/business-settings.test.mjs` after the workspace build. The source and exported host checks also exercise real multipart forms, cross-installation isolation, branded layouts and withdrawal.
