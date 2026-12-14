import type { UnitPriceDto } from "../domain/src/investment-rules.ts";
import { GeminiPublicMarketData, type MarketDataSnapshot } from "./market-data.ts";
import { loadAlpacaCredentials, type AlpacaCredentials } from "./alpaca-credentials.ts";

export const supportedInvestmentMarketSources = Object.freeze([
  Object.freeze({
    id: "btc-usd-public-v1",
    label: "Bitcoin · USD",
    currency: "USD",
    maxAgeSeconds: 900,
    intervalSeconds: 300,
  }),
  Object.freeze({
    id: "alpaca-iex-v1",
    label: "US stock or ETF · Alpaca IEX",
    currency: "USD",
    maxAgeSeconds: 3600,
    intervalSeconds: 300,
  }),
] as const);

export class InvestmentMarketSourceError extends Error {
  override name = "InvestmentMarketSourceError";
}

type MarketReader = Pick<GeminiPublicMarketData, "getSnapshot">;

type AlpacaTradeReader = Readonly<{
  latestTrade(input: { symbol: string; credentials: AlpacaCredentials }): Promise<unknown>;
}>;

const STOCK_SYMBOL = /^[A-Z][A-Z0-9.-]{0,14}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const alpacaRestReader: AlpacaTradeReader = Object.freeze({
  async latestTrade({ symbol, credentials }) {
    const endpoint = new URL("https://data.alpaca.markets/v2/stocks/trades/latest");
    endpoint.searchParams.set("symbols", symbol);
    endpoint.searchParams.set("feed", "iex");
    const response = await fetch(endpoint, {
      headers: {
        "APCA-API-KEY-ID": credentials.keyId,
        "APCA-API-SECRET-KEY": credentials.secretKey,
        Accept: "application/json",
      },
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new Error();
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 16_384) {
          await reader.cancel();
          throw new Error();
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  },
});

export function createInvestmentMarketSourceReader(
  options: {
    marketData?: MarketReader;
    alpaca?: AlpacaTradeReader;
    alpacaCredentials?: () => AlpacaCredentials;
    now?: () => number;
  } = {},
) {
  const marketData = options.marketData ?? new GeminiPublicMarketData();
  const alpaca = options.alpaca ?? alpacaRestReader;
  const now = options.now ?? Date.now;

  return Object.freeze({
    async read(
      sourceId: string,
      symbol?: string,
    ): Promise<{
      sourceId: string;
      currency: "USD";
      quote: {
        unitPrice: UnitPriceDto;
        observedAt: string;
        source: string;
        delayed: true;
      };
      receivedAt: string;
    }> {
      const source = supportedInvestmentMarketSources.find((item) => item.id === sourceId);
      if (!source) throw new InvestmentMarketSourceError("Unsupported investment market source.");

      if (sourceId === "alpaca-iex-v1") {
        if (typeof symbol !== "string" || !STOCK_SYMBOL.test(symbol))
          throw new InvestmentMarketSourceError("Investment market observation is invalid.");
        let trade: unknown;
        try {
          const credentials = options.alpacaCredentials?.();
          if (!credentials) throw new Error();
          trade = await alpaca.latestTrade({ symbol, credentials });
        } catch {
          throw new InvestmentMarketSourceError("Investment market observation unavailable.");
        }
        try {
          const currentTime = now();
          if (!Number.isSafeInteger(currentTime)) throw new Error();
          if (!isRecord(trade) || !isRecord(trade.trades) || !(symbol in trade.trades))
            throw new Error();
          const observation = trade.trades[symbol];
          if (!isRecord(observation) || !("p" in observation) || !("t" in observation))
            throw new Error();
          const price =
            typeof observation.p === "number" && Number.isFinite(observation.p)
              ? decimalFromNumber(observation.p)
              : observation.p;
          const receivedAt = new Date(currentTime).toISOString();
          const observedAt = validInstant(observation.t);
          if (instantNanoseconds(observedAt) > BigInt(currentTime) * 1_000_000n) throw new Error();
          return Object.freeze({
            sourceId,
            currency: "USD" as const,
            quote: Object.freeze({
              unitPrice: toUnitPrice(price),
              observedAt,
              source: "Alpaca IEX",
              delayed: true as const,
            }),
            receivedAt,
          });
        } catch {
          throw new InvestmentMarketSourceError("Investment market observation is invalid.");
        }
      }

      let snapshot: MarketDataSnapshot;
      try {
        snapshot = await marketData.getSnapshot({ symbol: "BTC-USD", granularity: 300 });
      } catch {
        throw new InvestmentMarketSourceError("Investment market observation unavailable.");
      }

      try {
        const currentTime = now();
        if (!Number.isSafeInteger(currentTime)) throw new Error();
        if (snapshot.symbol !== "BTC-USD") throw new Error();
        if (snapshot.quote === null || typeof snapshot.quote !== "object") throw new Error();
        if (
          "currency" in snapshot &&
          snapshot.currency !== undefined &&
          snapshot.currency !== "USD"
        )
          throw new Error();
        if (
          "currency" in snapshot.quote &&
          snapshot.quote.currency !== undefined &&
          snapshot.quote.currency !== "USD"
        )
          throw new Error();
        if (snapshot.source !== "Gemini" && snapshot.source !== "Coinbase Exchange")
          throw new Error();

        const receivedAt = validInstant(snapshot.receivedAt);
        const observedAt = validInstant(snapshot.quote.observedAt);
        const receivedNanoseconds = instantNanoseconds(receivedAt);
        const observedNanoseconds = instantNanoseconds(observedAt);
        const currentNanoseconds = BigInt(currentTime) * 1_000_000n;
        if (receivedNanoseconds > currentNanoseconds || observedNanoseconds > currentNanoseconds)
          throw new Error();
        if (observedNanoseconds > receivedNanoseconds) throw new Error();

        return Object.freeze({
          sourceId: source.id,
          currency: source.currency,
          quote: Object.freeze({
            unitPrice: toUnitPrice(snapshot.quote.price),
            observedAt,
            source: snapshot.source,
            delayed: true as const,
          }),
          receivedAt,
        });
      } catch {
        throw new InvestmentMarketSourceError("Investment market observation is invalid.");
      }
    },
  });
}

function validInstant(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    throw new Error();
  }
  if (!Number.isSafeInteger(Date.parse(value))) throw new Error();
  const [date, clock] = value.split("T");
  const [year, month, day] = date!.split("-").map(Number);
  const calendar = new Date(0);
  calendar.setUTCFullYear(year!, month! - 1, day!);
  if (
    calendar.getUTCFullYear() !== year ||
    calendar.getUTCMonth() !== month! - 1 ||
    calendar.getUTCDate() !== day
  ) {
    throw new Error();
  }
  const time = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](\d{2}):(\d{2}))$/.exec(clock!);
  if (!time) throw new Error();
  if (
    Number(time[1]) > 23 ||
    Number(time[2]) > 59 ||
    Number(time[3]) > 59 ||
    (time[5] !== "Z" && (Number(time[6]) > 23 || Number(time[7]) > 59))
  ) {
    throw new Error();
  }
  return value;
}

