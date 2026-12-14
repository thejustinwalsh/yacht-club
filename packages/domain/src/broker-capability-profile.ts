import type { FixedQuantityDto, UnitPriceDto } from "./investment-rules.ts";

export type CapabilityState = "supported" | "unsupported" | "unknown";
export type AdvisoryOrderType = "market" | "limit" | "stop" | "stop-limit" | "trailing-stop";
export type AdvisoryTimeInForce = "day" | "gtc" | "ioc" | "fok" | "opg" | "cls";
export type AdvisorySession = "regular" | "extended" | "broker-defined";

export type BrokerCapabilityEvidence = Readonly<{
  field: string;
  sourceUrl: string;
  sourceTitle: string;
  sourceVersion: string | null;
  retrievedAt: string;
  section: string;
}>;

/** Reviewed, scope-limited facts about a broker workflow; not an execution adapter. */
export type BrokerCapabilityProfile = Readonly<{
  brokerId: string;
  revision: number;
  reviewedAt: string;
  /** A reviewed source scope is not a household account link until trusted mapping exists. */
  scopeState: CapabilityState;
  evidence: readonly BrokerCapabilityEvidence[];
  scope: Readonly<{
    accountType: string;
    assetClass: string;
    jurisdiction: string | null;
    instrumentVenue: string | null;
  }>;
  orderTypes: Readonly<Record<AdvisoryOrderType, CapabilityState>>;
  timeInForce: Readonly<Record<AdvisoryTimeInForce, CapabilityState>>;
  supportsFractionalSell: CapabilityState;
  quantityIncrement: Readonly<{ state: CapabilityState; increment: FixedQuantityDto | null }>;
  priceTick: Readonly<{ state: CapabilityState; increment: UnitPriceDto | null }>;
  regularSession: CapabilityState;
  extendedSession: CapabilityState;
  regularDayExpiry: Readonly<{
    state: CapabilityState;
    rule: "next-regular-session-close" | null;
  }>;
  taxLotSelection: CapabilityState;
  canSubmitOrders: CapabilityState;
}>;

const reviewedAt = "2026-10-05T21:24:09Z";
const orderTypesUrl = "https://robinhood.com/us/en/support/articles/360001213963/";
const limitUrl = "https://robinhood.com/us/en/support/articles/limit-order/";
const hoursDisclosureUrl =
  "https://cdn.robinhood.com/assets/robinhood/legal/ExtendedHoursTradingDisclosure.pdf";
const taxLotsUrl = "https://robinhood.com/us/en/support/articles/tax-lots/";

/**
 * Narrow evidence profile for a manually selected US taxable individual cash
 * account and US-listed equity. Price ticks and the account's current default
 * lot method remain unknown; no broker connection verifies the selected scope.
 */
export const robinhoodUsIndividualCashEquityProfile: BrokerCapabilityProfile = Object.freeze({
  brokerId: "robinhood-us",
  revision: 1,
  reviewedAt,
  scopeState: "unknown",
  evidence: Object.freeze([
    Object.freeze({
      field: "orderTypes.limit",
      sourceUrl: orderTypesUrl,
      sourceTitle: "Order types",
      sourceVersion: null,
      retrievedAt: reviewedAt,
      section: "Equities",
    }),
    Object.freeze({
      field: "timeInForce.day",
      sourceUrl: orderTypesUrl,
      sourceTitle: "Order types",
      sourceVersion: null,
      retrievedAt: reviewedAt,
      section: "Equities — GFD orders",
    }),
    Object.freeze({
      field: "regularSession",
      sourceUrl: limitUrl,
      sourceTitle: "Limit order",
      sourceVersion: null,
      retrievedAt: reviewedAt,
      section: "Default order schedule — Market hours",
    }),
    Object.freeze({
      field: "regularDayExpiry",
      sourceUrl: hoursDisclosureUrl,
      sourceTitle: "Extended Hours Trading Disclosure",
      sourceVersion: "20260904-5901327-188169283",
      retrievedAt: reviewedAt,
      section: "Page 2 — Limit Orders, lines 62–65",
    }),
    Object.freeze({
      field: "quantityIncrement",
      sourceUrl: "https://robinhood.com/us/en/support/articles/24hour-market/",
      sourceTitle: "Robinhood 24 Hour Market",
      sourceVersion: null,
      retrievedAt: reviewedAt,
      section: "Place an order — whole-share limit orders; supporting scope only",
    }),
    Object.freeze({
      field: "taxLotSelection",
      sourceUrl: taxLotsUrl,
      sourceTitle: "Tax lots",
      sourceVersion: null,
      retrievedAt: reviewedAt,
      section: "US taxable accounts — selecting lots; account default method",
    }),
  ]),
  scope: Object.freeze({
    accountType: "us-individual-taxable-cash",
    assetClass: "equity",
    jurisdiction: "US",
    instrumentVenue: "US-listed-equity",
  }),
  orderTypes: Object.freeze({
    market: "unknown",
    limit: "supported",
    stop: "unknown",
    "stop-limit": "unknown",
    "trailing-stop": "unknown",
  }),
  timeInForce: Object.freeze({
    day: "supported",
    gtc: "unknown",
    ioc: "unknown",
    fok: "unknown",
    opg: "unknown",
    cls: "unknown",
  }),
  supportsFractionalSell: "unknown",
  quantityIncrement: Object.freeze({
    state: "unknown",
    increment: null,
  }),
  priceTick: Object.freeze({ state: "unknown", increment: null }),
  regularSession: "supported",
  extendedSession: "unknown",
  regularDayExpiry: Object.freeze({ state: "supported", rule: "next-regular-session-close" }),
  taxLotSelection: "unknown",
  canSubmitOrders: "unsupported",
});
