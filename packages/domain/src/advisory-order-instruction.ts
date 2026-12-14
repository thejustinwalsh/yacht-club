import type { GeneratedSaleComparisonDto } from "./generated-sale-comparison.ts";
import type {
  AdvisoryOrderValidationReason,
  BrokerCapabilityProfile,
} from "./advisory-order-validation.ts";
import { validateAdvisoryOrder } from "./advisory-order-validation.ts";
import { isCalendarDate } from "./schedules.ts";
import type { FixedQuantityDto, UnitPriceDto } from "./investment-rules.ts";
import {
  calculateOrderQuantityAvailability,
  type OrderQuantityAvailability,
} from "./order-quantity-availability.ts";

export type AdvisoryOrderCoverage =
  | Readonly<{ state: "unknown"; reason: "no-importer" | "incomplete" }>
  | Readonly<{
      state: "complete";
      source: "read-only-import";
      importId: string;
      importedAt: string;
      asOf: string;
      accountId: string;
      assetId: string;
      complete: true;
      openSellOrders: readonly Readonly<{
        orderId: string;
        remainingQuantity: FixedQuantityDto;
      }>[];
      activeReservations: readonly Readonly<{
        reservationId: string;
        lotId: string;
        quantity: FixedQuantityDto;
      }>[];
    }>;

export type AdvisoryOrderInstructionInput = Readonly<{
  comparison: GeneratedSaleComparisonDto;
  capabilityProfile: BrokerCapabilityProfile;
  scope: BrokerCapabilityProfile["scope"];
  order: Readonly<{
    quantity: FixedQuantityDto;
    limitPrice: UnitPriceDto;
    lotInstruction: "specific-lots" | "broker-default";
  }>;
  /** Null until a trusted quote receipt can be resolved for the captured quote ID. */
  quoteReceipt: Readonly<{ quoteId: string; receivedAt: string }> | null;
  /** Null until complete imported open-sell coverage and current reservations exist. */
  coverage: AdvisoryOrderCoverage | null;
  asOf: string;
  maxAgeSeconds: number;
  reviewDeadline: string;
}>;

export type AdvisoryOrderInstructionBlocker =
  | AdvisoryOrderValidationReason
  | "comparison-quantity-mismatch"
  | "comparison-currency-mismatch"
  | "comparison-snapshot-invalid"
  | "sale-date-not-current"
  | "quote-received-at-unknown"
  | "quote-receipt-mismatch"
  | "quote-timestamp-invalid"
  | "quote-stale"
  | "quote-delayed"
  | "coverage-unknown"
  | "coverage-scope-mismatch"
  | "coverage-import-stale"
  | "external-order-lot-allocation-unknown"
  | "broker-lot-allocation-unknown"
  | "tax-snapshot-unapproved"
  | "tax-estimate-unavailable"
  | "goal-snapshot-unavailable"
  | "goal-snapshot-invalid"
  | "household-coverage-unavailable"
  | "review-deadline-invalid"
  | "broker-expiry-rule-unknown";

export type AdvisoryOrderPlanSnapshot = Readonly<{
  comparison: GeneratedSaleComparisonDto;
  comparisonId: string;
  capabilityProfile: BrokerCapabilityProfile;
  capability: Readonly<{
    brokerId: string;
    revision: number;
    state: "verified" | "unverified";
  }>;
  order: Readonly<{
    side: "sell";
    type: "limit";
    quantity: FixedQuantityDto;
    limitPrice: UnitPriceDto;
    timeInForce: "day";
    session: "regular";
    lotInstruction: "specific-lots" | "broker-default";
    selectedLots: readonly Readonly<{ lotId: string; quantity: FixedQuantityDto }>[];
  }>;
  marketEvidence: Readonly<{
    quoteId: string;
    observedAt: string;
    receivedAt: string | null;
    source: string;
    delayed: boolean;
    asOf: string;
    maxAgeSeconds: number;
    freshness: "fresh" | "stale" | "unavailable";
  }>;
  position: Readonly<{
    accountId: string;
    assetId: string;
    lotId: string;
    heldQuantity: FixedQuantityDto;
    reservedQuantity: FixedQuantityDto | null;
    externallyOpenQuantity: FixedQuantityDto | null;
    availableQuantity: FixedQuantityDto | null;
  }>;
  coverage: AdvisoryOrderCoverage | null;
  reviewDeadline: string;
  brokerExpiry: null;
  brokerExpiryRule: "next-regular-session-close" | null;
  status: "draft" | "ready-for-review";
  blockers: readonly AdvisoryOrderInstructionBlocker[];
}>;

