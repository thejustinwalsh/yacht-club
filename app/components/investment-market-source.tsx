"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import * as stylex from "@stylexjs/stylex";
import { Button, Surface } from "../../packages/ui";
import { Field } from "../../packages/ui/field";
import { SelectField } from "../../packages/ui/select";
import { tokens } from "../../packages/ui/tokens.stylex";
import type {
  InvestmentMarketHistory,
  InvestmentMarketCollectionStatus,
} from "../../packages/storage/investment-market-mappings";
import { ObservedPriceSeries } from "../../packages/charts/observed-price-series";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";

type MarketSource = Readonly<{
  id: string;
  label: string;
  currency: string;
  maxAgeSeconds: number;
  intervalSeconds: number;
}>;
type MarketMapping = Readonly<{
  householdId: string;
  assetId: string;
  sourceId: string;
  currency: string;
  enabled: boolean;
  revision: number;
  createdAt: string;
  createdBy: Readonly<{ issuer: string; subject: string }>;
  symbol: string;
}>;
type MarketSourceState = Readonly<{
  role: "owner" | "editor" | "read-only";
  sources: readonly MarketSource[];
  mappings: readonly MarketMapping[];
  history: (InvestmentMarketHistory & Readonly<{ maxAgeSeconds: number }>) | null;
  collectionStatus: InvestmentMarketCollectionStatus | null;
}>;
type PendingRequest = Readonly<{ signature: string; requestId: string }>;

class MarketSourceResponseError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const styles = stylex.create({
  root: { marginTop: tokens.space3 },
  disclosure: {
    borderTop: `1px solid ${tokens.colorBorder}`,
    paddingTop: tokens.space2,
  },
  summary: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: tokens.space3,
    minHeight: 44,
    cursor: "pointer",
    color: tokens.colorTextMuted,
    fontFamily: tokens.fontHeading,
    fontWeight: 600,
    fontSize: ".875rem",
    "::marker": { color: tokens.colorAccent },
    ":focus-visible": {
      outlineColor: tokens.colorFocus,
      outlineOffset: 3,
      outlineStyle: "solid",
      outlineWidth: 2,
    },
  },
  summaryMeta: {
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: ".6875rem",
    fontWeight: 400,
  },
  body: { display: "grid", gap: tokens.space3, paddingBlock: tokens.space3 },
  status: {
    margin: 0,
    color: tokens.colorTextMuted,
    fontSize: ".8125rem",
    lineHeight: 1.45,
  },
  provenance: {
    display: "flex",
    flexWrap: "wrap",
    gap: `${tokens.space1} ${tokens.space3}`,
    color: tokens.colorTextFaint,
    fontFamily: tokens.fontMono,
    fontSize: ".6875rem",
    lineHeight: 1.5,
  },
  controls: { display: "grid", gap: tokens.space3 },
  credentialForm: {
    display: "grid",
    gap: tokens.space3,
    borderTop: `1px solid ${tokens.colorBorder}`,
    paddingBlockStart: tokens.space3,
  },
  actions: { display: "flex", flexWrap: "wrap", gap: tokens.space2 },
  error: {
    margin: 0,
    color: tokens.colorDanger,
    fontSize: ".8125rem",
    lineHeight: 1.45,
  },
  marketPanel: { maxWidth: "62rem", marginTop: tokens.space4 },
  history: {
    display: "grid",
    gap: tokens.space2,
    marginTop: tokens.space3,
    minWidth: 0,
  },
  historyHeading: {
    margin: 0,
    fontFamily: tokens.fontHeading,
    fontSize: "1rem",
    fontWeight: 600,
  },
});

async function responseBody(response: Response, writing = false) {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("Market source settings could not be read.");
  }
  if (!response.ok) {
    const status = response.status;
    throw new MarketSourceResponseError(
      status === 409
        ? "This holding’s market source changed. Reload before saving."
        : status === 401
          ? "Sign in to view market sources."
          : status === 403
            ? writing
              ? "Only the household owner can change market sources."
              : "Household access is required to view market sources."
            : "Market source settings are temporarily unavailable.",
      status,
    );
  }
  return body;
}

