# @sabersams/culina-core

Private ESM package. Import from `@sabersams/culina-core/units`. Includes TypeScript declarations and no runtime dependencies.

```ts
import {
  assertCompatible,
  canonicalUnit,
  formatQuantity,
  toBaseQuantity,
} from "@sabersams/culina-core/units";

const base = canonicalUnit("mass"); // g
const factor = assertCompatible("lb", base, "lb"); // "453.59237"
const grams = toBaseQuantity("5", "lb"); // "2267.96185"
const pounds = formatQuantity(grams, "lb"); // "5"
```

- `UNIT_FACTORS` and `unitDefinition` preserve exact decimal factors and case-sensitive measurement names. Base units are g, L and each. Liquid measures are US customary.
- Use `compatibleUnits` for choices and `assertCompatible` before recording a movement. Counted package labels remain counts. Neither a package size nor an ingredient density is inferred.
- `toBaseQuantity` accepts up to 128 characters of ordinary decimal notation with optional leading minus. It uses integer arithmetic, returns a decimal string, and does not enforce stock, quantity limits or compatibility with a particular ingredient.
- Unknown units and incompatible dimensions throw. `canonicalUnit` rejects unsupported dimensions. There is no mass-to-volume conversion or density estimation.
- `formatQuantity` rounds for US display only. Null, undefined and empty string are uncounted. Never persist formatted values.
