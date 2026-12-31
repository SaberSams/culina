import { isDecimal } from "./decimal-validation.mjs";
/** Validate untrusted decimal input before PostgreSQL casts or rounds it. */
export function assertInventoryQuantity(
  value: unknown,
  allowZero: boolean,
): asserts value is string {
  if (!isDecimal(value, 10, 6, allowZero))
    throw new Error(
      "Invalid inventory quantity: enter a " +
        (allowZero ? "non-negative" : "positive") +
        " decimal with up to 10 whole digits and 6 decimal places.",
    );
}
