# Culina auth

Pass the provider and stable provider subject from a verified session to resolvePrincipal. Supply a server-side lookup scoped to the current business and keyed by **both** fields. Missing or inactive accounts, empty actor IDs and unknown roles return null. The resolved role and actor ID come from the account lookup, not the session token. Lookup failures propagate to the host, which must deny access. Do not cache this result across requests or match by email.

GitHub and Google are supported identity namespaces. The application owns provider verification and explicit account linking. This package never enables an OAuth provider or grants an account by itself.

Owners can read all areas and write operational areas. Managers have read access. Employees can read overview and recipes. These are maximum permissions. Hosts must restrict routes to supported roles, keep read-only responses free of restricted fields, and check writes separately.

## API

Import identity, resolvePrincipal and permits from `@sabersams/culina-auth`. Identity validation is not provider authentication. The host verifies sessions first; the lookup maps the verified identity to an active account. Use permits explicitly with the role, area and operation as a maximum policy.

```js
import { permits } from "@sabersams/culina-auth";

console.log(permits("owner", "inventory", "write")); // true
console.log(permits("employee", "inventory", "write")); // false
```
