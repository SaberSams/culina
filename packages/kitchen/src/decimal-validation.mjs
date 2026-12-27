/** Check decimal syntax and storage precision without accepting coercion,
 * exponent notation, whitespace, NaN or values that require rounding.
 * Callers choose their own domain limits and error messages.
 */
export function isDecimal(value, wholeDigits, decimalPlaces, allowZero = true) {
  return (
    typeof value === "string" &&
    value === value.trim() &&
    new RegExp(`^\\d{1,${wholeDigits}}(?:\\.\\d{1,${decimalPlaces}})?$`).test(value) &&
    (allowZero || /[1-9]/.test(value))
  );
}
