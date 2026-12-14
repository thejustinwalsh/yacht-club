export const MARKET_SYMBOL = "BTC-USD" as const;
const GEMINI_SOURCE = "Gemini" as const;
const COINBASE_SOURCE = "Coinbase Exchange" as const;
const DEFAULT_BASE_URL = "https://api.gemini.com";
const DEFAULT_TTL_MS = 55_000;
const DEFAULT_CANDLE_TTL_MS = 300_000;
const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_CANDLES = 300;
const MAX_RESPONSE_BYTES = 1_048_576;
const DECIMAL = /^(?:0|[1-9]\d{0,19})(?:\.\d{1,18})?$/;
function positiveDecimal(value: string, label: string): string {
  if (!DECIMAL.test(value) || /^0(?:\.0+)?$/.test(value))
    throw new MarketDataError(`Gemini returned invalid ${label}.`);
  return value;
}
function decimalParts(value: string): [bigint, number] {
  const [whole, fraction = ""] = value.split(".");
  return [BigInt(whole + fraction), fraction.length];
}
function compareDecimal(a: string, b: string): number {
  const [ai, ad] = decimalParts(a);
  const [bi, bd] = decimalParts(b);
  const scale = Math.max(ad, bd);
  const x = ai * 10n ** BigInt(scale - ad);
  const y = bi * 10n ** BigInt(scale - bd);
  return x < y ? -1 : x > y ? 1 : 0;
}

export type MarketGranularity = 300;
export type MarketDataFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type MarketCandle = Readonly<{
  time: number;
  low: string;
  high: string;
  open: string;
  close: string;
  volume: string;
}>;

export type MarketDataSnapshot = Readonly<{
  symbol: typeof MARKET_SYMBOL;
  source: typeof GEMINI_SOURCE | typeof COINBASE_SOURCE;
  receivedAt: string;
  quote: Readonly<{ price: string; observedAt: string }>;
  candles: readonly MarketCandle[];
  intervalSeconds: 300;
}>;

export type MarketDataOptions = Readonly<{
  baseUrl?: string;
  fetchImpl?: MarketDataFetch;
  now?: () => Date;
  ttlMs?: number;
  candleTtlMs?: number;
  timeoutMs?: number;
}>;

export class MarketDataError extends Error {
  override name = "MarketDataError";
  readonly cause?: unknown;
  constructor(message = "Market data unavailable.", cause?: unknown) {
    super(message);
    this.cause = cause;
  }
}

function decimal(value: unknown, label: string): string {
  const lexical = typeof value === "string" ? value : "";
  if (!DECIMAL.test(lexical)) {
    throw new MarketDataError(`Gemini returned invalid ${label}.`);
  }
  return lexical;
}

function isoTimestamp(value: unknown, label: string): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new MarketDataError(`Gemini returned invalid ${label}.`);
  }
  return new Date(value).toISOString();
}

function symbol(value: string): typeof MARKET_SYMBOL {
  if (value !== MARKET_SYMBOL)
    throw new MarketDataError("Only BTC-USD market data is supported.");
  return MARKET_SYMBOL;
}

function granularity(value: number): MarketGranularity {
  if (value !== 300)
    throw new MarketDataError("Only five-minute Gemini candles are supported.");
  return 300;
}

function candle(value: unknown): MarketCandle {
  const timestamp = Array.isArray(value)
    ? typeof value[0] === "string"
      ? Number(value[0])
      : value[0]
    : undefined;
  if (
    !Array.isArray(value) ||
    value.length < 6 ||
    typeof timestamp !== "number" ||
    !Number.isSafeInteger(timestamp) ||
    timestamp < 0
  ) {
    throw new MarketDataError("Gemini returned an invalid candle.");
  }
  return Object.freeze({
    time: Math.floor(timestamp / 1000),
    open: decimal(value[1], "candle open"),
    high: decimal(value[2], "candle high"),
    low: decimal(value[3], "candle low"),
    close: decimal(value[4], "candle close"),
    volume: decimal(value[5], "candle volume"),
  });
}

function validateCandle(item: MarketCandle): MarketCandle {
  positiveDecimal(item.open, "candle open");
  positiveDecimal(item.high, "candle high");
  positiveDecimal(item.low, "candle low");
  positiveDecimal(item.close, "candle close");
  if (
    compareDecimal(item.high, item.low) < 0 ||
    compareDecimal(item.open, item.low) < 0 ||
    compareDecimal(item.open, item.high) > 0 ||
    compareDecimal(item.close, item.low) < 0 ||
    compareDecimal(item.close, item.high) > 0
  )
    throw new MarketDataError("Gemini returned invalid OHLC data.");
  return item;
}

