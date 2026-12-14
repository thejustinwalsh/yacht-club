import {
  assertSameCurrency,
  CurrencyMismatchError,
  moneyFromDto,
  moneyToDto,
  type MoneyDto,
} from "./money.ts";
import { paycheckProposalBaseline } from "./paycheck-proposal-baseline.ts";
import type { LedgerSourceTransactionDto } from "./ledger-reconciliation.ts";
import type {
  PaycheckObligationReservationDto,
  PaycheckReviewDto,
  PayPeriodPlanProposalDto,
} from "./paycheck-review.ts";
import type { AllocationTarget } from "./household-strategy.ts";
import { addCalendarDays, assertCalendarDate, compareCalendarDates } from "./schedules.ts";

export type AggregateStrategyOccurrenceScope =
  | Readonly<{ allocationId: string; scope: "global" }>
  | Readonly<{ allocationId: string; scope: "per-paycheck"; incomeSourceId: string }>;

export type HouseholdPaycheckAggregateInput = Readonly<{
  reviews: readonly Readonly<{
    review: PaycheckReviewDto;
    proposal: PayPeriodPlanProposalDto;
  }>[];
  sources: readonly LedgerSourceTransactionDto[];
  attributions: readonly Readonly<{
    sourceId: string;
    splits: readonly Readonly<{
      obligationId: string;
      dueOn: string;
      amount: MoneyDto;
    }>[];
  }>[];
  householdTimeZone: string;
  strategyOccurrenceScopes?: readonly AggregateStrategyOccurrenceScope[];
}>;

export type HouseholdPaycheckAggregate = Readonly<{
  status: "single-period" | "combined-period" | "mixed-currencies" | "unavailable";
  actualIncome: MoneyDto | null;
  savings: MoneyDto | null;
  reserved: MoneyDto | null;
  flexibleRemainder: MoneyDto | null;
  strategyProtected: MoneyDto | null;
  categorySpendable: MoneyDto | null;
  spending: MoneyDto | null;
  refunds: MoneyDto | null;
  netSpending: MoneyDto | null;
  availableSpending: MoneyDto | null;
  remainingReserved: MoneyDto | null;
  sourceIds: readonly string[];
  reservationOccurrences: readonly Readonly<{
    obligationId: string;
    dueOn: string;
    amount: MoneyDto;
  }>[];
  strategyOccurrences: readonly Readonly<{
    allocationId: string;
    on: string;
    amount: MoneyDto;
    targetKind: AllocationTarget["kind"];
    targetId: string;
    funding: "available-cash" | "payroll-withheld";
  }>[];
  reviewIds: readonly string[];
  depositEventIds: readonly string[];
  period: Readonly<{ startsOn: string; endsOn: string }> | null;
  nextPaydayOn: string | null;
  dailyActivity: readonly Readonly<{
    date: string;
    spending: MoneyDto;
    refunds: MoneyDto;
    netSpending: MoneyDto;
  }>[];
  unresolved: readonly Readonly<{
    allocationId: string;
    reason: "missing-occurrence-scope" | "conflicting-occurrence";
  }>[];
}>;

type MutableMoney = { currency: string; minor: bigint };
type ReviewEntry = HouseholdPaycheckAggregateInput["reviews"][number];

