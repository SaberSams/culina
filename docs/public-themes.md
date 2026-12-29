# Public themes

The [public shell](../starter/app/public-shell.tsx) renders a typed `PublicView` for home, menu or schedule. The standard host passes the installation's version 1 accent. Other options are code-level extension points. This change adds no saved fields, permissions or migrations.

## Choosing a presentation

Pass a partial `ThemeOptions` object as the shell's `theme` prop. The [resolver](../starter/lib/public-theme.ts) fills omitted fields from immutable defaults. For example, a bakery could use this object.

```json
{
  "tokens": { "accent": "#803456", "paper": "white", "heading": "serif" },
  "slots": { "hero": "centered", "listings": "stack" }
}
```

| Field | Default | Accepted values |
| --- | --- | --- |
| tokens.accent | #146452 | Six hexadecimal digits after #. Used for decorative edges. |
| tokens.paper | cream | cream, white |
| tokens.heading | system | system, serif |
| slots.hero | classic | classic, centered |
| slots.listings | grid | grid, stack |

An unknown field, unsafe color, accessor or unsupported component discards the entire customization. The shell then renders the default theme without echoing the rejected value. This fallback applies only to presentation. Invalid [stored settings](business-configuration.md) still fail closed.

## Data boundary

The host selects the installation and supplies only enabled navigation destinations. The [menu](../starter/app/menu/page.tsx) and [schedule](../starter/app/schedule/page.tsx) routes check visibility before calling the existing public projection. Keep approval, withdrawal and evidence checks there. The shell cannot authorize a listing. Never pass raw store rows, settings snapshots, account or dashboard data to a theme.

The home view receives the public description. Product cards use display text, variant labels, availability, USD prices and reviewed statements. Events use public names, addresses, dates, local hours and the displayed time zone. React escapes text. Slot choices cannot add destinations, fetch records or load external code.

## Extending and checking

1. Add a literal option to the type and the resolver allowlist. Keep the existing default for older installations.
2. Implement a hero in the typed hero table or a listing layout in [storefront CSS](../starter/app/storefront.css). Keep keyboard navigation, visible focus and meaningful headings. Use reviewed local components and fixed CSS rules.
3. Run `node --test tests/public-theme.test.mjs` after the workspace build. Check both business profiles, missing and invalid options, empty pages, long text and hidden navigation. Follow the [host verification guide](verification.md) for source and export checks.

To roll back a customization, omit its overrides. To roll back the framework change, restore the prior host revision with its matching routes and shell. The version 1 profile and operational records remain compatible.
