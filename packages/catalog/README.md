# Culina catalog

A server-only publishing boundary for one business. Keep product drafts, recipe links, evidence and approvals in the host's private storage. Use public slugs unrelated to internal identifiers. A product can have configured variants with distinct labels. Each variant has a positive unit count, an availability flag and an integer USD price in cents or null for undisclosed pricing. Only public assets under /products/ are accepted.

1. Authenticate the owner in the host, check publication permission and show the exact customer copy, badges, photo and variants for review. Keep ingredient, cross-contact and dietary statements out of general copy.
2. On explicit acceptance call approve(product). Store the approval alongside that version with the reviewer and audit date. The digest detects edits. It provides no authentication or protection against someone who can rewrite the trusted store.
3. Use reviewStatement(product, approval, statement, evidence) independently for each kind. Store the returned approval. Supply current card and stock revisions and a supplier labelVersion that changes on substitution, label change or a new cross-contact assessment. Mark unknown labels unverified. Revision changes must be atomic with edits. Evidence alone never authorizes a claim.
4. Call publish(records, evidence) on the server. Deliver only its return value. Hidden, unapproved or changed products are omitted. Missing or stale evidence removes statements. Recompute when dependencies change and invalidate any cached responses before serving again. Withhold publication explicitly for archived products or recalled stock. Set visible to false to withdraw a listing and clear approval to require a fresh review.

The host owns persistence, business isolation, moderation and cache invalidation. JSON publication can happen at build time for a static menu without live claims. See tests/catalog.test.mjs for synthetic publication cases.

## Public entry points

The root provides approve, reviewStatement, publish and publication types. The server-only /listings entry provides input parsers (market, product, field), evidence/review helpers, storefront projection and listingStore/scopedQuery for a caller-owned application schema. The default time zone for storefront market projection is America/Los_Angeles; callers may supply another supported time zone. Authorize persistence and review operations in the integrating application.

## Example

This script simulates an explicitly reviewed draft on the server. It does not persist anything or grant approval to a user.

```js
import { approve, publish } from "@sabersams/culina-catalog";

const product = {
  id: "sample-cookie",
  recipeId: "private-recipe",
  name: "Cookie",
  description: "Chocolate chip cookie",
  category: "Bakery",
  variants: [{ id: "single", label: "Single", units: 1, priceCents: 350, available: true }],
};
const approval = approve(product);
console.log(publish([{ product, visible: true, approval }])[0].name); // Cookie
```
