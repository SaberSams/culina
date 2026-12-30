# Next.js App Router host adapter

This is the integration contract for the private dashboard workspace, not an authentication provider, tenant resolver, migration runner or hosted service. For an optional deployable host, see the [standalone starter](../starter/README.md).
Use a supported, security-patched Next.js App Router release with React 19 and the Node
runtime. The packed verification fixture pins Next.js 16.5.3 as a **development-only**
dependency; it is not a runtime peer or a release of the ninth package.

## Trusted installation and storage

Configure one host per independently provisioned installation. Select it from trusted
deployment configuration, not a request header, path, cookie, form, or action argument.
A shared deployment needs its own verified membership-to-installation resolver before
selecting an adapter, with each installation bound to its own origin, route namespace,
runtime database and cache destinations. Do not choose a database solely by a route slug
or globally unique ID. Never share a host across unrelated installations.

Use separate runtime and migration credentials and isolated databases. A runtime pool or
driver must implement the documented parameterized queries and transaction/session contract
(see [database](database.md)); connection strings and pool instances stay server-only.
Run explicit operator-controlled migrations with the privileged migration connection.
Run the read-only `checkInstallation` from the DB installation entry with the runtime
connection before accepting traffic; do not initialize schema in a page, action, route,
middleware, or browser. Missing modules must block startup. Pool sizing, TLS, lifetime
and transaction affinity are the integrator's responsibility.

## Configuration and session boundary

For immutable deployments, initialize the adapter once in a server-only module as shown below.
For editable settings, bind it to the current validated snapshot and installation-scoped
services on each request, as in the [persistent host](../starter/lib/host.ts). The injected identity verifier must independently read and
verify the current provider session on **every** invocation (signature, issuer/audience,
expiry, revocation and trusted subject); never merely decode a cookie, accept a client
role, or use an unverified request claim. The scoped lookup must read the current active
account and role, with no shared authorization cache. GitHub-backed active owner accounts
can mutate kitchen workflows; Google identity normalization alone does not provision or
authorize a kitchen owner. Adapt Auth.js or another verified provider as appropriate;
Culina does not manage sessions or provide a production bypass.

The following is a wiring example; the imports from `./installation` are application-owned.
Use a deployment's exact HTTPS origin (no trailing slash); HTTP is accepted only for
loopback testing.

```ts
// app/admin/host.ts
import "server-only";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createNextDashboardHost } from "@sabersams/culina-dashboard/server";
import {
  settings, services, lookup, authorizeExtension, verifySession, canonicalOrigin,
} from "./installation";

export const dashboard = createNextDashboardHost({
  settings,
  services,
  lookup,
  authorizeExtension,
  verifySession,
  requestOrigin: async () => (await headers()).get("origin"),
  origin: canonicalOrigin,
  revalidatePath,
  publicPaths: ["/menu", "/schedule"],
});
```

Bind the configured module paths to the host's actual App Router segments. In this
example settings use `basePath: "/admin"`. For a different base path, mount the same
thin routes there, rather than rewriting untrusted identifiers into an installation.

```ts
// app/admin/actions.ts
"use server";
import { dashboard } from "./host";
import type { Dispatch } from "@sabersams/culina-dashboard";

export const dispatch: Dispatch = async (command, input) => {
  return dashboard.action(command, input);
};
```

```tsx
// app/admin/[module]/page.tsx
import { notFound } from "next/navigation";
import { dashboard } from "../host";
import { dispatch } from "../actions";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function Page({ params, searchParams }: {
  params: Promise<{ module: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const page = await dashboard.page((await params).module, await searchParams, dispatch);
  if (!page) notFound();
  return page;
}
```

```ts
// app/admin/page.tsx
import { redirect } from "next/navigation";
import { dashboard } from "./host";
export const dynamic = "force-dynamic";

export default async function Admin() {
  redirect((await dashboard.canEnter()) ? dashboard.overviewPath : "/admin/sign-in");
}
```