export function aggregateHouseholdPaychecks(
  input: HouseholdPaycheckAggregateInput,
): HouseholdPaycheckAggregate {
  if (input.reviews.length === 0)
    throw new RangeError("At least one completed paycheck review is required.");
  const seenReviews = new Set<string>();
  const seenDeposits = new Set<string>();
  for (const entry of input.reviews) {
    if (entry.review.status !== "completed" || entry.review.period === null)
      throw new RangeError("Only completed reviews with periods can be aggregated.");
    if (
      entry.review.id === "" ||
      entry.proposal.sourceReviewId !== entry.review.id ||
      entry.proposal.sourceDepositEventId !== entry.review.deposit.eventId
    )
      throw new RangeError("Proposal and review identities must match.");
    if (seenReviews.has(entry.review.id)) throw new RangeError("A review may appear once.");
    if (seenDeposits.has(entry.review.deposit.eventId))
      throw new RangeError("A deposit event may appear once.");
    seenReviews.add(entry.review.id);
    seenDeposits.add(entry.review.deposit.eventId);
  }
  const selectedPeriods = input.reviews.map((entry) => entry.review.period!);
  const latestStart = selectedPeriods.reduce(
    (latest, period) =>
      compareCalendarDates(period.startsOn, latest) > 0 ? period.startsOn : latest,
    selectedPeriods[0]!.startsOn,
  );
  const earliestEnd = selectedPeriods.reduce(
    (earliest, period) =>
      compareCalendarDates(period.endsOn, earliest) < 0 ? period.endsOn : earliest,
    selectedPeriods[0]!.endsOn,
  );
  if (compareCalendarDates(latestStart, earliestEnd) > 0)
    throw new RangeError("Selected paycheck periods do not overlap.");
  const currency = moneyFromDto(input.reviews[0].review.actualIncome).currency;
  try {
    for (const entry of input.reviews)
      assertSameCurrency({ currency, minor: 0n }, moneyFromDto(entry.review.actualIncome));
    for (const entry of input.reviews) {
      for (const amount of [
        entry.review.allocation.reserved,
        entry.review.allocation.savings,
        entry.review.allocation.flexibleRemainder,
      ]) {
        if (amount !== null) assertSameCurrency({ currency, minor: 0n }, moneyFromDto(amount));
      }
      for (const reservation of entry.review.reservations)
        assertSameCurrency({ currency, minor: 0n }, moneyFromDto(reservation.amount));
      for (const allocationEntry of entry.proposal.allocations)
        assertSameCurrency({ currency, minor: 0n }, moneyFromDto(allocationEntry.amount));
      for (const allocationEntry of entry.proposal.strategyAllocations ?? [])
        assertSameCurrency({ currency, minor: 0n }, moneyFromDto(allocationEntry.amount));
    }
    for (const attribution of input.attributions)
      for (const split of attribution.splits)
        assertSameCurrency({ currency, minor: 0n }, moneyFromDto(split.amount));
  } catch (error) {
    if (error instanceof CurrencyMismatchError) return mixedCurrency(input);
    throw error;
  }

  const totals = new Map<string, MutableMoney>();
  const add = (value: MoneyDto, key: string): bigint => {
    const money = moneyFromDto(value);
    assertSameCurrency({ currency, minor: 0n }, money);
    const current = totals.get(key) ?? { currency, minor: 0n };
    current.minor += money.minor;
    totals.set(key, current);
    return money.minor;
  };
  for (const entry of input.reviews) {
    add(entry.review.actualIncome, "income");
    const baseline = paycheckProposalBaseline(entry.review, entry.proposal);
    const savings = baseline.savings;
    const flexible = baseline.flexibleRemainder;
    const reserved = baseline.reserved;
    if (savings === null || flexible === null || reserved === null)
      return unavailable(input, "unresolved");
    if (moneyFromDto(savings).minor < 0n || moneyFromDto(reserved).minor < 0n)
      return unavailable(input, "unresolved");
    const effectiveReservations = new Map<string, bigint>();
    for (const reservation of entry.review.reservations) {
      const amount = moneyFromDto(reservation.amount);
      const key = `${reservation.obligationId}\u0000${reservation.dueOn}`;
      if (effectiveReservations.has(key)) return unavailable(input, "unresolved");
      effectiveReservations.set(
        key,
        (effectiveReservations.get(key) ?? 0n) > amount.minor
          ? (effectiveReservations.get(key) ?? 0n)
          : amount.minor,
      );
    }
    for (const allocationEntry of entry.proposal.strategyAllocations ?? []) {
      if (
        allocationEntry.funding !== "available-cash" ||
        allocationEntry.target.kind !== "obligation"
      )
        continue;
      const amount = moneyFromDto(allocationEntry.amount).minor;
      const key = `${allocationEntry.target.id}\u0000${allocationEntry.on}`;
      effectiveReservations.set(
        key,
        (effectiveReservations.get(key) ?? 0n) > amount
          ? (effectiveReservations.get(key) ?? 0n)
          : amount,
      );
    }
    const effectiveReserved = [...effectiveReservations.values()].reduce(
      (sum, amount) => sum + amount,
      0n,
    );
    if (effectiveReserved !== moneyFromDto(reserved).minor) return unavailable(input, "unresolved");
    const strategyEntries = (entry.proposal.strategyAllocations ?? []).filter(
      (item) => item.funding === "available-cash" && item.target.kind !== "obligation",
    );
    if (strategyEntries.some((item) => moneyFromDto(item.amount).minor < 0n))
      return unavailable(input, "unresolved");
    const strategyCash = strategyEntries.reduce(
      (total, item) => total + moneyFromDto(item.amount).minor,
      0n,
    );
    if (
      moneyFromDto(entry.review.actualIncome).minor !==
      moneyFromDto(savings).minor +
        moneyFromDto(reserved).minor +
        moneyFromDto(flexible).minor +
        strategyCash
    )
      return unavailable(input, "unresolved");
    add(savings, "savings");
  }

  const reservationMap = new Map<string, { obligationId: string; dueOn: string; amount: bigint }>();
  const strategyMap = new Map<
    string,
    {
      allocationId: string;
      on: string;
      amount: bigint;
      targetKind: AllocationTarget["kind"];
      targetId: string;
      funding: "available-cash" | "payroll-withheld";
    }
  >();
  const unresolved: Array<{
    allocationId: string;
    reason: "missing-occurrence-scope" | "conflicting-occurrence";
  }> = [];
  const scopes = new Map<string, AggregateStrategyOccurrenceScope>();
  for (const scope of input.strategyOccurrenceScopes ?? []) {
    const previous = scopes.get(scope.allocationId);
    if (
      previous !== undefined &&
      (previous.scope !== scope.scope ||
        (previous.scope === "per-paycheck" &&
          scope.scope === "per-paycheck" &&
          previous.incomeSourceId !== scope.incomeSourceId))
    )
      return unavailableWith(input, [
        { allocationId: scope.allocationId, reason: "conflicting-occurrence" },
      ]);
    scopes.set(scope.allocationId, scope);
  }
  for (const entry of input.reviews) {
    for (const reservation of entry.review.reservations)
      addReservation(reservationMap, reservation, currency);
    for (const allocationEntry of entry.proposal.strategyAllocations ?? []) {
      const amount = moneyFromDto(allocationEntry.amount);
      assertSameCurrency({ currency, minor: 0n }, amount);
      const scope = scopes.get(allocationEntry.allocationId);
      if (scope === undefined) {
        unresolved.push({
          allocationId: allocationEntry.allocationId,
          reason: "missing-occurrence-scope",
        });
        continue;
      }
      const key =
        scope.scope === "global"
          ? `${allocationEntry.allocationId}\u0000${allocationEntry.on}`
          : `${allocationEntry.allocationId}\u0000${allocationEntry.on}\u0000${scope.incomeSourceId}`;
      const prior = strategyMap.get(key);
      if (
        prior !== undefined &&
        (prior.amount !== amount.minor ||
          prior.targetKind !== allocationEntry.target.kind ||
          prior.targetId !== allocationEntry.target.id ||
          prior.funding !== allocationEntry.funding)
      ) {
        unresolved.push({
          allocationId: allocationEntry.allocationId,
          reason: "conflicting-occurrence",
        });
        continue;
      }
      strategyMap.set(key, {
        allocationId: allocationEntry.allocationId,
        on: allocationEntry.on,
        amount: amount.minor,
        targetKind: allocationEntry.target.kind,
        targetId: allocationEntry.target.id,
        funding: allocationEntry.funding,
      });
      if (
        allocationEntry.target.kind === "obligation" &&
        allocationEntry.funding === "available-cash"
      ) {
        addReservation(
          reservationMap,
          {
            obligationId: allocationEntry.target.id,
            dueOn: allocationEntry.on,
            amount: allocationEntry.amount,
            essential: false,
          },
          currency,
        );
      }
    }
  }
  if (unresolved.length > 0) return unavailableWith(input, unresolved);
  const reserved = [...reservationMap.values()].reduce((sum, value) => sum + value.amount, 0n);
  let protectedCash = 0n;
  let category = 0n;
  for (const occurrence of strategyMap.values()) {
    if (occurrence.funding === "available-cash" && occurrence.targetKind !== "obligation") {
      protectedCash += occurrence.amount;
      if (occurrence.targetKind === "budget-category") category += occurrence.amount;
    }
  }
  const flexible =
    (totals.get("income")?.minor ?? 0n) -
    (totals.get("savings")?.minor ?? 0n) -
    reserved -
    protectedCash;
  totals.set("flexible", { currency, minor: flexible });
  totals.set("reserved", { currency, minor: reserved });

  let sourceMap: Map<string, LedgerSourceTransactionDto>;
  try {
    sourceMap = canonicalActivitySources(
      input.sources,
      input.reviews,
      input.householdTimeZone,
      currency,
    );
  } catch (error) {
    if (error instanceof CurrencyMismatchError) return mixedCurrency(input);
    throw error;
  }
  let spending = 0n;
  let refunds = 0n;
  for (const source of sourceMap.values()) {
    const amount = moneyFromDto(source.amount).minor;
    if (source.classification === "purchase") spending += -amount;
    if (source.classification === "refund") refunds += amount;
  }
  const covered = attributedCoverage(input.attributions, sourceMap, reservationMap, currency);
  const dailyActivity = aggregateDailyActivity(sourceMap, input.householdTimeZone, currency);
  const net = spending - refunds;
  const available = flexible + category - net + covered;
  const resultStatus = input.reviews.length === 1 ? "single-period" : "combined-period";
  return {
    status: resultStatus,
    ...provenance(input),
    dailyActivity,
    actualIncome: dto(currency, totals.get("income")?.minor ?? 0n),
    savings: dto(currency, totals.get("savings")?.minor ?? 0n),
    reserved: dto(currency, reserved),
    flexibleRemainder: dto(currency, flexible),
    strategyProtected: dto(currency, protectedCash),
    categorySpendable: dto(currency, category),
    spending: dto(currency, spending),
    refunds: dto(currency, refunds),
    netSpending: dto(currency, net),
    availableSpending: dto(currency, available),
    remainingReserved: dto(currency, reserved - covered),
    sourceIds: [...sourceMap.keys()].sort(),
    reservationOccurrences: [...reservationMap.values()].map((value) => ({
      obligationId: value.obligationId,
      dueOn: value.dueOn,
      amount: dto(currency, value.amount),
    })),
    strategyOccurrences: [...strategyMap.values()].map((value) => ({
      ...value,
      amount: dto(currency, value.amount),
    })),
    unresolved,
  };
}

