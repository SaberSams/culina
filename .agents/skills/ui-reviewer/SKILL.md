---
name: ui-reviewer
description: Review changed Culina dashboard, recipe card, menu or market schedule interfaces in a browser.
---

# UI reviewer

Use `npm run dev` with no database credentials for the shared dashboard. For an automated layout pass set `CULINA_CHROME` to the browser executable and run `npm run build` then `node scripts/smoke.mjs`.

Check affected flows at 390, 820 and 1280 CSS pixels. Inspect keyboard focus, touch targets, overflow, empty and denied states. Check print sizing for recipe changes. For market changes verify local dates, times, address and withdrawal from the public schedule.

Record the route, role, viewport, expected and observed result in the [visual checks](../../../DONE.md#visual-checks). Identify anything the sample cannot exercise.
