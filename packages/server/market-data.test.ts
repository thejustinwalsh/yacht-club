import assert from "node:assert/strict";
import test from "node:test";
import { GeminiPublicMarketData, MarketDataError } from "./market-data.ts";

const ticker = { close: "65000.12000000", bid: "64999.99", ask: "65000.13" };
const trades = [{ price: "65000.12000000", timestampms: 1727600400123 }];
const candles = [
  [1727600400000, "64500.00", "65000.20", "64000.10", "64999.90", "12.3400"],
  [1727596800000, 63500, 64000, 63000, 63900, 10],
];
const response = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });

test("normalizes ticker and candles while preserving exact decimal strings", async () => {
  const calls: string[] = [];
  const adapter = new GeminiPublicMarketData({
    fetchImpl: async (url) => {
      calls.push(String(url));
      const text = String(url);
      return response(
        text.includes("ticker")
          ? ticker
          : text.includes("trades")
            ? trades
            : candles,
      );
    },
    now: () => new Date("2026-09-29T12:00:01.000Z"),
  });
  const result = await adapter.getSnapshot({
    symbol: "BTC-USD",
    granularity: 300,
  });
  assert.equal(result.quote.price, "65000.12000000");
  assert.deepEqual(
    result.candles.map((item) => item.time),
    [1727596800, 1727600400],
  );
  assert.equal(result.source, "Gemini");
  assert.equal(result.intervalSeconds, 300);
  assert.equal(calls.length, 2);
});

test("coalesces concurrent requests and caches within the short TTL", async () => {
  let calls = 0;
  let resolve!: (value: Response) => void;
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  const adapter = new GeminiPublicMarketData({
    fetchImpl: async (url) => {
      calls++;
      const text = String(url);
      return text.includes("candles")
        ? pending
        : text.includes("trades")
          ? response(trades)
          : response(ticker);
    },
  });
  const first = adapter.getSnapshot();
  const second = adapter.getSnapshot();
  assert.equal(first, second);
  resolve(response(candles));
  await Promise.all([first, second]);
  await adapter.getSnapshot();
  assert.equal(calls, 2);
});

test("rejects unsupported symbols, malformed payloads, and provider failures", async () => {
  const adapter = new GeminiPublicMarketData({
    fetchImpl: async () => response(ticker),
  });
  await assert.rejects(
    () => adapter.getSnapshot({ symbol: "ETH-USD" }),
    MarketDataError,
  );
  const malformed = new GeminiPublicMarketData({
    fetchImpl: async (url) =>
      response(
        String(url).includes("ticker")
          ? ticker
          : String(url).includes("trades")
            ? [{ ...trades[0], price: "bad" }]
            : candles,
      ),
  });
  await assert.rejects(() => malformed.getSnapshot(), /invalid price/);
  const failed = new GeminiPublicMarketData({
    fetchImpl: async () => response({ message: "private detail" }, 500),
  });
  await assert.rejects(
    () => failed.getSnapshot(),
    (error: Error) => error.message === "Gemini market data request failed.",
  );
});

test("numeric candle lexemes retain precision and invalid OHLC fails closed", async () => {
  const raw =
    "[[1727600400000,65000.123456789012345678,65001,64000,65000.123456789012345678,0.123456789012345678]]";
  const make = (payload: string) =>
    new GeminiPublicMarketData({
      fetchImpl: async (url) => {
        if (String(url).includes("coinbase")) return response({}, 503);
        return String(url).includes("trades")
          ? response(trades)
          : new Response(payload);
      },
    });
  const snapshot = await make(raw).getSnapshot();
  assert.equal(snapshot.candles[0].close, "65000.123456789012345678");
  assert.equal(snapshot.candles[0].volume, "0.123456789012345678");
  await assert.rejects(
    make(raw.replace(",65001,", ",64001,")).getSnapshot(),
    /OHLC/,
  );
});

test("fallback is a coherent cached snapshot, primary recovers and candles stay provider-scoped", async () => {
  let time = Date.parse("2026-09-29T12:00:00Z");
  let geminiFails = true;
  const calls: string[] = [];
  const adapter = new GeminiPublicMarketData({
    now: () => new Date(time),
    fetchImpl: async (url) => {
      const u = String(url);
      calls.push(u);
      if (u.includes("gemini")) {
        if (geminiFails) return response({}, 503);
        return response(u.includes("trades") ? trades : candles);
      }
      return response(
        u.includes("ticker")
          ? { price: "120", time: "2026-09-29T11:59:59Z" }
          : [[1727600400, 100, 130, 110, 120, 12]],
      );
    },
  });
  const backup = await adapter.getSnapshot();
  assert.equal(backup.source, "Coinbase Exchange");
  assert.equal(backup.quote.price, "120");
  assert.equal(backup.candles[0].close, "120");
  const afterInitial = calls.length;
  assert.equal(await adapter.getSnapshot(), backup);
  assert.equal(calls.length, afterInitial);
  time += 56_000;
  await adapter.getSnapshot();
  assert.equal(
    calls.length,
    afterInitial + 1,
    "cooldown skips Gemini; cached Coinbase candles reused",
  );
  geminiFails = false;
  time += 60_000;
  const restored = await adapter.getSnapshot();
  assert.equal(restored.source, "Gemini");
  assert.equal(restored.quote.price, trades[0].price);
  assert.equal(restored.candles.at(-1)?.close, "64999.90");
});

test("oversized streamed bodies cancel before collecting the whole response", async () => {
  let cancelled = 0;
  const adapter = new GeminiPublicMarketData({
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(new Uint8Array(600_000));
          },
          cancel() {
            cancelled++;
          },
        }),
      ),
  });
  await assert.rejects(adapter.getSnapshot(), /too large/);
  assert.ok(cancelled >= 2);
});