function addReservation(
  map: Map<string, { obligationId: string; dueOn: string; amount: bigint }>,
  reservation: PaycheckObligationReservationDto,
  currency: string,
): void {
  const amount = moneyFromDto(reservation.amount);
  assertSameCurrency({ currency, minor: 0n }, amount);
  assertCalendarDate(reservation.dueOn);
  const key = `${reservation.obligationId}\u0000${reservation.dueOn}`;
  const previous = map.get(key);
  if (previous === undefined || amount.minor > previous.amount)
    map.set(key, {
      obligationId: reservation.obligationId,
      dueOn: reservation.dueOn,
      amount: amount.minor,
    });
}

function canonicalActivitySources(
  sources: readonly LedgerSourceTransactionDto[],
  reviews: readonly ReviewEntry[],
  timeZone: string,
  currency: string,
): Map<string, LedgerSourceTransactionDto> {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const superseded = new Set(
    sources.flatMap((source) =>
      source.status === "posted" && source.supersedesSourceId !== undefined
        ? [source.supersedesSourceId]
        : [],
    ),
  );
  const result = new Map<string, LedgerSourceTransactionDto>();
  const identities = new Map<string, string>();
  for (const source of sources) {
    const identity = JSON.stringify([
      source.accountId,
      source.postedAt,
      source.amount,
      source.status,
      source.classification,
      source.supersedesSourceId ?? null,
    ]);
    const existingIdentity = identities.get(source.sourceId);
    if (existingIdentity !== undefined) {
      if (existingIdentity !== identity)
        throw new RangeError(`Conflicting ledger source ${source.sourceId}.`);
      continue;
    }
    identities.set(source.sourceId, identity);
    if (
      source.status !== "posted" ||
      superseded.has(source.sourceId) ||
      (source.classification !== "purchase" && source.classification !== "refund")
    )
      continue;
    const sourceAmount = moneyFromDto(source.amount).minor;
    const parts = formatter.formatToParts(new Date(source.postedAt));
    const date = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
    if (
      reviews.some((entry) => {
        const period = entry.review.period;
        return (
          period !== null &&
          compareCalendarDates(period.startsOn, date) <= 0 &&
          compareCalendarDates(date, period.endsOn) <= 0
        );
      })
    )
      (() => {
        assertSameCurrency({ currency, minor: 0n }, moneyFromDto(source.amount));
        if (source.classification === "purchase" && sourceAmount >= 0n)
          throw new RangeError("Purchase sources must be negative.");
        if (source.classification === "refund" && sourceAmount <= 0n)
          throw new RangeError("Refund sources must be positive.");
        result.set(source.sourceId, source);
      })();
  }
  return result;
}

