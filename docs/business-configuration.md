# Business configuration

## Guided setup

After [connecting a business](vercel-neon.md), sign in as the linked owner at `/admin`. A new installation opens `/admin/setup` automatically. You can return from **Business settings → Guided setup**. Confirm the business profile, choose a theme and review active modules. Each step saves a revision. A second owner can resume from the last committed step. The example keeps its fictional profile fixed.

The [settings parser](../lib/business-settings.ts) validates a versioned snapshot. Initial setup can read `BUSINESS_NAME`, `BUSINESS_TIME_ZONE`, `RECIPE_CATEGORY`, `STOCK_LOCATION`, `STOCK_NAME`, `BUSINESS_DESCRIPTION` and `BUSINESS_ACCENT` as defaults. Subsequent reads use PostgreSQL. Invalid or missing settings stop the request. For a local loopback development server only, `CULINA_DEV_ACCENT` can preview a six-digit hex color. Prices use USD.

## Owner workflow

Open **Overview → Business settings** at `/admin/settings`. Each request verifies a Neon Auth session and an active local owner. The page shows the framework version and a read-only check of required storage. Ask the operator to investigate failed storage checks.

- Edit the profile, contact information, colors or regional preferences. Check public changes on the home page. Other version 1 fields, including hours, navigation, print preferences and stock references, stay unchanged.
- Confirm module changes separately. Overview stays enabled. Production retains batch planning even with catalog and costing hidden. Hiding catalog removes public listings without withdrawing approvals.
- Verify the Neon Auth user UUID on this branch independently before granting access. Choose the target role and confirm. Promote another active owner before reducing your own access. Sessions use current membership on their next request.
- Reload and compare after a conflict. The settings revision covers profile, branding, modules and website edits together. The roster has its own revision. If refresh fails, verify the committed values before making another change.

### Storefront themes

In **Business settings → Storefront themes**, an active owner can [preview and apply a preset](public-themes.md#preview-and-switch). The preview uses the live homepage, enabled pages and approved listings, including the current order and market date filter. With Catalog disabled only the homepage is available. Public URLs cannot select a theme or access a private preview.

Version 1 accepts an optional `website.preset`. Missing means Classic, regardless of business type. The signed confirmation binds the preset ID, owner, origin and settings revision. Saving changes only this selection and appends an audit revision. The host refreshes the dashboard and all public pages after commit. Branding, business type, drafts, publication status, approvals and operational data stay intact.

Upgrade every reader before the first theme change. No SQL or settings import is needed. Earlier readers reject the extra field. To return to the original layout, apply Classic on the updated host. This removes `website.preset` from the current snapshot and preserves audit history. Before a code rollback, pause edits and verify the intended reader against a disposable copy, including other optional fields. If incompatible, keep a compatible build and repair forward.

### Homepage publication

Open **Business settings → Website content**. Enter only customer-facing information. Stock locations, employee contacts and market records are independent. The editor leaves optional fields empty until explicitly supplied. Use up to 12 distinct locations and direct HTTPS Instagram or Facebook profile links. Omit tracking queries, credentials, fragments and redirect links.

Enter weekly hours in the local time zone, for example `America/Los_Angeles`. Sunday `22:00-02:00` becomes Sunday `22:00-24:00` and Monday `00:00-02:00`. Edit both pieces after saving. Overlapping hours are rejected. Weekly times stay fixed on the local clock through daylight saving changes. Changing the displayed zone keeps the same clock times and leaves event times alone.

1. **Save draft and preview** writes the private draft. Only active owners can view the preview. Check every link and address before confirming publication.
2. **Publish homepage content** copies the reviewed revision to the public homepage. Later drafts leave that copy unchanged. On conflict, reload the latest draft and review again.
3. **Withdraw homepage content** hides the published fields and keeps the saved draft. It leaves branding, menus and events alone. Previously downloaded copies may remain.

Version 1 retains the original public `website.description`. Optional `website.draft` is private. Missing `website.published` keeps the original description live, a snapshot replaces it, and explicit `null` hides both. Each write uses the existing revision and audit transaction. For homepage edits, only publication and withdrawal revalidate the public homepage after commit. Drafts refresh the owner views only.

No migration is needed. Upgrade all readers before editing. Older validators reject the new keys. Prefer rolling forward with a compatible reader. For a downgrade after edits, pause writes and verify a matching application and database backup in isolation. Reconcile later changes and withdrawals before restoring traffic. Never reset settings or repeat import.

### Menu, schedule and navigation

With **Catalog** enabled, open **Business settings → Menu and schedule**. Use **Review listings in Catalog** to approve or withdraw individual products and events. A page draft stores display choices only. Each preview and public request reads current listings, so a withdrawn stop or an outdated ingredient statement cannot be restored by publishing an old layout.

1. Choose which pages appear and which link comes first. Home remains available through the business name. The header and homepage use the same order. The first destination gets the prominent button.
2. Order products by most recent publication, product name or category and product name. Show all remaining market dates or just the earliest date with eligible stops. That date can include multiple stops in start-time order.
3. Select **Save page draft and preview**. Follow the links to inspect the draft on each enabled page. Preview uses the live homepage content and current approved listings. Changes to homepage copy have a separate draft.
4. Confirm **Publish page settings** and open the site signed out. A hidden destination has no link and returns 404 even with a preview query. An enabled page with no eligible listings shows an empty message.
5. **Withdraw public pages** hides both pages and retains the draft. If there was no draft, the previous choices become the draft. To restore the pages, preview and publish again. To keep a product or event off the site when a page returns, withdraw that listing in Catalog.

Events use the business profile time zone independently of homepage hours. Future events appear before opening and stay visible until the local closing minute. A closing time skipped by a clock change expires when the clock jumps past it. A repeated closing time expires on its first occurrence. The next eligible date appears on the next request without an owner edit.

The [page settings adapter](../lib/public-pages.ts) preserves version 1 `navigation` as the live page list. Optional `website.listings` contains `menuOrder` (`recent`, `name`, `category`) and `marketDates` (`all`, `next`). Missing options preserve the existing publication order and all eligible dates. Private `website.pagesDraft` contains both options and its own navigation. There are no listing copies, custom URLs or new tables.

Only active owners with Catalog enabled can use the editor and preview. A signed action must match the installation, owner and current settings revision. Concurrent edits require another review. Drafts refresh owner views only. Publication and withdrawal also refresh home, menu and schedule after commit. Disabling Catalog hides the editor and both pages while preserving settings and approvals. Re-enabling it restores the saved visibility rules.

Upgrade all readers before saving a draft. No SQL migration is required. To undo a presentation change, republish the previous choices or withdraw both pages. Older validators reject the optional keys once written. For a code rollback prefer a compatible reader or pause writes, verify a matching backup in isolation and reconcile subsequent edits and withdrawals before resuming service. Never repeat the settings import.
