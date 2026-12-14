import { formatMoneyValue } from "../ui/money-input.ts";
import type { HouseholdCreditCardBook } from "../server/credit-card-service.ts";

export type CreditCardFactsAnswer = Readonly<{
  text: string;
  source: Readonly<{
    kind: "household-credit-card-plan";
    strategyRevision: number;
    statements: readonly Readonly<{ accountId: string; statementRevision: number | null }>[];
  }>;
}>;

/** Adds statement-backed card evidence to the saved debt-budget narration. */
export function appendCreditCardFacts(
  text: string,
  book: HouseholdCreditCardBook,
): CreditCardFactsAnswer {
  const details = book.cards.map(({ account, statement, payoff }) => {
    if (!statement) return `${account.name}: no credit-card statement is recorded yet.`;
    const recorded = `${account.name}: statement balance ${formatMoneyValue(statement.statement.balance)} as of ${statement.statement.asOfOn}.`;
    if (!payoff || payoff.status === "unavailable") {
      const reasons =
        payoff?.status === "unavailable"
          ? payoff.reasons.map(reasonText).join(" ")
          : "The saved budget does not contain enough payment information for a projection.";
      return `${recorded} Payoff estimate unavailable: ${reasons}`;
    }
    const projection = payoff.projection;
    if (BigInt(statement.statement.balance.minor) === 0n) {
      return `${recorded} The recorded balance is zero, so no payoff is needed as of this statement.`;
    }
    const estimate =
      projection.status === "paid-off" && projection.payoffOn
        ? `Monthly estimate: paid off by ${projection.payoffOn}, with ${formatMoneyValue(projection.totalInterest)} in modeled interest.`
        : projection.status === "schedule-exhausted"
          ? `Monthly estimate stops after the last known committed payment on ${projection.rows.at(-1)?.paymentOn}; modeled interest through that date is ${formatMoneyValue(projection.totalInterest)}. No later payment schedule is recorded.`
          : `Monthly estimate: the balance remains after ${projection.rows.length} modeled payments; modeled interest is ${formatMoneyValue(projection.totalInterest)}.`;
    const firstShortfall = projection.rows[0]?.minimumShortfall;
    const shortfall =
      firstShortfall && BigInt(firstShortfall.minor) > 0n
        ? ` The first modeled payment is ${formatMoneyValue(firstShortfall)} below the statement minimum.`
        : "";
    return `${recorded} ${estimate}${shortfall} Model assumes the current APR and statement minimum stay unchanged, with monthly interest and no new charges or fees.`;
  });
  const revisions = book.cards.map(({ account, statement }) =>
    Object.freeze({
      accountId: account.id,
      statementRevision: statement?.revision ?? null,
    }),
  );
  return Object.freeze({
    text: details.length ? `${text} ${details.join(" ")}` : text,
    source: Object.freeze({
      kind: "household-credit-card-plan",
      strategyRevision: book.strategyRevision,
      statements: Object.freeze(revisions),
    }),
  });
}

function reasonText(reason: string): string {
  switch (reason) {
    case "future-percentage-basis-unknown":
      return "Future income for a percentage commitment is unknown.";
    case "income-schedule-missing":
      return "A linked paycheck schedule is missing.";
    case "strategy-currency-mismatch":
      return "The saved budget currency does not match the card statement.";
    case "debt-payment-missing":
      return "There is no saved payoff commitment for this card.";
    case "payment-schedule-exhausted":
      return "No future committed payment dates are available for a projection.";
    default:
      return "The saved inputs do not support a reliable estimate.";
  }
}