function decimalFromNumber(value: number): string {
  const input = String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(input);
  if (!match) throw new Error();
  const sign = match[1] ?? "";
  const whole = match[2]!;
  const fraction = match[3] ?? "";
  const exponent = Number(match[4] ?? 0);
  const digits = whole + fraction;
  const decimalPosition = whole.length + exponent;
  if (decimalPosition <= 0) return `${sign}0.${"0".repeat(-decimalPosition)}${digits}`;
  if (decimalPosition >= digits.length)
    return `${sign}${digits}${"0".repeat(decimalPosition - digits.length)}`;
  return `${sign}${digits.slice(0, decimalPosition)}.${digits.slice(decimalPosition)}`;
}

function instantNanoseconds(value: string): bigint {
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(
    value,
  );
  if (!match) throw new Error();
  const wholeSecondMilliseconds = Date.parse(`${match[1]}${match[3]}`);
  if (!Number.isSafeInteger(wholeSecondMilliseconds)) throw new Error();
  const fractionalNanoseconds = BigInt((match[2] ?? "").padEnd(9, "0") || "0");
  return BigInt(wholeSecondMilliseconds) * 1_000_000n + fractionalNanoseconds;
}

function toUnitPrice(value: unknown): UnitPriceDto {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/.test(value))
    throw new Error();
  const [whole, fraction = ""] = value.split(".");
  let minorAtoms = BigInt(`${whole}${fraction}`) * 100n;
  let scale = fraction.length;
  if (minorAtoms <= 0n) throw new Error();
  while (scale > 0 && minorAtoms % 10n === 0n) {
    minorAtoms /= 10n;
    scale--;
  }
  return Object.freeze({ currency: "USD", minorAtoms: minorAtoms.toString(), scale });
}
