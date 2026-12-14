import assert from "node:assert/strict";
import test from "node:test";
import {
  validateAdvisoryOrder,
  type BrokerCapabilityProfile,
} from "../src/advisory-order-validation.ts";
import { calculateOrderQuantityAvailability } from "../src/order-quantity-availability.ts";

const q = (atoms: string, scale = 0) => ({ atoms, scale });
const price = (minorAtoms: string, scale = 2) => ({ currency: "USD", minorAtoms, scale });
const profile: BrokerCapabilityProfile = {
  brokerId: "synthetic",
  revision: 1,
  reviewedAt: "2026-09-30T00:00:00Z",
  scopeState: "supported",
  evidence: [
    {
      field: "supportsFractionalSell",
      sourceUrl: "https://example.test/fractions",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Supported fractions",
    },
    {
      field: "orderTypes.limit",
      sourceUrl: "https://example.test/order",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Order types",
    },
    {
      field: "orderTypes.stop",
      sourceUrl: "https://example.test/order",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Order types",
    },
    {
      field: "timeInForce.day",
      sourceUrl: "https://example.test/tif",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Time in force",
    },
    {
      field: "regularSession",
      sourceUrl: "https://example.test/sessions",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Regular session",
    },
    {
      field: "regularDayExpiry",
      sourceUrl: "https://example.test/expiry",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Day expiry",
    },
    {
      field: "timeInForce.ioc",
      sourceUrl: "https://example.test/tif",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Time in force",
    },
    {
      field: "quantityIncrement",
      sourceUrl: "https://example.test/qty",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Quantity increment",
    },
    {
      field: "priceTick",
      sourceUrl: "https://example.test/tick",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Price tick",
    },
    {
      field: "taxLotSelection",
      sourceUrl: "https://example.test/lots",
      sourceTitle: "Synthetic",
      sourceVersion: null,
      retrievedAt: "2026-09-30T00:00:00Z",
      section: "Tax lots",
    },
  ],
  scope: {
    accountType: "taxable",
    assetClass: "equity",
    jurisdiction: "US",
    instrumentVenue: "NYSE",
  },
  orderTypes: {
    market: "supported",
    limit: "supported",
    stop: "unknown",
    "stop-limit": "unsupported",
    "trailing-stop": "unsupported",
  },
  timeInForce: {
    day: "supported",
    gtc: "supported",
    ioc: "unknown",
    fok: "unsupported",
    opg: "unsupported",
    cls: "unsupported",
  },
  supportsFractionalSell: "supported",
  quantityIncrement: { state: "supported", increment: q("1", 3) },
  priceTick: { state: "supported", increment: price("1") },
  extendedSession: "unknown",
  regularSession: "supported",
  regularDayExpiry: { state: "supported", rule: "next-regular-session-close" },
  taxLotSelection: "supported",
  canSubmitOrders: "unsupported",
};
const availability = calculateOrderQuantityAvailability({
  heldQuantity: q("10"),
  activeReservations: [],
  importedOpenSells: q("0"),
});
const base = {
  profile,
  accountType: "taxable",
  assetClass: "equity",
  jurisdiction: "US",
  instrumentVenue: "NYSE",
  orderType: "limit" as const,
  timeInForce: "day" as const,
  session: "regular" as const,
  quantity: q("2500", 3),
  limitPrice: price("10000"),
  stopPrice: null,
  lotInstruction: "specific-lots" as const,
  availability,
};

test("accepts exact supported quantity and price increments", () =>
  assert.deepEqual(validateAdvisoryOrder(base), {
    status: "capability-valid",
  }));
test("rejects unknown, unsupported, mismatched scope, and tick boundaries", () => {
  const result = validateAdvisoryOrder({
    ...base,
    accountType: "ira",
    orderType: "stop",
    timeInForce: "ioc",
    session: "extended",
    quantity: q("25005", 4),
    limitPrice: price("100001", 3),
  });
  assert.deepEqual(result, {
    status: "unavailable",
    reasons: [
      "scope-mismatch",
      "order-type-unknown",
      "time-in-force-unknown",
      "extended-session-unknown",
      "quantity-increment-invalid",
      "price-tick-invalid",
      "capability-unknown",
    ],
  });
});
test("keeps unknown availability unavailable and never infers capability", () => {
  const unknown = validateAdvisoryOrder({
    ...base,
    availability: calculateOrderQuantityAvailability({
      heldQuantity: q("10"),
      activeReservations: [],
      importedOpenSells: null,
    }),
  });
  assert.deepEqual(unknown, {
    status: "unavailable",
    reasons: ["external-open-orders-unknown", "quantity-unavailable"],
  });
});

test("fails closed for malformed exact values, missing prices and unmodeled trailing parameters", () => {
  for (const quantity of [q("-1"), q("0"), q("1", 1000000), q("1", -1)]) {
    assert.deepEqual(validateAdvisoryOrder({ ...base, quantity }), {
      status: "unavailable",
      reasons: ["invalid-parameters"],
    });
  }
  for (const change of [
    { limitPrice: null },
    { limitPrice: { ...price("10000"), currency: "EUR" } },
    { orderType: "trailing-stop" as const },
    {
      profile: {
        ...profile,
        evidence: profile.evidence.map((entry) => ({ ...entry, sourceUrl: "javascript:invalid" })),
      },
    },
  ])
    assert.equal(validateAdvisoryOrder({ ...base, ...change }).status, "unavailable");
});