export class GeminiPublicMarketData {
  readonly #baseUrl: string;
  readonly #fetch: MarketDataFetch;
  readonly #now: () => Date;
  readonly #ttlMs: number;
  readonly #candleTtlMs: number;
  readonly #timeoutMs: number;
  readonly #cache = new Map<
    string,
    { expiresAt: number; value: MarketDataSnapshot }
  >();
  readonly #candleCache = new Map<
    string,
    { expiresAt: number; value: readonly MarketCandle[] }
  >();
  readonly #inflight = new Map<string, Promise<MarketDataSnapshot>>();
  #primaryCooldownUntil = 0;

  constructor(options: MarketDataOptions = {}) {
    this.#baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, "");
    this.#fetch = options.fetchImpl ?? fetch;
    this.#now = options.now ?? (() => new Date());
    this.#ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.#candleTtlMs = options.candleTtlMs ?? DEFAULT_CANDLE_TTL_MS;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    for (const duration of [this.#ttlMs, this.#candleTtlMs, this.#timeoutMs])
      if (!Number.isFinite(duration) || duration <= 0)
        throw new TypeError(
          "Market timeouts and cache durations must be positive.",
        );
  }

  getSnapshot(
    input: Readonly<{ symbol?: string; granularity?: number }> = {},
  ): Promise<MarketDataSnapshot> {
    let requestedSymbol: typeof MARKET_SYMBOL;
    let requestedGranularity: MarketGranularity;
    try {
      requestedSymbol = symbol(input.symbol ?? MARKET_SYMBOL);
      requestedGranularity = granularity(input.granularity ?? 300);
    } catch (error) {
      return Promise.reject(error);
    }
    const key = `${requestedSymbol}:${requestedGranularity}`;
    const now = this.#now().getTime();
    const cached = this.#cache.get(key);
    if (cached && cached.expiresAt > now) return Promise.resolve(cached.value);
    const pending = this.#inflight.get(key);
    if (pending) return pending;
    const request = (
      this.#now().getTime() < this.#primaryCooldownUntil
        ? this.#loadCoinbase(requestedSymbol, key)
        : this.#load(requestedSymbol, requestedGranularity, key)
    ).finally(() => this.#inflight.delete(key));
    this.#inflight.set(key, request);
    return request;
  }

  async #load(
    requestedSymbol: typeof MARKET_SYMBOL,
    requestedGranularity: MarketGranularity,
    key: string,
  ) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      const tradeUrl = `${this.#baseUrl}/v1/trades/btcusd?limit_trades=1`;
      const candlesUrl = `${this.#baseUrl}/v2/candles/BTCUSD/5m`;
      const candleCache = this.#candleCache.get(key);
      const now = this.#now().getTime();
      const candlesRequest =
        candleCache && candleCache.expiresAt > now
          ? Promise.resolve(candleCache.value)
          : this.#request(candlesUrl, controller.signal).then((raw) => {
              if (!Array.isArray(raw) || !raw.length)
                throw new MarketDataError(
                  "Gemini returned invalid candle data.",
                );
              const deduped = new Map<number, MarketCandle>();
              for (const item of raw) {
                const parsed = validateCandle(candle(item));
                deduped.set(parsed.time, parsed);
              }
              const normalized = Object.freeze(
                [...deduped.values()]
                  .sort((a, b) => a.time - b.time)
                  .slice(-MAX_CANDLES),
              );
              this.#candleCache.set(key, {
                expiresAt: this.#now().getTime() + this.#candleTtlMs,
                value: normalized,
              });
              return normalized;
            });
      const [tradeRaw, candles] = await Promise.all([
        this.#request(tradeUrl, controller.signal),
        candlesRequest,
      ]);
      if (!Array.isArray(tradeRaw) || !tradeRaw[0])
        throw new MarketDataError("Gemini returned invalid trade data.");
      const trade = tradeRaw[0] as Record<string, unknown>;
      const tradeTime =
        typeof trade.timestampms === "string"
          ? Number(trade.timestampms)
          : trade.timestampms;
      if (typeof tradeTime !== "number" || !Number.isSafeInteger(tradeTime))
        throw new MarketDataError("Gemini returned invalid trade time.");
      const receivedAt = this.#now().toISOString();
      const result = Object.freeze({
        symbol: requestedSymbol,
        quote: Object.freeze({
          price: positiveDecimal(decimal(trade.price, "price"), "price"),
          observedAt: new Date(tradeTime).toISOString(),
        }),
        candles: Object.freeze(candles),
        source: GEMINI_SOURCE,
        receivedAt,
        intervalSeconds: 300,
      });
      this.#cache.set(key, {
        expiresAt: this.#now().getTime() + this.#ttlMs,
        value: result,
      });
      return result;
    } catch (error) {
      controller.abort();
      this.#primaryCooldownUntil = this.#now().getTime() + 60_000;
      try {
        return await this.#loadCoinbase(requestedSymbol, key);
      } catch {
        if (error instanceof MarketDataError) throw error;
        throw new MarketDataError("Market data request failed.", error);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  async #loadCoinbase(
    requestedSymbol: typeof MARKET_SYMBOL,
    key: string,
  ): Promise<MarketDataSnapshot> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.#timeoutMs);
    try {
      const base = "https://api.exchange.coinbase.com";
      const candleKey = `coinbase:${key}`;
      const cachedCandles = this.#candleCache.get(candleKey);
      const [tickerRaw, candles] = await Promise.all([
        this.#request(`${base}/products/BTC-USD/ticker`, controller.signal),
        cachedCandles && cachedCandles.expiresAt > this.#now().getTime()
          ? Promise.resolve(cachedCandles.value)
          : this.#request(
              `${base}/products/BTC-USD/candles?granularity=300`,
              controller.signal,
            ).then((raw) => {
              if (!Array.isArray(raw) || !raw.length)
                throw new MarketDataError();
              const normalized = new Map<number, MarketCandle>();
              for (const item of raw) {
                if (!Array.isArray(item) || item.length !== 6)
                  throw new MarketDataError();
                const time = Number(item[0]);
                if (!Number.isSafeInteger(time) || time < 0)
                  throw new MarketDataError();
                normalized.set(
                  time,
                  validateCandle(
                    Object.freeze({
                      time,
                      low: decimal(item[1], "low"),
                      high: decimal(item[2], "high"),
                      open: decimal(item[3], "open"),
                      close: decimal(item[4], "close"),
                      volume: decimal(item[5], "volume"),
                    }),
                  ),
                );
              }
              const result = Object.freeze(
                [...normalized.values()]
                  .sort((a, b) => a.time - b.time)
                  .slice(-MAX_CANDLES),
              );
              this.#candleCache.set(candleKey, {
                expiresAt: this.#now().getTime() + this.#candleTtlMs,
                value: result,
              });
              return result;
            }),
      ]);
      if (
        !tickerRaw ||
        typeof tickerRaw !== "object" ||
        Array.isArray(tickerRaw)
      )
        throw new MarketDataError();
      const ticker = tickerRaw as Record<string, unknown>;
      const snapshot = Object.freeze({
        symbol: requestedSymbol,
        source: COINBASE_SOURCE,
        receivedAt: this.#now().toISOString(),
        quote: Object.freeze({
          price: positiveDecimal(decimal(ticker.price, "price"), "price"),
          observedAt: isoTimestamp(ticker.time, "trade time"),
        }),
        candles,
        intervalSeconds: 300,
      });
      this.#cache.set(key, {
        expiresAt: this.#now().getTime() + this.#ttlMs,
        value: snapshot,
      });
      return snapshot;
    } finally {
      clearTimeout(timeout);
      controller.abort();
    }
  }

  async #request(url: string, signal: AbortSignal) {
    try {
      const response = await this.#fetch(url, {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        signal,
      });
      if (!response.ok)
        throw new MarketDataError("Gemini market data request failed.");
      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES)
        throw new MarketDataError("Gemini market data response is too large.");
      const reader = response.body?.getReader();
      if (!reader)
        throw new MarketDataError("Gemini returned an empty response.");
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > MAX_RESPONSE_BYTES) {
            await reader.cancel();
            throw new MarketDataError(
              "Gemini market data response is too large.",
            );
          }
          chunks.push(part.value);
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
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      try {
        const reviver = ((
          _key: string,
          value: unknown,
          context?: { source?: string },
        ) =>
          typeof value === "number"
            ? (context?.source ??
              (() => {
                throw new MarketDataError(
                  "Exact numeric JSON parsing requires a supported Node runtime.",
                );
              })())
            : value) as never;
        return JSON.parse(text, reviver);
      } catch (error) {
        throw new MarketDataError(
          "Gemini returned invalid market data.",
          error,
        );
      }
    } catch (error) {
      if (error instanceof MarketDataError) throw error;
      throw new MarketDataError("Gemini market data request failed.", error);
    }
  }
}
