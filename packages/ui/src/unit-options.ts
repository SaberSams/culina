import { UNIT_FACTORS } from "@sabersams/culina-core/units";

/** Prefer selected display choices without changing compatible units or stored quantities. */
export function unitOptions(preferred?: "metric" | "us-customary") {
  const first =
    preferred === "metric"
      ? ["g", "kg", "L", "mL", "each"]
      : preferred === "us-customary"
        ? ["lb", "oz", "fl oz", "cup", "each"]
        : [];
  return [...new Set([...first, ...Object.keys(UNIT_FACTORS)])];
}