function isMarketSourceState(value: unknown): value is MarketSourceState {
  if (typeof value !== "object" || value === null) return false;
  return (
    "role" in value &&
    (value.role === "owner" || value.role === "editor" || value.role === "read-only") &&
    "sources" in value &&
    Array.isArray(value.sources) &&
    "mappings" in value &&
    Array.isArray(value.mappings) &&
    "history" in value &&
    (value.history === null || isMarketHistory(value.history)) &&
    "collectionStatus" in value &&
    (value.collectionStatus === null || isCollectionStatus(value.collectionStatus))
  );
}

function isCollectionStatus(value: unknown): value is InvestmentMarketCollectionStatus {
  if (typeof value !== "object" || value === null) return false;
  if (
    !("assetId" in value) ||
    typeof value.assetId !== "string" ||
    !("mappingRevision" in value) ||
    typeof value.mappingRevision !== "number" ||
    !Number.isSafeInteger(value.mappingRevision) ||
    value.mappingRevision < 1 ||
    !("outcome" in value) ||
    (value.outcome !== "succeeded" && value.outcome !== "failed") ||
    !("attemptedAt" in value) ||
    typeof value.attemptedAt !== "string" ||
    !Number.isFinite(Date.parse(value.attemptedAt)) ||
    !("lastSucceededAt" in value) ||
    (value.lastSucceededAt !== null &&
      (typeof value.lastSucceededAt !== "string" ||
        !Number.isFinite(Date.parse(value.lastSucceededAt)) ||
        Date.parse(value.lastSucceededAt) > Date.parse(value.attemptedAt)))
  )
    return false;
  return true;
}

function isMarketHistory(value: unknown): value is MarketSourceState["history"] {
  if (typeof value !== "object" || value === null) return false;
  if (
    !("assetId" in value) ||
    typeof value.assetId !== "string" ||
    !("sourceId" in value) ||
    (value.sourceId !== "alpaca-iex-v1" && value.sourceId !== "btc-usd-public-v1") ||
    !("symbol" in value) ||
    typeof value.symbol !== "string" ||
    !("currency" in value) ||
    value.currency !== "USD" ||
    !("enabled" in value) ||
    typeof value.enabled !== "boolean" ||
    !("mappingRevision" in value) ||
    typeof value.mappingRevision !== "number" ||
    !Number.isSafeInteger(value.mappingRevision) ||
    value.mappingRevision < 1 ||
    !("asOf" in value) ||
    typeof value.asOf !== "string" ||
    !Number.isFinite(Date.parse(value.asOf)) ||
    !("maxAgeSeconds" in value) ||
    typeof value.maxAgeSeconds !== "number" ||
    !Number.isSafeInteger(value.maxAgeSeconds) ||
    value.maxAgeSeconds < 1 ||
    !("observations" in value) ||
    !Array.isArray(value.observations) ||
    value.observations.length > 300
  )
    return false;
  return value.observations.every((entry: unknown) => {
    if (
      typeof entry !== "object" ||
      entry === null ||
      !("id" in entry) ||
      typeof entry.id !== "string" ||
      !("receivedAt" in entry) ||
      typeof entry.receivedAt !== "string" ||
      !Number.isFinite(Date.parse(entry.receivedAt)) ||
      !("quote" in entry) ||
      typeof entry.quote !== "object" ||
      entry.quote === null
    )
      return false;
    const quote = entry.quote;
    if (
      !("assetId" in quote) ||
      quote.assetId !== value.assetId ||
      !("source" in quote) ||
      typeof quote.source !== "string" ||
      !("delayed" in quote) ||
      typeof quote.delayed !== "boolean" ||
      !("observedAt" in quote) ||
      typeof quote.observedAt !== "string" ||
      !Number.isFinite(Date.parse(quote.observedAt)) ||
      !("unitPrice" in quote) ||
      typeof quote.unitPrice !== "object" ||
      quote.unitPrice === null
    )
      return false;
    const price = quote.unitPrice;
    return (
      "currency" in price &&
      price.currency === value.currency &&
      "minorAtoms" in price &&
      typeof price.minorAtoms === "string" &&
      /^(0|[1-9]\d*)$/.test(price.minorAtoms) &&
      "scale" in price &&
      typeof price.scale === "number" &&
      Number.isSafeInteger(price.scale) &&
      price.scale >= 0 &&
      price.scale <= 18
    );
  });
}

