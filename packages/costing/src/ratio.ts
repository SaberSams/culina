export type Ratio = { n: bigint; d: bigint };
export function ratio(n: bigint, d = 1n): Ratio {
  if (d <= 0n || n < 0n) throw RangeError("Invalid amount");
  let a = n,
    b = d;
  while (b) {
    const next = a % b;
    a = b;
    b = next;
  }
  return { n: n / a, d: d / a };
}
export const mul = (a: Ratio, b: Ratio) => ratio(a.n * b.n, a.d * b.d);
export const div = (a: Ratio, b: Ratio) => ratio(a.n * b.d, a.d * b.n);
export const add = (a: Ratio, b: Ratio) => ratio(a.n * b.d + b.n * a.d, a.d * b.d);
export function decimal(value: string) {
  if (typeof value !== "string" || !/^\d{1,18}(\.\d{1,18})?$/.test(value))
    throw RangeError("Invalid number");
  return ratio(BigInt(value.replace(".", "")), 10n ** BigInt(value.split(".")[1]?.length ?? 0));
}