```ts
// app/admin/recipes/photo/route.ts
import { dashboard } from "../../host";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET(request: Request) {
  return dashboard.photo(new URL(request.url).searchParams);
}
```

Mount the host's sign-in page separately. `canEnter()` checks overview access without
loading metrics. Photo routes accept one `id` and the editor's optional numeric revision
hint `v`. Pass the complete query so duplicate and extra keys are rejected. Existing
adapters that pass an array containing one ID remain supported. Inventory and purchasing
accept `view` with optional `id` for counts and orders. Costing accepts `id`, `day` and `runs`. Other screens take no query
fields. Keep authentication and installation selection entirely outside these inputs.

Render the global UI and dashboard CSS in the layout; bind the actual server action,
not a serialized closure capturing a session or database. Unregistered/disabled routes,
invalid or repeated query values, and denied reads yield null. Map them to generic
404 responses. An authentication/backend failure before authorization throws a generic
unavailable error; configure a generic error boundary and private operator logging.
The photo handler returns 404 for missing or denied images, 503 on dependency failure,
and an authorized JPEG with private no-store and nosniff headers. Do not cache these
responses at the CDN. A previously delivered view cannot be revoked from the browser.

## Requests, invalidation and caching

- Treat all Server Actions as public network endpoints. The adapter requires an exact
  configured Origin match (including scheme and port), even if Next allows an absent
  Origin. Never derive the expected value from incoming Host or forwarded headers.
  Next also performs its own origin/host checks. Do not broaden allowedOrigins to
  wildcards; configure a trusted reverse proxy to overwrite untrusted forwarding headers.
- Cookie policy is the provider's responsibility: use appropriate Secure, HttpOnly and
  SameSite cookie settings, expiry, rotation and revocation. Reject unauthenticated
  mutations and rate-limit abusive requests at the host boundary. Keep Next's request
  size limit; the existing recipe image contract is 400 KB before base64 encoding.
- The adapter delegates every command to existing Culina guards and validators; it
  does not accept an actor, installation selector or flags from the action caller.
  Query data is restricted to bounded scalar view/id/day/runs fields. Domain rules
  remain authoritative. A missing/denied action returns generic failure.
- Do not use static export, shared data caching, cached principal lookup, unstable_cache,
  or shared tags for private content. Keep private pages dynamic and do not opt into
  cache components for these routes. Avoid prefetching private content across sessions
  and clear client state when switching identities. Public paths must expose only
  approved storefront projection data.
- The adapter invokes revalidatePath after a confirmed domain commit for enabled
  destinations and configured public paths when publication may have changed. It never
  uses a client-supplied path. If revalidation fails after commit, the existing
  `submitModule` response instructs the user to refresh; never retry a confirmed write
  just because the cache failed. Preserve existing operation and revision identifiers.
- The adapter does not create a session, perform migrations, or make direct database
  calls. Any bespoke host endpoint must enforce its own authorization and isolation.

See Next.js official documentation for
[Server Actions](https://nextjs.org/docs/app/api-reference/config/next-config-js/serverActions),
[revalidatePath](https://nextjs.org/docs/app/api-reference/functions/revalidatePath)
and [backend for frontend](https://nextjs.org/docs/app/guides/backend-for-frontend).

## Verification and compatibility

Run `npm run check`. The packed dashboard check uses a real Next production build and
loopback server with an ephemeral signed synthetic session, fake tenant services and a
disposable state file. No login bypass, live data, credentials or deployment are used.
The fixture rejects missing environment context; it is **not** a production template.
Tests also cover independently scoped installations, revoked accounts, disabled modules,
forged origin, malformed routes, and server-only browser import rejection. Real production
provider integration, proxy and cookie settings, physical scanners and storage connections
must still receive acceptance tests in each host.

Build the server entry, UI, admin and host together. Custom forms must remove extra
fields. The starter invalidates old OAuth state and session cookies on upgrade.
To roll back, restore the previous coordinated build and rotate the session key so earlier
cookies cannot regain validity. Keep the current schema, settings and audit history.
