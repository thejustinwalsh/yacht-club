import type { HouseholdInvestmentBook } from "../server/investment-service.ts";
import { formatMoneyValue } from "../ui/money-input.ts";

export type InvestmentSignalFactsAnswer = Readonly<{
  text: string;
  source: Readonly<{
    kind: "saved-investment-signals";
    evaluatedAt: string | null;
    rules: readonly Readonly<{
      ruleId: string;
      ruleRevision: number;
      lotId: string;
      quoteId: string | null;
      status: "met" | "not-met" | "stale" | "unavailable";
    }>[];
  }>;
}>;

/** Narrates the server's saved sell-trigger evaluation without turning it into advice. */
export function answerInvestmentSignalFact(
  book: HouseholdInvestmentBook | null,
): InvestmentSignalFactsAnswer {
  if (book === null) {
    return {
      text: "Saved investment signals are unavailable because no investment snapshot was provided.",
      source: source(null),
    };
  }

  const provenance = source(book);
  if (book.book.rules.length === 0) {
    return {
      text: "No investment signals are configured yet, so there are no saved triggers to evaluate.",
      source: provenance,
    };
  }

  const evaluations = new Map(book.ruleEvaluations.map((entry) => [entry.rule.rule.id, entry]));
  const statuses = provenance.rules.map((rule) => rule.status);
  const met = statuses.filter((status) => status === "met").length;
  const notMet = statuses.filter((status) => status === "not-met").length;
  const stale = statuses.filter((status) => status === "stale").length;
  const unavailable = statuses.filter((status) => status === "unavailable").length;
  const counts = `${met} met, ${notMet} not met, ${stale} stale, and ${unavailable} unavailable`;
  const rankedRules = [...book.book.rules].sort((left, right) => {
    const rank = (ruleId: string) => {
      const status = evaluations.get(ruleId)?.evaluation.status ?? "unavailable";
      return status === "met" ? 0 : status === "stale" || status === "unavailable" ? 1 : 2;
    };
    return rank(left.rule.id) - rank(right.rule.id);
  });
  const descriptions = rankedRules.slice(0, 3).map((stored) => {
    const rule = stored.rule;
    const evaluated = evaluations.get(rule.id);
    const evaluation = evaluated?.evaluation;
    const asset =
      evaluation?.assetId ??
      book.book.lots.find((item) => item.lot.id === rule.lotId)?.lot.assetId ??
      "an unknown asset";
    const label = `${rule.kind === "price-above" ? "Price-above" : rule.kind === "price-below" ? "Price-below" : "Cost-basis-multiple"} trigger for ${asset}`;
    if (!evaluation || evaluation.status === "unavailable") {
      const reason = evaluated?.evaluation.reason;
      const explanation =
        reason === "zero-quantity"
          ? "its lot quantity is zero"
          : reason === "non-positive-cost-basis"
            ? "its cost basis is not positive"
            : reason === "quantity-rounds-to-zero"
              ? "the configured fraction rounds to zero at supported precision"
              : "required quote or lot evidence is unavailable";
      return `${label} is unavailable because ${explanation}.`;
    }
    if (evaluation.status === "stale") {
      const observed = evaluation.operands.quote;
      const detail = observed
        ? ` The saved observation was ${formatUnitPrice(observed.unitPrice)} at ${formatTimestamp(observed.observedAt)}.`
        : " The saved quote observation is missing.";
      return `${label} is stale, so it does not establish whether the trigger is met now.${detail}`;
    }
    if (rule.kind === "cost-basis-multiple") {
      const basis = evaluation.operands.costBasis;
      const multiple = `${(rule.multipleBps / 10_000).toLocaleString("en-US", { maximumFractionDigits: 4 })}×`;
      const quote = evaluation.operands.quote;
      const comparison = quote
        ? ` observed price ${formatUnitPrice(quote.unitPrice)} for quantity ${formatQuantity(evaluation.operands.quantity)} against ${formatMoneyValue(basis)} of lot basis`
        : "";
      return evaluation.status === "met"
        ? `${label} is met: the saved ${multiple} cost-basis trigger${comparison}.`
        : `${label} is not met: the saved ${multiple} cost-basis trigger${comparison}.`;
    }
    const threshold = formatUnitPrice(rule.threshold);
    const observed = evaluation.operands.quote;
    if (!observed) return `${label} is unavailable because its quote observation is missing.`;
    const relation = rule.kind === "price-above" ? "at or above" : "at or below";
    const comparison = evaluation.status === "met" ? "is met" : "is not met";
    return `${label} ${comparison}: observed ${formatUnitPrice(observed.unitPrice)} at ${formatTimestamp(observed.observedAt)}; your condition requires a price ${relation} ${threshold}.`;
  });
  const remaining = book.book.rules.length - descriptions.length;
  const tail =
    remaining > 0
      ? ` ${remaining} more saved ${remaining === 1 ? "trigger is" : "triggers are"} included in the source evidence.`
      : "";
  const nextStep = met > 0 ? " Review the named holding in Investments." : "";
  return {
    text: `Saved investment signals: ${counts}.${descriptions.length ? ` ${descriptions.join(" ")}` : ""}${tail}${nextStep}`,
    source: provenance,
  };
}

function source(book: HouseholdInvestmentBook | null): InvestmentSignalFactsAnswer["source"] {
  const evaluations = new Map(book?.ruleEvaluations.map((entry) => [entry.rule.rule.id, entry]));
  return {
    kind: "saved-investment-signals",
    evaluatedAt: book?.evaluatedAt ?? null,
    rules: (book?.book.rules ?? []).map((stored) => {
      const evaluated = evaluations.get(stored.rule.id);
      return {
        ruleId: stored.rule.id,
        ruleRevision: stored.revision,
        lotId: stored.rule.lotId,
        quoteId: evaluated?.quoteId ?? null,
        status: evaluated?.evaluation.status ?? "unavailable",
      };
    }),
  };
}

function formatUnitPrice(value: { currency: string; minorAtoms: string; scale: number }): string {
  const negative = value.minorAtoms.startsWith("-");
  const currencyDigits =
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: value.currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const decimalPlaces = value.scale + currencyDigits;
  const digits = value.minorAtoms.replace(/^-/, "").padStart(decimalPlaces + 1, "0");
  const whole = (decimalPlaces === 0 ? digits : digits.slice(0, -decimalPlaces)) || "0";
  const fraction = decimalPlaces ? digits.slice(-decimalPlaces).replace(/0+$/, "") : "";
  return `${negative ? "−" : ""}${value.currency} ${BigInt(whole).toLocaleString("en-US")}${fraction ? `.${fraction}` : ""}`;
}

function formatTimestamp(value: string): string {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return "an unavailable time";
  return `${new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(timestamp)} UTC`;
}

function formatQuantity(value: { atoms: string; scale: number }): string {
  const negative = value.atoms.startsWith("-");
  const digits = value.atoms.replace(/^-/, "").padStart(value.scale + 1, "0");
  const whole = (value.scale === 0 ? digits : digits.slice(0, -value.scale)) || "0";
  const fraction = value.scale ? `.${digits.slice(-value.scale).replace(/0+$/, "")}` : "";
  return `${negative ? "−" : ""}${BigInt(whole).toLocaleString("en-US")}${fraction === "." ? "" : fraction}`;
}
