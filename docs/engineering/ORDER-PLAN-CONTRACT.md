# Advisory order-plan contract

Yacht Club currently stores immutable lots, quote observations, sell rules, and
evidence-only decisions. It has no broker adapter, account-linked tax-lot
selection, open-order import, execution credential, or order-placement path.
This contract defines the first advisory worksheet. It does not authorize,
create, transmit, modify, or cancel an order.

The worksheet is *broker-ready* only when the selected broker and asset have a
reviewed capability profile. Until then it is an external-execution worksheet
whose broker capability is `unverified`; it may be copied for a human to review
outside Yacht Club, but it must not assert that an order type, fractional
quantity, time-in-force, session, trigger, tax-lot instruction, or linked-order
structure is supported.

## Capability evidence is a gate

No broker profile is enabled today. A future profile is immutable by revision
and each field is `supported`, `unsupported`, or `unknown`. `supported` requires
all of the following before a worksheet can offer the field:

1. an official broker document URL, document title/version, retrieval time, and
   a bounded quotation or section reference;
2. the scoped account type, jurisdiction, asset class, instrument venue, and
   session to which the evidence applies;
3. the concrete request/confirmation fields or human workflow that establish
   the capability; and
4. a recorded profile review and a non-production contract test against a
   synthetic or broker-provided sandbox where available.

```ts
interface BrokerCapabilityProfile {
  brokerId: string;
  revision: number;
  reviewedAt: string;
  scope: {
    accountType: string;
    assetClass: string;
    jurisdiction: string | null;
    instrumentVenue: string | null;
  };
  evidence: readonly BrokerCapabilityEvidence[];
  orderTypes: Readonly<Record<"market" | "limit" | "stop" | "stop-limit" | "trailing-stop", Capability>>;
  timeInForce: Readonly<Record<"day" | "gtc" | "ioc" | "fok" | "opg" | "cls", Capability>>;
  supportsFractionalSell: Capability;
  quantityIncrement: { state: Capability; increment: FixedQuantityDto | null };
  priceTick: { state: Capability; increment: UnitPriceDto | null };
  extendedSession: Capability;
  stopTriggerBasis: { state: Capability; basis: "last-sale" | "quote" | "broker-defined" | null };
  taxLotSelection: Capability;
  linkedOrderMode: "none" | "oco" | "bracket" | "broker-defined" | "unknown";
  canReadOpenOrders: Capability;
  canReadFills: Capability;
  canReadCancellations: Capability;
  canSubmitOrders: Capability;
}

type Capability = "supported" | "unsupported" | "unknown";

interface BrokerCapabilityEvidence {
  field: string;
  sourceUrl: string;
  sourceTitle: string;
  sourceVersion: string | null;
  retrievedAt: string;
  section: string;
}
```