async function readMarketSource(assetId: string, signal: AbortSignal) {
  const body: unknown = await fetch(
    `/api/investments/market-sources?assetId=${encodeURIComponent(assetId)}`,
    {
      cache: "no-store",
      signal,
    },
  ).then(responseBody);
  if (!isMarketSourceState(body)) throw new Error("Market source settings are invalid.");
  if (body.history && body.history.assetId !== assetId)
    throw new Error("Market history does not match this holding.");
  return body;
}

export function InvestmentMarketSource({
  assetId,
  currency,
  id,
  open,
  onOpenChange,
}: {
  assetId: string;
  currency: string;
  id?: string;
  open?: boolean;
  onOpenChange?(open: boolean): void;
}) {
  const [loadVersion, setLoadVersion] = useState(0);
  const [loaded, setLoaded] = useState<Readonly<{
    key: string;
    state: MarketSourceState;
  }> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selection, setSelection] = useState("");
  const [symbol, setSymbol] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [historyNow, setHistoryNow] = useState(Date.now);
  const root = useRef<HTMLDivElement>(null);
  const scheduler = useRenderCoordinator();
  const { theme } = useAppTheme();
  const request = useRef<PendingRequest | null>(null);
  const key = `${assetId}\u0000${currency}`;
  const state = loaded?.key === key ? loaded.state : null;
  const assetMapping = state?.mappings.find((item) => item.assetId === assetId);
  const mapping = assetMapping?.currency === currency ? assetMapping : undefined;
  const supportedMapping =
    currency === "USD" &&
    mapping?.currency === "USD" &&
    mapping.assetId === assetId &&
    (mapping.sourceId === "btc-usd-public-v1" || mapping.sourceId === "alpaca-iex-v1")
      ? mapping
      : undefined;
  const suggestedSymbol = !assetMapping && currency === "USD" ? assetId.trim().toUpperCase() : "";
  const validSuggestedSymbol = STOCK_SYMBOL.test(suggestedSymbol) ? suggestedSymbol : "";
  const alpacaSymbol =
    symbol ?? (mapping?.sourceId === "alpaca-iex-v1" ? mapping.symbol : validSuggestedSymbol);
  const choices = useMemo(
    () => state?.sources.filter((item) => item.currency === currency) ?? [],
    [state, currency],
  );
  const selectedSourceId = selection || mapping?.sourceId || "";
  const source = state?.sources.find((item) => item.id === assetMapping?.sourceId);
  const selectedSource = state?.sources.find((item) => item.id === selectedSourceId);
  const canEdit = state?.role === "owner";

  useEffect(() => {
    const controller = new AbortController();
    const requestKey = `${assetId}\u0000${currency}`;
    void readMarketSource(assetId, controller.signal)
      .then((body) => {
        if (!controller.signal.aborted) {
          setLoaded({ key: requestKey, state: body });
          setLoadError(null);
          setSaveError(null);
          setConflict(false);
          setHistoryNow(Date.now());
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(
            error instanceof Error
              ? error.message
              : "Market source settings are temporarily unavailable.",
          );
        }
      });
    return () => controller.abort();
  }, [assetId, currency, loadVersion]);

  useEffect(() => {
    if (!supportedMapping?.enabled || supportedMapping.sourceId !== "alpaca-iex-v1") return;
    const controller = new AbortController();
    let visible = false;
    let busy = false;
    const refresh = async () => {
      if (!visible || document.hidden || busy || controller.signal.aborted) return;
      busy = true;
      try {
        const next = await readMarketSource(assetId, controller.signal);
        if (controller.signal.aborted) return;
        const nextMapping = next.mappings.find((item) => item.assetId === assetId);
        if (nextMapping?.revision !== supportedMapping.revision) {
          request.current = null;
          setConflict(true);
          setSaveError("This holding’s market source changed. Reload before saving.");
        }
        setLoaded({ key: `${assetId}\u0000${currency}`, state: next });
        setHistoryNow(Date.now());
        setLoadError(null);
      } catch (reason) {
        if (!controller.signal.aborted)
          setLoadError(
            reason instanceof Error ? reason.message : "Market history could not be refreshed.",
          );
      } finally {
        busy = false;
      }
    };
    const observer = new IntersectionObserver(([entry]) => {
      const wasVisible = visible;
      visible = entry?.isIntersecting ?? false;
      if (visible && !wasVisible) void refresh();
    });
    if (root.current) observer.observe(root.current);
    const timer = window.setInterval(() => void refresh(), 60_000);
    const onVisibility = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      controller.abort();
      observer.disconnect();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [
    assetId,
    currency,
    supportedMapping?.sourceId,
    supportedMapping?.revision,
    supportedMapping?.enabled,
  ]);

  const history =
    state?.history?.assetId === assetId &&
    state.history.currency === currency &&
    state.history.sourceId === "alpaca-iex-v1"
      ? state.history
      : null;
  const lastObservation = history?.observations.at(-1);
  const collectionStatus =
    state?.collectionStatus?.assetId === assetId &&
    state.collectionStatus.mappingRevision === supportedMapping?.revision
      ? state.collectionStatus
      : null;
  const expiresAt =
    lastObservation && history
      ? Date.parse(lastObservation.quote.observedAt) + history.maxAgeSeconds * 1000
      : null;
  useEffect(() => {
    if (expiresAt === null || expiresAt <= Date.now()) return;
    const timer = window.setTimeout(() => setHistoryNow(Date.now()), expiresAt - Date.now() + 1);
    return () => clearTimeout(timer);
  }, [expiresAt]);

  const reloadSettings = () => {
    setSelection("");
    request.current = null;
    setLoadVersion((version) => version + 1);
  };

  const save = async (enabled: boolean, sourceId: string) => {
    if (!canEdit || pending || conflict || !sourceId) return;
    const expectedRevision = mapping?.revision ?? 0;
    const selectedSymbol = sourceId === "alpaca-iex-v1" ? alpacaSymbol.trim().toUpperCase() : "";
    const payload = {
      assetId,
      sourceId,
      ...(sourceId === "alpaca-iex-v1" ? { symbol: selectedSymbol } : {}),
      currency,
      enabled,
      expectedRevision,
    };
    const signature = JSON.stringify(payload);
    if (request.current?.signature !== signature) {
      request.current = { signature, requestId: crypto.randomUUID() };
    }
    setPending(true);
    setSaveError(null);
    try {
      const response = await fetch("/api/investments/market-sources", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          ...payload,
          requestId: request.current.requestId,
        }),
      });
      const body = await responseBody(response, true);
      if (
        typeof body !== "object" ||
        body === null ||
        !("mapping" in body) ||
        typeof body.mapping !== "object" ||
        body.mapping === null
      ) {
        throw new Error("The market source change was not confirmed.");
      }
      setSelection("");
      request.current = null;
      setSaveError(null);
      setConflict(false);
      setLoadVersion((version) => version + 1);
    } catch (error) {
      if (error instanceof MarketSourceResponseError && error.status === 409) {
        request.current = null;
        setConflict(true);
      }
      setSaveError(
        error instanceof Error
          ? error.message
          : "The market source change could not be saved. Retry to continue.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div ref={root} data-investment-market-evidence>
      {history ? (
        <Surface
          aria-label={`${history.symbol} recorded price history`}
          padding="md"
          className={stylex.props(styles.history).className}
        >
          <div {...stylex.props(styles.actions)}>
            <h3 {...stylex.props(styles.historyHeading)}>Recorded prices</h3>
            <span {...stylex.props(styles.provenance)}>
              {history.symbol} · Alpaca IEX · Last 24 hours
              {!history.enabled
                ? " · Collection paused"
                : expiresAt !== null && expiresAt <= historyNow
                  ? " · Last trade is older than the freshness limit"
                  : ""}
            </span>
          </div>
          {history.observations.length ? (
            <ObservedPriceSeries
              points={history.observations.map(({ id, quote, receivedAt }) => ({
                id,
                observedAt: quote.observedAt,
                unitPrice: quote.unitPrice,
                receivedAt,
                delayed: quote.delayed,
              }))}
              currency={history.currency}
              sourceLabel="Alpaca IEX"
              symbol={history.symbol}
              theme={theme}
              scheduler={scheduler}
            />
          ) : (
            <p {...stylex.props(styles.status)}>No recorded prices yet.</p>
          )}
        </Surface>
      ) : null}
      <div {...stylex.props(styles.root)}>
        <details
          id={id}
          open={open}
          onToggle={(event) => onOpenChange?.(event.currentTarget.open)}
          {...stylex.props(styles.disclosure)}
        >
          <summary {...stylex.props(styles.summary)}>
            <span>Market source</span>
            <span {...stylex.props(styles.summaryMeta)}>
              {assetMapping ? (assetMapping.enabled ? "Enabled" : "Paused") : "Manual prices"}
            </span>
          </summary>
          <div {...stylex.props(styles.body)}>
            {loadError ? (
              <>
                <p {...stylex.props(styles.error)} role="alert">
                  {loadError}
                </p>
                <Button size="compact" variant="secondary" onClick={reloadSettings}>
                  Reload market source
                </Button>
              </>
            ) : !state ? (
              <p {...stylex.props(styles.status)}>Loading market source settings…</p>
            ) : choices.length === 0 ? (
              <p {...stylex.props(styles.status)}>
                Automatic market sources are unavailable for {currency}.
                {assetMapping
                  ? ` Existing link: ${source?.label ?? assetMapping.sourceId} · ${assetMapping.currency}.`
                  : ""}{" "}
                Manual observed prices remain available.
              </p>
            ) : assetMapping && !mapping ? (
              <p {...stylex.props(styles.status)}>
                A source is already linked to this holding in {assetMapping.currency}. Reload
                investments before changing its currency.
              </p>
            ) : (
              <>
                <p {...stylex.props(styles.status)}>
                  Choose the instrument held in this asset. Stock and ETF symbols must match the
                  saved holding.
                </p>
                {mapping ? (
                  <>
                    <p {...stylex.props(styles.status)}>
                      {source?.label ?? `Unsupported saved source · ${mapping.currency}`} ·{" "}
                      {mapping.enabled ? "Collection enabled" : "Collection paused"}
                    </p>
                    {source ? (
                      <div {...stylex.props(styles.provenance)}>
                        <span>Every {Math.round(source.intervalSeconds / 60)} minutes</span>
                        <span>Freshness limit {Math.round(source.maxAgeSeconds / 60)} minutes</span>
                      </div>
                    ) : null}
                  </>
                ) : null}
                {canEdit ? (
                  <div {...stylex.props(styles.controls)}>
                    <SelectField
                      label={mapping ? "Source instrument" : "Choose a source instrument"}
                      value={selectedSourceId}
                      onChange={(value) => {
                        setSelection(value);
                        setSaveError(null);
                        request.current = null;
                      }}
                      options={choices.map((item) => ({
                        id: item.id,
                        label: item.label,
                      }))}
                      placeholder="Choose a source"
                      disabled={pending || conflict}
                      required
                      hint="This link is explicit and applies only to this holding."
                    />
                    {selectedSourceId === "alpaca-iex-v1" ? (
                      <Field
                        label="Stock or ETF symbol"
                        hint="IEX latest trades · USD. Use the symbol shown by your broker."
                        required
                      >
                        <input
                          autoCapitalize="characters"
                          autoComplete="off"
                          maxLength={15}
                          name="alpaca-market-symbol"
                          spellCheck={false}
                          value={alpacaSymbol}
                          onChange={(event) => setSymbol(event.currentTarget.value.toUpperCase())}
                        />
                      </Field>
                    ) : null}
                    {selectedSourceId === "alpaca-iex-v1" ? <AlpacaCredentialSettings /> : null}
                    <div {...stylex.props(styles.actions)}>
                      <Button
                        size="compact"
                        disabled={
                          pending ||
                          conflict ||
                          !selectedSourceId ||
                          (selectedSource?.id === "alpaca-iex-v1" &&
                            !STOCK_SYMBOL.test(alpacaSymbol.trim().toUpperCase()))
                        }
                        onClick={() => void save(mapping?.enabled ?? true, selectedSourceId)}
                      >
                        {mapping ? "Save source" : "Save source link"}
                      </Button>
                      {mapping ? (
                        <Button
                          size="compact"
                          variant="secondary"
                          disabled={pending || conflict}
                          onClick={() => void save(!mapping.enabled, mapping.sourceId)}
                        >
                          {mapping.enabled ? "Pause collection" : "Resume collection"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
                {saveError ? (
                  <p {...stylex.props(styles.error)} role="alert">
                    {saveError}
                  </p>
                ) : null}
                {conflict ? (
                  <Button size="compact" variant="secondary" onClick={reloadSettings}>
                    Reload before saving
                  </Button>
                ) : null}
              </>
            )}
          </div>
        </details>
      </div>
      {supportedMapping && !supportedMapping.enabled ? (
        <p {...stylex.props(styles.status)}>
          Collection is paused; saved observations remain available.
        </p>
      ) : null}
      {supportedMapping?.enabled && supportedMapping.sourceId === "alpaca-iex-v1" ? (
        <div role="status" aria-label="Market collection status" {...stylex.props(styles.history)}>
          <p {...stylex.props(styles.status)}>
            {supportedMapping.symbol} · Alpaca IEX ·{" "}
            {collectionStatus?.outcome === "failed"
              ? "Price request failed"
              : collectionStatus?.outcome === "succeeded"
                ? "Price feed responded"
                : lastObservation
                  ? "Waiting for collection update"
                  : "Waiting for first price"}
          </p>
          <p {...stylex.props(styles.status)}>
            {collectionStatus?.outcome === "failed"
              ? "Check your keys and ticker. Collection retries automatically every five minutes."
              : "Collection runs every five minutes."}
          </p>
          {collectionStatus ? (
            <div {...stylex.props(styles.provenance)}>
              <span>
                Last attempt{" "}
                <time dateTime={collectionStatus.attemptedAt}>
                  {new Date(collectionStatus.attemptedAt).toLocaleString()}
                </time>
              </span>
              {collectionStatus.lastSucceededAt ? (
                <span>
                  Last success{" "}
                  <time dateTime={collectionStatus.lastSucceededAt}>
                    {new Date(collectionStatus.lastSucceededAt).toLocaleString()}
                  </time>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const STOCK_SYMBOL = /^[A-Z][A-Z0-9.-]{0,14}$/;

function AlpacaCredentialSettings() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [keyId, setKeyId] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/investments/market-source-credentials", {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (
          !response.ok ||
          typeof body !== "object" ||
          body === null ||
          !("configured" in body) ||
          typeof body.configured !== "boolean"
        )
          throw new Error(
            response.status === 403
              ? "Only the household owner can manage market source credentials."
              : "Alpaca credential status is unavailable.",
          );
        if (!controller.signal.aborted) setConfigured(body.configured);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof Error ? reason.message : "Alpaca credential status is unavailable.",
          );
      });
    return () => controller.abort();
  }, []);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || !keyId.trim() || !secretKey.trim()) return;
    setPending(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch("/api/investments/market-source-credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({
          credentials: { keyId: keyId.trim(), secretKey: secretKey.trim() },
        }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok)
        throw new Error(
          response.status === 403
            ? "Only the household owner can manage market source credentials."
            : "Alpaca credentials could not be saved.",
        );
      if (
        typeof body !== "object" ||
        body === null ||
        !("configured" in body) ||
        body.configured !== true
      )
        throw new Error("Alpaca credentials could not be saved.");
      setConfigured(true);
      setKeyId("");
      setSecretKey("");
      setSaved(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Alpaca credentials could not be saved.");
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={save} {...stylex.props(styles.credentialForm)}>
      <p {...stylex.props(styles.status)}>
        {configured === true
          ? "Alpaca credentials are saved on this server."
          : configured === false
            ? "Add Alpaca market-data credentials to enable collection."
            : "Checking Alpaca credential status…"}
      </p>
      <Field label="Alpaca key ID" required>
        <input
          autoComplete="off"
          name="alpaca-key-id"
          value={keyId}
          onChange={(event) => setKeyId(event.currentTarget.value)}
          disabled={pending}
        />
      </Field>
      <Field label="Alpaca secret key" required>
        <input
          autoComplete="new-password"
          name="alpaca-secret-key"
          type="password"
          value={secretKey}
          onChange={(event) => setSecretKey(event.currentTarget.value)}
          disabled={pending}
        />
      </Field>
      <div {...stylex.props(styles.actions)}>
        <Button
          size="compact"
          type="submit"
          disabled={pending || !keyId.trim() || !secretKey.trim()}
        >
          {pending ? "Saving…" : configured ? "Replace credentials" : "Save credentials"}
        </Button>
        {saved ? (
          <span {...stylex.props(styles.status)} role="status">
            Credentials saved.
          </span>
        ) : null}
      </div>
      {error ? (
        <p {...stylex.props(styles.error)} role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}
