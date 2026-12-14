import assert from "node:assert/strict";
import test from "node:test";
import {
  createInvestmentMarketSourceReader,
  InvestmentMarketSourceError,
  supportedInvestmentMarketSources,
} from "./investment-market-source.ts";
import type { MarketDataSnapshot } from "./market-data.ts";

const receivedAt = "2026-09-30T12:00:00.000Z";
function snapshot(overrides: Record<string, unknown> = {}): MarketDataSnapshot {
  return {
    symbol: "BTC-USD",
    source: "Gemini",
    receivedAt,
    quote: { price: "123.456789", observedAt: "2026-09-30T11:59:59.000Z" },
    candles: [],
    intervalSeconds: 300,
    ...overrides,
  } as MarketDataSnapshot;
}

function reader(value: unknown, time = Date.parse(receivedAt)) {
  return createInvestmentMarketSourceReader({
    marketData: {
      getSnapshot: async () => value as never,
    },
    now: () => time,
  });
}

test("publishes the bounded BTC and IEX catalog without assigning household asset identifiers", () => {
  assert.deepEqual(supportedInvestmentMarketSources, [
    {
      id: "btc-usd-public-v1",
      label: "Bitcoin · USD",
      currency: "USD",
      maxAgeSeconds: 900,
      intervalSeconds: 300,
    },
    {
      id: "alpaca-iex-v1",
      label: "US stock or ETF · Alpaca IEX",
      currency: "USD",
      maxAgeSeconds: 3600,
      intervalSeconds: 300,
    },
  ]);
});

test("reads an explicit stock symbol from the mocked Alpaca IEX latest-trade feed", async () => {
  const calls: unknown[] = [];
  const reader = createInvestmentMarketSourceReader({
    now: () => Date.parse("2026-09-30T12:01:00Z"),
    alpacaCredentials: () => ({ keyId: "test-key", secretKey: "test-secret" }),
    alpaca: {
      async latestTrade(input) {
        calls.push(input);
        return { trades: { VTI: { p: 251.2345, t: "2026-09-30T12:00:57.123Z" } } };
      },
    },
  });
  const result = await reader.read("alpaca-iex-v1", "VTI");
  assert.deepEqual(calls, [
    { symbol: "VTI", credentials: { keyId: "test-key", secretKey: "test-secret" } },
  ]);
  assert.deepEqual(result, {
    sourceId: "alpaca-iex-v1",
    currency: "USD",
    quote: {
      unitPrice: { currency: "USD", minorAtoms: "2512345", scale: 2 },
      observedAt: "2026-09-30T12:00:57.123Z",
      source: "Alpaca IEX",
      delayed: true,
    },
    receivedAt: "2026-09-30T12:01:00.000Z",
  });
});

test("rejects missing symbols and provider responses without a matching trade", async () => {
  let calls = 0;
  const reader = createInvestmentMarketSourceReader({
    alpacaCredentials: () => ({ keyId: "key", secretKey: "secret" }),
    alpaca: {
      async latestTrade() {
        calls++;
        return { trades: {} };
      },
    },
  });
  await assert.rejects(reader.read("alpaca-iex-v1"), InvestmentMarketSourceError);
  await assert.rejects(reader.read("alpaca-iex-v1", "VTI"), InvestmentMarketSourceError);
  assert.equal(calls, 1);
});

test("reads the exact BTC-USD observation and retains provider provenance", async () => {
  const calls: unknown[] = [];
  const sourceReader = createInvestmentMarketSourceReader({
    marketData: {
      getSnapshot: async (input) => {
        calls.push(input);
        return snapshot({ source: "Coinbase Exchange" });
      },
    },
    now: () => Date.parse(receivedAt),
  });
  const result = await sourceReader.read("btc-usd-public-v1");
  assert.deepEqual(calls, [{ symbol: "BTC-USD", granularity: 300 }]);
  assert.deepEqual(result, {
    sourceId: "btc-usd-public-v1",
    currency: "USD",
    quote: {
      unitPrice: { currency: "USD", minorAtoms: "123456789", scale: 4 },
      observedAt: "2026-09-30T11:59:59.000Z",
      source: "Coinbase Exchange",
      delayed: true,
    },
    receivedAt,
  });
  assert.equal("assetId" in result.quote, false);
});

