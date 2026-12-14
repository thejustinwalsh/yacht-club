/** Compatibility export while Overview migrates to `useOverviewData`. */
export { syntheticOverviewPeriods as periods } from "../../packages/data/src/index.ts";
export function dollars(minor: string) {
  const n = BigInt(minor);
  const negative = n < 0n;
  const abs = negative ? -n : n;
  const whole = (abs / 100n).toLocaleString("en-US");
  const cents = abs % 100n;
  return `${negative ? "−" : ""}$${whole}${cents ? "." + String(cents).padStart(2, "0") : ""}`;
}