/** Builds a frozen, human-review sell instruction. It never submits an order. */
export function buildAdvisoryOrderPlanSnapshot(
  input: AdvisoryOrderInstructionInput,
): AdvisoryOrderPlanSnapshot {
  const { comparison, capabilityProfile, order, coverage } = input;
  const { lot, quote, taxLotMetadata } = comparison.evidence;
  const evaluation = comparison.evidence.evaluatedAt;
  const quoteReceipt = input.quoteReceipt;
  const taxEstimateMatches =
    comparison.result.estimate.kind === "estimated" &&
    comparison.result.estimate.assumptionsId === comparison.evidence.tax.id;
  const blockers = new Set<AdvisoryOrderInstructionBlocker>();
  let availability: OrderQuantityAvailability;
  let reservedQuantity: FixedQuantityDto | null = null;
  let externallyOpenQuantity: FixedQuantityDto | null = null;
  let availableQuantity: FixedQuantityDto | null = null;

  if (
    !validQuantity(order.quantity) ||
    !validPrice(order.limitPrice) ||
    !validQuantity(comparison.result.economics.quantity)
  ) {
    blockers.add("invalid-parameters");
  }
  if (order.lotInstruction !== "specific-lots") blockers.add("broker-lot-allocation-unknown");
  if (
    comparison.householdId !== comparison.input.householdId ||
    comparison.requestId !== comparison.input.requestId ||
    comparison.input.lotId !== lot.id ||
    comparison.result.economics.lotId !== lot.id ||
    quote.assetId !== lot.assetId ||
    !validInstant(comparison.recordedAt) ||
    !validInstant(input.asOf) ||
    Date.parse(comparison.recordedAt) > Date.parse(input.asOf) ||
    (validInstant(evaluation) && Date.parse(comparison.recordedAt) < Date.parse(evaluation)) ||
    ("saleQuantity" in comparison.input &&
      !sameQuantity(comparison.input.saleQuantity, comparison.result.economics.quantity))
  )
    blockers.add("comparison-snapshot-invalid");
  if (validInstant(input.asOf) && comparison.input.saleOn !== newYorkCalendarDate(input.asOf))
    blockers.add("sale-date-not-current");
  if (
    comparison.evidence.tax.status !== "approved" ||
    !Number.isSafeInteger(comparison.evidence.assumptionsRevision) ||
    comparison.evidence.assumptionsRevision < 1 ||
    !Number.isSafeInteger(comparison.evidence.metadataRevision) ||
    comparison.evidence.metadataRevision < 1 ||
    comparison.evidence.tax.accountIds.includes(taxLotMetadata.accountId) === false ||
    comparison.evidence.tax.assetTaxProfile !== taxLotMetadata.assetTaxProfile ||
    !taxEstimateMatches ||
    comparison.input.saleOn < comparison.evidence.tax.effectiveFrom ||
    (comparison.evidence.tax.effectiveThrough !== null &&
      comparison.input.saleOn > comparison.evidence.tax.effectiveThrough) ||
    taxLotMetadata.accountId === "" ||
    taxLotMetadata.lotId !== comparison.input.lotId ||
    comparison.evidence.tax.id === ""
  )
    blockers.add("tax-snapshot-unapproved");
  if (comparison.result.estimate.kind === "blocked") blockers.add("tax-estimate-unavailable");
  const goal = comparison.evidence.goal;
  if (goal === null) blockers.add("goal-snapshot-unavailable");
  else if (
    goal.householdId !== comparison.householdId ||
    !Number.isSafeInteger(goal.revision) ||
    goal.revision < 1 ||
    !isCalendarDate(goal.asOfOn) ||
    goal.asOfOn > comparison.input.saleOn
  )
    blockers.add("goal-snapshot-invalid");
  const householdCoverage = comparison.result.savedMortgageCoverage;
  if (
    !householdCoverage ||
    householdCoverage.status !== "estimated" ||
    !comparison.evidence.savedMortgageCoverage ||
    !validRevision(comparison.evidence.savedMortgageCoverage.strategyRevision) ||
    !validRevision(comparison.evidence.savedMortgageCoverage.goalRevision) ||
    comparison.evidence.savedMortgageCoverage.goalRevision !== goal?.revision ||
    comparison.evidence.savedMortgageCoverage.saleOn !== comparison.input.saleOn ||
    !validInstant(comparison.evidence.savedMortgageCoverage.evaluatedAt ?? "") ||
    !validInstant(input.asOf) ||
    Date.parse(comparison.evidence.savedMortgageCoverage.evaluatedAt ?? "") >
      Date.parse(input.asOf) ||
    Date.parse(input.asOf) -
      Date.parse(comparison.evidence.savedMortgageCoverage.evaluatedAt ?? "") >
      input.maxAgeSeconds * 1000 ||
    !comparison.evidence.savedMortgageCoverage.mortgage ||
    !validRevision(comparison.evidence.savedMortgageCoverage.mortgage.revision) ||
    !comparison.evidence.savedMortgageCoverage.policy ||
    comparison.evidence.savedMortgageCoverage.policy.mortgageId !==
      comparison.evidence.savedMortgageCoverage.mortgage.id ||
    comparison.evidence.savedMortgageCoverage.policy.goalId !==
      goal?.goals.find(
        (item) => item.id === comparison.evidence.savedMortgageCoverage?.policy?.goalId,
      )?.id ||
    !isCalendarDate(comparison.evidence.savedMortgageCoverage.mortgage.asOfOn) ||
    comparison.evidence.savedMortgageCoverage.mortgage.asOfOn > comparison.input.saleOn ||
    householdCoverage.coverage === null ||
    !coverageSelectionMatchesComparison(comparison)
  )
    blockers.add("household-coverage-unavailable");

  if (!sameQuantity(order.quantity, comparison.result.economics.quantity))
    blockers.add("comparison-quantity-mismatch");
  if (!validPrice(order.limitPrice) || !validPrice(quote.unitPrice))
    blockers.add("invalid-parameters");
  else if (order.limitPrice.currency !== quote.unitPrice.currency)
    blockers.add("comparison-currency-mismatch");
  if (!validInstant(input.asOf) || !validInstant(evaluation))
    blockers.add("quote-timestamp-invalid");
  if (!Number.isSafeInteger(input.maxAgeSeconds) || input.maxAgeSeconds <= 0)
    blockers.add("quote-timestamp-invalid");
  if (
    !validInstant(input.reviewDeadline) ||
    !validInstant(input.asOf) ||
    Date.parse(input.reviewDeadline) <= Date.parse(input.asOf)
  )
    blockers.add("review-deadline-invalid");

  if (quoteReceipt === null) {
    blockers.add("quote-received-at-unknown");
    blockers.add("quote-stale");
  } else if (quoteReceipt.quoteId !== comparison.input.quoteId) {
    blockers.add("quote-receipt-mismatch");
    blockers.add("quote-stale");
  } else if (
    !validInstant(quote.observedAt) ||
    !validInstant(quoteReceipt.receivedAt) ||
    !validInstant(input.asOf) ||
    !validInstant(evaluation) ||
    Date.parse(quote.observedAt) > Date.parse(quoteReceipt.receivedAt) ||
    Date.parse(quoteReceipt.receivedAt) > Date.parse(evaluation) ||
    Date.parse(evaluation) > Date.parse(input.asOf)
  ) {
    blockers.add("quote-timestamp-invalid");
    blockers.add("quote-stale");
  } else if (
    Date.parse(input.asOf) - Date.parse(quote.observedAt) > input.maxAgeSeconds * 1000 ||
    Date.parse(input.asOf) - Date.parse(quoteReceipt.receivedAt) > input.maxAgeSeconds * 1000
  ) {
    blockers.add("quote-stale");
  }
  if (quote.delayed) blockers.add("quote-delayed");

  if (
    taxLotMetadata.accountId === "" ||
    taxLotMetadata.lotId !== lot.id ||
    (coverage?.state === "complete" &&
      (coverage.accountId !== taxLotMetadata.accountId || coverage.assetId !== lot.assetId))
  )
    blockers.add("coverage-scope-mismatch");

  if (coverage?.state !== "complete") {
    blockers.add("coverage-unknown");
    availability = { status: "unavailable", reason: "external-open-orders-unknown" };
  } else if (
    !coverage.complete ||
    typeof coverage.importId !== "string" ||
    coverage.importId.length === 0 ||
    typeof coverage.accountId !== "string" ||
    coverage.accountId.length === 0 ||
    typeof coverage.assetId !== "string" ||
    coverage.assetId.length === 0 ||
    !Array.isArray(coverage.openSellOrders) ||
    !Array.isArray(coverage.activeReservations) ||
    coverage.openSellOrders.some(
      (item) =>
        !isRecord(item) ||
        typeof item.orderId !== "string" ||
        item.orderId.length === 0 ||
        !validQuantity(item.remainingQuantity),
    ) ||
    coverage.activeReservations.some(
      (item) =>
        !isRecord(item) ||
        typeof item.reservationId !== "string" ||
        item.reservationId.length === 0 ||
        typeof item.lotId !== "string" ||
        item.lotId.length === 0 ||
        !validQuantity(item.quantity),
    ) ||
    !validInstant(coverage.importedAt) ||
    !validInstant(coverage.asOf) ||
    Date.parse(coverage.importedAt) > Date.parse(input.asOf) ||
    Date.parse(coverage.asOf) > Date.parse(coverage.importedAt) ||
    Date.parse(coverage.asOf) > Date.parse(input.asOf) ||
    Date.parse(input.asOf) - Date.parse(coverage.importedAt) > input.maxAgeSeconds * 1000 ||
    Date.parse(input.asOf) - Date.parse(coverage.asOf) > input.maxAgeSeconds * 1000
  ) {
    blockers.add("coverage-import-stale");
    availability = { status: "unavailable", reason: "external-open-orders-unknown" };
  } else {
    const hasExternalOpenSells = coverage.openSellOrders.length > 0;
    const reservationsForSelectedLot = coverage.activeReservations.filter(
      (item) => item.lotId === lot.id,
    );
    if (
      reservationsForSelectedLot.some(
        (item) => !item.reservationId || !validQuantity(item.quantity),
      )
    )
      blockers.add("quantity-unavailable");
    if (
      coverage.openSellOrders.some(
        (item) => !item.orderId || !validQuantity(item.remainingQuantity),
      )
    )
      blockers.add("coverage-import-stale");
    if (hasExternalOpenSells) blockers.add("external-order-lot-allocation-unknown");
    try {
      availability = calculateOrderQuantityAvailability({
        heldQuantity: lot.quantity,
        activeReservations: reservationsForSelectedLot.map((item) => item.quantity),
        importedOpenSells: hasExternalOpenSells
          ? null
          : sumQuantities(coverage.openSellOrders.map((item) => item.remainingQuantity)),
        requestedQuantity: order.quantity,
      });
      if (availability.status === "available") {
        reservedQuantity = availability.reservedQuantity;
        externallyOpenQuantity = availability.externallyOpenQuantity;
        availableQuantity = availability.availableQuantity;
      }
    } catch {
      blockers.add("quantity-unavailable");
      availability = { status: "unavailable", reason: "external-open-orders-unknown" };
    }
  }

  const validation = validateAdvisoryOrder({
    profile: capabilityProfile,
    accountType: input.scope.accountType,
    assetClass: input.scope.assetClass,
    jurisdiction: input.scope.jurisdiction,
    instrumentVenue: input.scope.instrumentVenue,
    orderType: "limit",
    timeInForce: "day",
    session: "regular",
    quantity: order.quantity,
    limitPrice: order.limitPrice,
    stopPrice: null,
    lotInstruction: order.lotInstruction,
    availability,
  });
  if (validation.status === "unavailable")
    for (const reason of validation.reasons) blockers.add(reason);
  if (
    capabilityProfile.regularDayExpiry.state !== "supported" ||
    capabilityProfile.regularDayExpiry.rule !== "next-regular-session-close"
  )
    blockers.add("broker-expiry-rule-unknown");

  const resultBlockers = [...blockers];
  const selectedLots =
    order.lotInstruction === "specific-lots" ? [{ lotId: lot.id, quantity: order.quantity }] : [];
  const cleanCopy = <T>(value: T): T => structuredClone(value);
  const snapshot: AdvisoryOrderPlanSnapshot = {
    comparison: cleanCopy(comparison),
    comparisonId: comparison.id,
    capabilityProfile: cleanCopy(capabilityProfile),
    capability: {
      brokerId: capabilityProfile.brokerId,
      revision: capabilityProfile.revision,
      state: resultBlockers.length === 0 ? "verified" : "unverified",
    },
    order: {
      side: "sell",
      type: "limit",
      quantity: { ...order.quantity },
      limitPrice: { ...order.limitPrice },
      timeInForce: "day",
      session: "regular",
      lotInstruction: order.lotInstruction,
      selectedLots,
    },
    marketEvidence: {
      quoteId: comparison.input.quoteId,
      observedAt: quote.observedAt,
      receivedAt: quoteReceipt?.receivedAt ?? null,
      source: quote.source,
      delayed: quote.delayed,
      asOf: input.asOf,
      maxAgeSeconds: input.maxAgeSeconds,
      freshness: resultBlockers.some((item) => item.startsWith("quote-")) ? "stale" : "fresh",
    },
    position: {
      accountId: taxLotMetadata.accountId,
      assetId: lot.assetId,
      lotId: lot.id,
      heldQuantity: { ...lot.quantity },
      reservedQuantity,
      externallyOpenQuantity,
      availableQuantity,
    },
    coverage: coverage === null ? null : cleanCopy(coverage),
    reviewDeadline: input.reviewDeadline,
    brokerExpiry: null,
    brokerExpiryRule:
      capabilityProfile.regularDayExpiry.state === "supported"
        ? capabilityProfile.regularDayExpiry.rule
        : null,
    status: resultBlockers.length === 0 ? "ready-for-review" : "draft",
    blockers: resultBlockers,
  };
  return deepFreeze(snapshot);
}