`canSubmitOrders` remains `unsupported` for Yacht Club even if a broker's own
documentation describes an order API. For example, Interactive Brokers' official
[new-order example](https://ibkrcampus.com/docs/web-api/trading/orders/new-order-example)
and [open-order update reference](https://ibkrcampus.com/docs/web-api/v1/ws/order-position-operations/request-live-order-updates)
show that a broker-specific protocol can require its own instrument, order type,
quantity, time-in-force, and status fields. They are evidence-model examples,
not evidence that Yacht Club supports IBKR, any other broker, or any order type.

## Persisted advisory worksheet

The first persisted object is a versioned, household-scoped `AdvisoryOrderPlan`.
It snapshots facts and assumptions instead of pointing to mutable current values.
All money and quantity fields use the existing exact DTOs; no JavaScript number
represents a quantity, price, basis, fee, or reserve.

```ts
interface AdvisoryOrderPlan {
  id: string;
  householdId: string;
  revision: number;
  status: OrderPlanStatus;
  createdAt: string;
  createdBy: AuditActor;
  reviewedAt: string | null;
  reviewDeadline: string;       // Yacht Club validity deadline
  brokerExpiry: string | null;  // external broker instruction, never inferred
  capability: { brokerId: string | null; revision: number | null; state: "verified" | "unverified" };
  goal: { id: string; amountNeeded: MoneyDto; deadline: string | null } | null;
  position: {
    accountId: string;
    assetId: string;
    selectedLots: readonly { lotId: string; quantity: FixedQuantityDto; basis: MoneyDto }[];
    heldQuantity: FixedQuantityDto;
    reservedQuantity: FixedQuantityDto;
    externallyOpenQuantity: FixedQuantityDto;
    availableQuantity: FixedQuantityDto;
  };
  marketEvidence: {
    quoteId: string | null;
    observedAt: string | null;
    receivedAt: string | null;
    source: string | null;
    delayed: boolean | null;
    asOf: string;
    maxAgeSeconds: number;
    freshness: "fresh" | "stale" | "unavailable";
  };
  taxScenario: { id: string; revision: number; asOf: string } | null;
  order: {
    side: "sell";
    type: "market" | "limit" | "stop" | "stop-limit" | "trailing-stop";
    quantity: FixedQuantityDto;
    limitPrice: UnitPriceDto | null;
    stopPrice: UnitPriceDto | null;
    trailing: { kind: "amount" | "percent"; value: string } | null;
    timeInForce: "day" | "gtc" | "ioc" | "fok" | "opg" | "cls" | null;
    session: "regular" | "extended" | "broker-defined" | null;
    lotInstruction: "specific-lots" | "broker-default" | null;
  };
  rationale: string;
  risks: readonly OrderPlanRisk[];
}

type OrderPlanStatus =
  | "draft" | "ready-for-review" | "reviewed" | "stale" | "expired"
  | "superseded" | "external-copy-recorded" | "external-open"
  | "partially-filled" | "filled" | "cancel-requested" | "canceled"
  | "reconciliation-required" | "reconciled";

type OrderPlanRisk =
  | "quote-delayed" | "quote-stale" | "quote-unavailable"
  | "capability-unverified" | "capability-unsupported" | "tax-incomplete"
  | "quantity-reserved" | "external-order-open" | "partial-fill"
  | "non-fill" | "price-gap" | "trigger-basis-broker-defined";
```

`reviewDeadline` expires Yacht Club's recommendation and evidence snapshot. It
does not submit, cancel, or alter an external order. `brokerExpiry` is present
only when a verified profile and an imported/copied external instruction supply
one. A GTC instruction may have a broker-defined maximum life; it is never
treated as an indefinitely active order. FINRA explains that firms set their own
limits and that partial fills can occur for many time-in-force choices.
[FINRA's time-parameter guidance](https://www.finra.org/investors/insights/time-parameters-qualifiers-stock-orders)
is explanatory context, not a capability profile.

## Evidence and quantity gates

A plan may be saved as `draft` with incomplete evidence. It cannot enter
`ready-for-review` unless the following are true:

- all selected lot, account, tax-scenario, goal, and broker-profile references
  are household-scoped and revisioned;
- `availableQuantity = heldQuantity - activeReservations - importedOpenSellQuantity`
  is non-negative and covers the requested exact quantity after the profile's
  quantity increment rules;
- a fresh quote has `observedAt <= asOf`, `receivedAt <= asOf`, age no greater
  than the declared policy, and `delayed === false`;
- required price fields, tick size, order type, time-in-force, session,
  fractional support, and lot-selection support are verified for the selected
  broker scope; and
- its review deadline has not passed.

Delayed, stale, missing, future-observed, or future-received quotes can support
a labelled comparison only. They force `stale` or remain `draft`; they cannot
produce a broker-ready external worksheet. A plan also becomes `stale` when
selected holdings, active reservations, imported open orders, capability
revision, tax scenario, goal, or market evidence changes.

An `OrderQuantityReservation` is a separately auditable, expiring advisory lock
against a selected lot quantity. It prevents competing Yacht Club plans from
claiming the same available quantity. It is created when review starts, expires
with the plan unless renewed by a revision, and releases only after a terminal
imported order event or explicit plan expiry/supersession. An imported broker
open sell order contributes to `externallyOpenQuantity` even if it has no Yacht
Club plan reference. Linked profit-taking and protective orders reserve the
maximum executable overlap only when a verified profile documents supported OCO
or bracket semantics; otherwise overlapping quantities are rejected.

## External lifecycle and reconciliation

`external-copy-recorded` means a human copied a worksheet outside the app; it
does not establish that a broker accepted an order. `external-open` requires a
read-only imported broker order with broker order ID, account/instrument,
submitted time, requested quantity, remaining quantity, status, and capability
profile revision. No manual status toggle can create this state.

Each fill is immutable and carries broker execution ID, order ID, execution time,
quantity, price, fees, currency, selected-lot allocation when supplied, source
provenance, and import receipt. Multiple fills produce `partially-filled` until
the imported remaining quantity reaches zero. An imported cancellation or
rejection records its broker reason and releases only the remaining reservation;
previous fills remain reconciled facts. A terminal broker order with incomplete
or conflicting fill/lot evidence moves to `reconciliation-required`, not
`reconciled`.

Reconciliation compares requested, reserved, open, filled, canceled, and
remaining quantities using exact arithmetic; then compares selected lot
disposals, fees, and proceeds with imported records. It never mutates the
advisory plan to make the numbers fit. Corrections append new imported facts and
an explicit reconciliation decision. This is necessary because a limit order can
remain unfilled, while a stop order's trigger price is not a guaranteed execution
price. The SEC's current [stop/stop-limit/trailing-stop bulletin](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-15)
also notes that trigger standards and availability vary by brokerage firm.

## First implementation acceptance

The first slice is advisory and contains no provider credential, broker API
client, or order mutation. It is accepted only when it can:

1. persist a typed draft with immutable lot, quote, tax, goal, capability, and
   calculation provenance;
2. reject cross-household records, negative/over-reserved quantities, stale or
   delayed evidence for review-ready status, unsupported capability fields, and
   duplicate active reservations;
3. distinguish review expiration from an imported broker expiry;
4. import synthetic open-order, partial-fill, cancellation, and correction facts
   idempotently, while preserving every prior fact and requiring reconciliation
   for inconsistencies; and
5. show the worksheet, data as-of time, unknowns, order non-guarantees, and
   external-execution boundary in accessible desktop and tablet states.

Actual broker-specific worksheets wait for a reviewed `BrokerCapabilityProfile`
and read-only import/reconciliation evidence. Order placement remains out of
scope.