function attributedCoverage(
  attributions: HouseholdPaycheckAggregateInput["attributions"],
  sources: Map<string, LedgerSourceTransactionDto>,
  reservations: Map<string, { obligationId: string; dueOn: string; amount: bigint }>,
  currency: string,
): bigint {
  const linked = new Map<string, bigint>();
  const sourceTotals = new Map<string, bigint>();
  for (const attribution of attributions) {
    const source = sources.get(attribution.sourceId);
    if (source === undefined)
      throw new RangeError("Attribution references an unknown activity source.");
    const sourceAmount = moneyFromDto(source.amount);
    for (const split of attribution.splits) {
      const reservation = reservations.get(`${split.obligationId}\u0000${split.dueOn}`);
      if (reservation === undefined)
        throw new RangeError("Attribution references an unknown reservation occurrence.");
      const amount = moneyFromDto(split.amount);
      assertSameCurrency({ currency, minor: 0n }, amount);
      if (amount.minor === 0n || amount.minor < 0n !== sourceAmount.minor < 0n)
        throw new RangeError("Attribution amount must have the same nonzero sign as its source.");
      const key = `${attribution.sourceId}\u0000${split.obligationId}\u0000${split.dueOn}`;
      if (linked.has(key)) throw new RangeError("Duplicate activity attribution.");
      linked.set(key, amount.minor);
      const absoluteAmount = amount.minor < 0n ? -amount.minor : amount.minor;
      sourceTotals.set(
        attribution.sourceId,
        (sourceTotals.get(attribution.sourceId) ?? 0n) + absoluteAmount,
      );
    }
    const absoluteSource = sourceAmount.minor < 0n ? -sourceAmount.minor : sourceAmount.minor;
    if ((sourceTotals.get(attribution.sourceId) ?? 0n) > absoluteSource)
      throw new RangeError("Attributions cannot exceed their activity source.");
  }
  const occurrenceTotals = new Map<string, bigint>();
  for (const [key, amount] of linked) {
    const occurrence = key.slice(key.indexOf("\u0000") + 1);
    occurrenceTotals.set(occurrence, (occurrenceTotals.get(occurrence) ?? 0n) + -amount);
  }
  let covered = 0n;
  for (const [key, amount] of occurrenceTotals)
    covered +=
      amount < 0n
        ? 0n
        : amount > (reservations.get(key)?.amount ?? 0n)
          ? (reservations.get(key)?.amount ?? 0n)
          : amount;
  return covered;
}