function sameQuantity(left: FixedQuantityDto, right: FixedQuantityDto): boolean {
  if (!validQuantity(left) || !validQuantity(right)) return false;
  const scale = Math.max(left.scale, right.scale);
  return (
    BigInt(left.atoms) * 10n ** BigInt(scale - left.scale) ===
    BigInt(right.atoms) * 10n ** BigInt(scale - right.scale)
  );
}

function coverageSelectionMatchesComparison(comparison: GeneratedSaleComparisonDto): boolean {
  const evidence = comparison.evidence.savedMortgageCoverage;
  const policy = evidence?.policy;
  if (!evidence || !policy || !Array.isArray(evidence.entries)) return false;
  const selection = policy.selections.find((entry) => entry.lotId === comparison.input.lotId);
  const coverageEntry = evidence.entries.find((entry) => entry.lotId === comparison.input.lotId);
  if (
    !selection ||
    !coverageEntry ||
    coverageEntry.status !== "estimated" ||
    !coverageEntry.quantity ||
    !coverageEntry.economics ||
    !coverageEntry.tax ||
    coverageEntry.tax.kind !== "estimated" ||
    !coverageEntry.provenance ||
    !sameQuantity(coverageEntry.quantity, comparison.result.economics.quantity) ||
    !sameQuantity(coverageEntry.economics.quantity, comparison.result.economics.quantity) ||
    coverageEntry.provenance.quoteId !== comparison.input.quoteId ||
    coverageEntry.provenance.quoteObservedAt !== comparison.evidence.quote.observedAt ||
    coverageEntry.provenance.metadataRevision !== comparison.evidence.metadataRevision ||
    coverageEntry.provenance.taxAssumptionsId !== comparison.evidence.tax.id ||
    coverageEntry.provenance.taxAssumptionsRevision !== comparison.evidence.assumptionsRevision ||
    coverageEntry.provenance.ruleId !== comparison.input.ruleId ||
    (comparison.input.ruleId !== null &&
      coverageEntry.provenance.ruleRevision !== comparison.input.expectedRuleRevision) ||
    selection.taxAssumptionsId !== comparison.evidence.tax.id ||
    selection.fees === null ||
    selection.fees.currency !== comparison.input.fees.currency ||
    selection.fees.minor !== comparison.input.fees.minor
  )
    return false;
  if (selection.quantity.kind === "sell-rule")
    return selection.quantity.ruleId === comparison.input.ruleId;
  return comparison.input.ruleId === null;
}

