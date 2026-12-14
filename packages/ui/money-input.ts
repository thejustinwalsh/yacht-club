export function currencyDigits(currency: string): number {
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Choose a currency first.");
  return (
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

export interface MoneyInputValue {
  readonly currency: string;
  readonly minor: string | null;
}

/**
 * A parent echo of the exact value emitted by the control must not rewrite an
 * in-progress decimal such as `12.`. A different value or currency is an
 * external correction and replaces the local text.
 */
export function shouldReplaceMoneyText(
  external: MoneyInputValue,
  lastEmitted: MoneyInputValue,
): boolean {
  return (
    external.currency !== lastEmitted.currency ||
    external.minor !== lastEmitted.minor
  );
}

export function moneyTextFromValue(value: MoneyInputValue): string {
  if (value.minor === null) return "";
  try {
    return minorToDecimal(value.minor, value.currency);
  } catch {
    return "";
  }
}

/** Human decimal input -> exact minor units. Never round or use binary floats. */
export function decimalToMinor(value: string, currency: string): string {
  const digits = currencyDigits(currency);
  if (!/^-?\d+(?:\.\d*)?$/.test(value))
    throw new Error("Enter an amount using numbers and a decimal point.");
  const negative = value.startsWith("-");
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  if (fraction.length > digits)
    throw new Error(
      `Use no more than ${digits} decimal places for ${currency}.`,
    );
  const minor =
    BigInt(whole) * 10n ** BigInt(digits) +
    BigInt(fraction.padEnd(digits, "0") || "0");
  return String(negative ? -minor : minor);
}
export function minorToDecimal(minor: string, currency: string): string {
  const digits = currencyDigits(currency);
  const value = BigInt(minor);
  const absolute = value < 0n ? -value : value;
  const scale = 10n ** BigInt(digits);
  return `${value < 0n ? "-" : ""}${absolute / scale}${digits ? "." + String(absolute % scale).padStart(digits, "0") : ""}`;
}
export function formatMoneyValue(value: {
  minor: string;
  currency: string;
}): string {
  const decimal = minorToDecimal(value.minor, value.currency);
  const [whole, fraction] = decimal.replace(/^-/, "").split(".");
  const sign = decimal.startsWith("-") ? "−" : "";
  const grouped = BigInt(whole).toLocaleString("en-US");
  return `${sign}${value.currency} ${grouped}${fraction === undefined ? "" : "." + fraction}`;
}