function dto(currency: string, minor: bigint): MoneyDto {
  return moneyToDto({ currency, minor });
}

function aggregateDailyActivity(
  sources: Map<string, LedgerSourceTransactionDto>,
  timeZone: string,
  currency: string,
): HouseholdPaycheckAggregate["dailyActivity"] {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const daily = new Map<string, { spending: bigint; refunds: bigint }>();
  for (const source of sources.values()) {
    const parts = formatter.formatToParts(new Date(source.postedAt));
    const date = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
    const current = daily.get(date) ?? { spending: 0n, refunds: 0n };
    const amount = moneyFromDto(source.amount).minor;
    if (source.classification === "purchase") current.spending += -amount;
    if (source.classification === "refund") current.refunds += amount;
    daily.set(date, current);
  }
  return [...daily.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, values]) => ({
      date,
      spending: dto(currency, values.spending),
      refunds: dto(currency, values.refunds),
      netSpending: dto(currency, values.spending - values.refunds),
    }));
}

function mixedCurrency(input: HouseholdPaycheckAggregateInput): HouseholdPaycheckAggregate {
  return {
    status: "mixed-currencies",
    ...provenance(input),
    dailyActivity: [],
    actualIncome: null,
    savings: null,
    reserved: null,
    flexibleRemainder: null,
    strategyProtected: null,
    categorySpendable: null,
    spending: null,
    refunds: null,
    netSpending: null,
    availableSpending: null,
    remainingReserved: null,
    sourceIds: [],
    reservationOccurrences: [],
    strategyOccurrences: [],
    unresolved: [],
  };
}