function sumQuantities(values: readonly FixedQuantityDto[]): FixedQuantityDto {
  const scale = values.reduce((highest, value) => Math.max(highest, value.scale), 0);
  const atoms = values.reduce(
    (sum, value) => sum + BigInt(value.atoms) * 10n ** BigInt(scale - value.scale),
    0n,
  );
  return { atoms: atoms.toString(), scale };
}

function validInstant(value: string): boolean {
  return (
    typeof value === "string" &&
    /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}

function validQuantity(value: unknown): value is FixedQuantityDto {
  return Boolean(
    isRecord(value) &&
    typeof value.atoms === "string" &&
    /^(?:0|[1-9]\d*)$/.test(value.atoms) &&
    value.atoms.length <= 128 &&
    typeof value.scale === "number" &&
    Number.isSafeInteger(value.scale) &&
    value.scale >= 0 &&
    value.scale <= 18 &&
    value.atoms !== "0",
  );
}

function validPrice(value: unknown): value is UnitPriceDto {
  return Boolean(
    isRecord(value) &&
    typeof value.currency === "string" &&
    /^[A-Z]{3}$/.test(value.currency) &&
    typeof value.minorAtoms === "string" &&
    /^(?:0|[1-9]\d*)$/.test(value.minorAtoms) &&
    value.minorAtoms.length <= 128 &&
    typeof value.scale === "number" &&
    Number.isSafeInteger(value.scale) &&
    value.scale >= 0 &&
    value.scale <= 18 &&
    value.minorAtoms !== "0",
  );
}

function validRevision(value: number | null): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function newYorkCalendarDate(value: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const key of Object.keys(value)) deepFreeze(Reflect.get(value, key));
    Object.freeze(value);
  }
  return value;
}
