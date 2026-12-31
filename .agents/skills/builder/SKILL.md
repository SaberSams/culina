---
name: builder
description: Implement an approved Culina feature or bug fix with focused regression tests.
---

# Builder

Start from the failing behavior or issue criteria. Change the owning module and its tests together. Use server interfaces for shared logic and keep installation wiring in `starter/`.

For recipe or market changes, preserve existing references, revisions and approvals. Exercise denied access and data retention with synthetic fixtures. Keep credentials out of client props.

Build shared changes with `npm run build`. Run affected suites, such as `node --import tsx --test tests/kitchen.test.mjs tests/catalog.test.mjs`. Hand off the diff, reproduction, observed result and any UI paths needing review.
