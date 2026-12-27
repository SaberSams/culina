# Culina standalone reference

This development-only host runs the dashboard from all eight locally built package archives in a temporary directory. It initializes a fresh PGlite database, provisions a fictional owner and stock location, seeds synthetic records and validates the enabled module configuration before serving HTTP. It never uses environment database URLs, GitHub credentials or another repository.

## Run locally

Use Node.js 22.14+ (22.x) or 24+ from the repository root.

```sh
npm ci --ignore-scripts
npm run reference
npm run reference -- pantry
```

Run one profile at a time and open the printed loopback URL. Stop with Ctrl+C. The database and temporary archive installation are discarded. The reference binds only to loopback and rejects production Node environments and Vercel environments before initializing anything. Never deploy it or proxy it onto a public interface.

| Profile               | Modules                                                                |
| --------------------- | ---------------------------------------------------------------------- |
| Fern Bakery (default) | Overview, inventory, purchasing, recipes, costing, production, catalog |
| Juniper Pantry        | Overview, inventory, recipes                                           |

Try recording a stock movement, opening a count, adding a recipe, creating a purchase order, estimating costs, packing a batch and approving a listing. Seeded records make the workflows available immediately. Dashboard mutations are routed through `submitModule` and re-render the current server page after success.

To preview the private nine-package shared dashboard shell (not a released product), opt in:

```sh
npm run reference -- --dashboard truck
npm run reference -- --dashboard bakery
```

The opt-in examples use declarative settings from [profiles.mjs](profiles.mjs) and separate
disposable installations. Copper Trail Food Truck enables every module at /operations
with a dark theme, US-customary defaults and 3 × 5 print. Juniper Hearth Bakery enables
overview, inventory and recipes at /kitchen with a light theme, metric defaults and
4 × 6 print. The profiles use fictional names and locally served synthetic logo assets.
The default eight-package reference retains its bakery/pantry profiles. The previous
opt-in pantry argument is an alias for the reduced bakery; the opt-in bakery argument
now selects the reduced profile, and truck selects the full profile.

## Verify

```sh
npm run test:reference
npm run test:reference -- --dashboard
```

The default check installs the eight archives outside the workspace (the opt-in dashboard check installs all nine), provides host dependencies from the local clean dependency install, initializes both profiles, renders all enabled screens, checks disabled navigation and routes, and exercises persisted commands and retry behavior. Browser bundles must exclude database and server-only modules.

For real browser verification, set `CULINA_CHROME` to the executable name or absolute path of a Chromium-compatible browser (e.g. `google-chrome`). On Windows PowerShell, use `$env:CULINA_CHROME = "C:\Program Files\Google\Chrome\Application\chrome.exe"` before the test. On POSIX shells:

```sh
CULINA_CHROME=google-chrome npm run test:reference
npm run test:reference -- --dashboard
```

The optional browser check uses a fresh profile and the local DevTools protocol to load the screens at desktop (1280), tablet (820) and phone (390) CSS pixels, check mounted controls, active navigation, navigation direction and document overflow. CI supplies Chrome. In dashboard mode, it also tests recipe scaling, emulated print-media visibility and a single configured 5 × 3 or 4 × 6 inch PDF for each short seeded card. Actual physical devices, camera scanners, screen readers, print hardware and production hosting remain outside this exercise.

## Integration responsibilities

The reference server is intentionally restricted to loopback and accepts only matching Host and Origin headers for commands. It uses a fixed synthetic owner, a single in-memory connection and serialized requests, and does not implement production authentication, real pooling or multi-user request handling. Never deploy this host to a public endpoint, proxy it or substitute a live database. Review [security](../SECURITY.md), [API contracts](../docs/api.md) and [verification](../docs/verification.md) for application integration.

The additive `@sabersams/culina-ui/workflows` export provides the client-side Workflow and Submit components used by this host. In a framework with server components, use the existing modules entry and the framework's supported server-action integration. The reference host mounts client roots and bridges typed commands to the authorized server handlers; its HTTP transport is an example, with no new production protocol or dependency.
