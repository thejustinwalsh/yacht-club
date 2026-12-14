"use client";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import {
  Amount,
  Button,
  Cluster,
  SectionHeading,
  Status,
  Surface,
  Text,
} from "../../packages/ui";
import { styles } from "./market-panel.stylex";
import { MarketSeries } from "../../packages/charts/market-series";
import { useRenderCoordinator } from "./render-coordinator";
import { useAppTheme } from "./app-state";
import { SignInAction } from "./sign-in-action";

type MarketSnapshot = Readonly<{
  symbol: "BTC-USD";
  source: string;
  receivedAt: string;
  quote: { price: string; observedAt: string };
  intervalSeconds: number;
  candles: readonly {
    time: number;
    open: string;
    high: string;
    low: string;
    close: string;
    volume: string;
  }[];
}>;

/** Public market observations stay separate from household positions and valuations. */
export function MarketPanel() {
  const root = useRef<HTMLDivElement>(null);
  const [snapshot, setSnapshot] = useState<MarketSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [retry, setRetry] = useState(0);
  const [checking, setChecking] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    let disposed = false;
    let intersecting = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let request: AbortController | null = null;
    const eligible = () => !disposed && !document.hidden && intersecting;
    const stop = () => {
      clearTimeout(timer);
      request?.abort();
      request = null;
      if (!disposed) setChecking(false);
    };
    const refresh = async () => {
      if (!eligible() || request) return;
      const controller = new AbortController();
      request = controller;
      setChecking(true);
      setNow(Date.now());
      try {
        const response = await fetch("/api/markets?symbol=BTC-USD", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) {
          if (response.status === 401) {
            setRequiresSignIn(true);
            throw new Error("Your session expired. Sign in again to refresh market data.");
          }
          if (response.status === 403)
            throw new Error("Your account needs household access to view market data.");
          throw new Error("Market data is unavailable. The last observation is retained.");
        }
        const next = (await response.json()) as MarketSnapshot;
        if (!controller.signal.aborted && !disposed) {
          setSnapshot(next);
          setError(null);
          setRequiresSignIn(false);
          setNow(Date.now());
        }
      } catch (cause) {
        if (!controller.signal.aborted && !disposed)
          setError(
            cause instanceof Error
              ? cause.message
              : "Market data is unavailable.",
          );
      } finally {
        if (request === controller) {
          request = null;
          if (!disposed) setChecking(false);
          if (eligible()) timer = setTimeout(() => void refresh(), 60_000);
        }
      }
    };
    const visibility = () => (eligible() ? void refresh() : stop());
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry?.isIntersecting ?? false;
      visibility();
    });
    if (root.current) observer.observe(root.current);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      stop();
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [retry]);
  const stale =
    !!snapshot && now - Date.parse(snapshot.quote.observedAt) > 120_000;
  return (
    <div ref={root} data-market-panel="BTC-USD">
      <Surface padding="lg">
        <div {...stylex.props(styles.body)}>
          <SectionHeading
            kicker={`BTC / USD · ${snapshot?.source ?? "Gemini"}`}
            title="Bitcoin"
            action={
              error || stale ? (
                <Status tone="warning">
                  {error ? "Update unavailable" : "Last trade is stale"}
                </Status>
              ) : undefined
            }
          />
          {snapshot ? (
            <>
              <div {...stylex.props(styles.header)}>
                <div {...stylex.props(styles.price)}>
                  <Amount size="hero">{`$${formatPrice(snapshot.quote.price)}`}</Amount>
                  {!error && !stale && (
                    <span
                      key={`${snapshot.quote.observedAt}:${snapshot.quote.price}`}
                      {...stylex.props(styles.sheen)}
                      aria-hidden="true"
                    />
                  )}
                </div>
                <Text size="meta" tone="muted">
                  Last trade{" "}
                  <time dateTime={snapshot.quote.observedAt}>
                    {new Date(snapshot.quote.observedAt).toLocaleTimeString(
                      [],
                      { hour: "2-digit", minute: "2-digit", second: "2-digit" },
                    )}
                  </time>
                </Text>
              </div>
              <MarketChartSlot key={snapshot.source} snapshot={snapshot} />
              <div {...stylex.props(styles.footer)}>
                <Text size="meta" tone="muted">
                  5-minute candles · USD · Sampled last trades
                </Text>
                <Text size="meta" tone="muted">
                  Received{" "}
                  <time dateTime={snapshot.receivedAt}>
                    {new Date(snapshot.receivedAt).toLocaleTimeString([], {
                      month: "short",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </time>
                </Text>
              </div>
            </>
          ) : (
            <div {...stylex.props(styles.loading)}>
              <Text role="status">
                {error
                  ? "Market data could not be loaded."
                  : "Loading market history…"}
              </Text>
            </div>
          )}
          {error && (
            <Cluster>
              <Text tone="danger" size="sm" role="status">
                {error}
              </Text>
              {requiresSignIn ? (
                <SignInAction />
              ) : (
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={checking}
                  onClick={() => setRetry((value) => value + 1)}
                >
                  Retry market data
                </Button>
              )}
            </Cluster>
          )}
        </div>
      </Surface>
    </div>
  );
}
function MarketChartSlot({ snapshot }: { snapshot: MarketSnapshot }) {
  const scheduler = useRenderCoordinator();
  const { theme } = useAppTheme();
  return (
    <MarketSeries
      candles={snapshot.candles}
      currentPrice={snapshot.quote.price}
      theme={theme}
      scheduler={scheduler}
    />
  );
}
function formatPrice(price: string) {
  const [whole, fraction] = price.split(".");
  return (
    whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") +
    `.${(fraction ?? "").padEnd(2, "0")}`
  );
}
