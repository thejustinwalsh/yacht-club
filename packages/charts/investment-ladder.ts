import {
  assertInvestmentLot,
  assertInvestmentQuote,
  assertSellRule,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
  type SellRuleDto,
  type UnitPriceDto,
} from "../domain/src/investment-rules.ts";

export interface InvestmentPriceMark {
  id: "basis" | "observed" | "threshold";
  label: string;
  position: number;
  price: UnitPriceDto;
  approximate: boolean;
}
/** Exact rational prices until the final bounded visual coordinate conversion. */
export function investmentPriceMarks(
  lot: InvestmentLotDto,
  quote: InvestmentQuoteDto | null,
  rule?: SellRuleDto,
): readonly InvestmentPriceMark[] {
  assertInvestmentLot(lot);
  if (quote) {
    assertInvestmentQuote(quote);
    if (
      quote.assetId !== lot.assetId ||
      quote.unitPrice.currency !== lot.costBasis.currency
    )
      throw new Error("Quote must match this holding and currency.");
  }
  if (rule) {
    assertSellRule(rule);
    if (rule.lotId !== lot.id) throw new Error("Rule must match this lot.");
  }
  const quantity = BigInt(lot.quantity.atoms);
  if (quantity === 0n) return [];
  const numerator =
    BigInt(lot.costBasis.minor) * 10n ** BigInt(lot.quantity.scale);
  type Rational = {
    id: InvestmentPriceMark["id"];
    label: string;
    n: bigint;
    d: bigint;
    exact?: UnitPriceDto;
  };
  const values: Rational[] = [
    { id: "basis", label: "Basis per unit", n: numerator, d: quantity },
  ];
  if (quote)
    values.push({
      id: "observed",
      label: "Observed price",
      n: BigInt(quote.unitPrice.minorAtoms),
      d: 10n ** BigInt(quote.unitPrice.scale),
      exact: quote.unitPrice,
    });
  if (rule?.kind === "cost-basis-multiple")
    values.push({
      id: "threshold",
      label: "Your threshold",
      n: numerator * BigInt(rule.multipleBps),
      d: quantity * 10000n,
    });
  else if (rule) {
    if (rule.threshold.currency !== lot.costBasis.currency)
      throw new Error("Threshold currency must match this lot.");
    values.push({
      id: "threshold",
      label: "Your threshold",
      n: BigInt(rule.threshold.minorAtoms),
      d: 10n ** BigInt(rule.threshold.scale),
      exact: rule.threshold,
    });
  }
  const ordered = [...values].sort((a, b) =>
    a.n * b.d < b.n * a.d ? -1 : a.n * b.d > b.n * a.d ? 1 : 0,
  );
  const low = ordered[0]!,
    high = ordered.at(-1)!;
  return values.map((value) => {
    const range = high.n * low.d - low.n * high.d;
    const position =
      range === 0n
        ? 0.5
        : Number(
            ((value.n * low.d - low.n * value.d) * high.d * 1000000n) /
              (value.d * range),
          ) / 1000000;
    const atoms = (value.n * 1000000n) / value.d;
    return {
      id: value.id,
      label: value.label,
      position,
      price: value.exact ?? {
        currency: lot.costBasis.currency,
        minorAtoms: String(atoms),
        scale: 6,
      },
      approximate: !value.exact && (value.n * 1000000n) % value.d !== 0n,
    };
  });
}