test("converts tiny decimal prices exactly and removes insignificant trailing zeros", async () => {
  const tiny = await reader(
    snapshot({ quote: { price: "0.000000000000000001", observedAt: "2026-09-30T11:59:59Z" } }),
  ).read("btc-usd-public-v1");
  assert.deepEqual(tiny.quote.unitPrice, { currency: "USD", minorAtoms: "1", scale: 16 });

  const normalized = await reader(
    snapshot({ quote: { price: "10.2300", observedAt: "2026-09-30T11:59:59Z" } }),
  ).read("btc-usd-public-v1");
  assert.deepEqual(normalized.quote.unitPrice, { currency: "USD", minorAtoms: "1023", scale: 0 });
});

test("rejects unsupported source IDs without calling the market provider", async () => {
  let called = false;
  const sourceReader = createInvestmentMarketSourceReader({
    marketData: { getSnapshot: async () => ((called = true), snapshot()) },
    now: () => Date.parse(receivedAt),
  });
  await assert.rejects(
    sourceReader.read("ETH-USD"),
    (error: Error) =>
      error instanceof InvestmentMarketSourceError && /Unsupported/.test(error.message),
  );
  assert.equal(called, false);
});

test("rejects zero, malformed, oversized, and over-precision prices", async () => {
  for (const price of ["0", "0.000", "-1", "1e3", "01.2", "1." + "1".repeat(19), "1".repeat(21)]) {
    await assert.rejects(
      reader(snapshot({ quote: { price, observedAt: "2026-09-30T11:59:59Z" } })).read(
        "btc-usd-public-v1",
      ),
      InvestmentMarketSourceError,
      price,
    );
  }
});

test("rejects invalid provenance, symbol, currency, and timestamps", async () => {
  const badSnapshots = [
    snapshot({ symbol: "ETH-USD" }),
    snapshot({ source: "Unknown Exchange" }),
    snapshot({ currency: "EUR" }),
    snapshot({ quote: { price: "1", observedAt: "2026-02-30T11:59:59Z" } }),
    snapshot({ quote: { price: "1", observedAt: "2026-09-30T11:59:59" } }),
    snapshot({ quote: { price: "1", observedAt: "2026-09-30T11:59:59Z", currency: "EUR" } }),
  ];
  for (const item of badSnapshots) {
    await assert.rejects(reader(item).read("btc-usd-public-v1"), InvestmentMarketSourceError);
  }
});

test("rejects future, invalid, and inverted received/observed instants", async () => {
  const cases = [
    snapshot({ receivedAt: "2026-09-30T12:00:01Z" }),
    snapshot({ receivedAt: "2026-09-30T12:00:00.000000001Z" }),
    snapshot({ receivedAt: "invalid" }),
    snapshot({ quote: { price: "1", observedAt: "2026-09-30T12:00:01Z" } }),
    snapshot({ quote: { price: "1", observedAt: "invalid" } }),
    snapshot({
      receivedAt: "2026-09-30T11:59:58Z",
      quote: { price: "1", observedAt: "2026-09-30T11:59:59Z" },
    }),
    snapshot({ quote: { price: "1", observedAt: "2026-09-30T12:00:00.000000001Z" } }),
  ];
  for (const item of cases) {
    await assert.rejects(reader(item).read("btc-usd-public-v1"), InvestmentMarketSourceError);
  }
});

test("sanitizes provider exceptions instead of exposing transport details", async () => {
  const sourceReader = createInvestmentMarketSourceReader({
    marketData: {
      getSnapshot: async () => {
        throw new Error("private endpoint details");
      },
    },
  });
  await assert.rejects(
    sourceReader.read("btc-usd-public-v1"),
    (error: Error) =>
      error instanceof InvestmentMarketSourceError &&
      error.message === "Investment market observation unavailable." &&
      !error.message.includes("private endpoint details"),
  );
});