function unavailable(
  input: HouseholdPaycheckAggregateInput,
  _reason: "unresolved",
): HouseholdPaycheckAggregate {
  return unavailableWith(
    input,
    input.reviews.flatMap((entry) =>
      (entry.proposal.strategyAllocations ?? []).map((allocationEntry) => ({
        allocationId: allocationEntry.allocationId,
        reason: "missing-occurrence-scope" as const,
      })),
    ),
  );
}

function unavailableWith(
  input: HouseholdPaycheckAggregateInput,
  unresolved: readonly Readonly<{
    allocationId: string;
    reason: "missing-occurrence-scope" | "conflicting-occurrence";
  }>[],
): HouseholdPaycheckAggregate {
  return {
    status: "unavailable",
    ...provenance(input),
    dailyActivity: [],
    actualIncome: null,
    savings: null,
    reserved: null,
    flexibleRemainder: null,
    strategyProtected: null,
    categorySpendable: null,
    spending: null,
    refunds: null,
    netSpending: null,
    availableSpending: null,
    remainingReserved: null,
    sourceIds: [],
    reservationOccurrences: [],
    strategyOccurrences: [],
    unresolved,
  };
}

function provenance(
  input: HouseholdPaycheckAggregateInput,
): Pick<HouseholdPaycheckAggregate, "reviewIds" | "depositEventIds" | "period" | "nextPaydayOn"> {
  const periods = input.reviews
    .map((entry) => entry.review.period)
    .filter((period) => period !== null);
  if (periods.length === 0)
    return {
      reviewIds: input.reviews.map((entry) => entry.review.id),
      depositEventIds: input.reviews.map((entry) => entry.review.deposit.eventId),
      period: null,
      nextPaydayOn: null,
    };
  const startsOn = periods.reduce(
    (earliest, period) =>
      compareCalendarDates(period.startsOn, earliest) < 0 ? period.startsOn : earliest,
    periods[0]!.startsOn,
  );
  const endsOn = periods.reduce(
    (latest, period) => (compareCalendarDates(period.endsOn, latest) > 0 ? period.endsOn : latest),
    periods[0]!.endsOn,
  );
  assertCalendarDate(endsOn);
  const nextPaydayOn = periods
    .map((period) => addCalendarDays(period.endsOn, 1))
    .reduce((earliest, date) => (compareCalendarDates(date, earliest) < 0 ? date : earliest));
  return {
    reviewIds: input.reviews.map((entry) => entry.review.id),
    depositEventIds: input.reviews.map((entry) => entry.review.deposit.eventId),
    period: { startsOn, endsOn },
    nextPaydayOn,
  };
}
