import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import * as stylex from "@stylexjs/stylex";
import { lightTheme } from "../../packages/ui/tokens.stylex";
import {
  Plot,
  Readout,
  CandleTable,
  candleId,
  type MarketCandle,
} from "../../packages/charts/market-series";
import {
  browserAnimationFrameClock,
  createDemandScheduler,
  type DemandScheduler,
} from "@yacht-club/behaviors/scheduler";
import { component, compose } from "@yacht-club/behaviors/composition/react";
import {
  Inspectable,
  Selectable,
  HighlightTarget,
  TargetPresentation,
} from "@yacht-club/behaviors/selection";
import "./market-showcase.css";

// An independently authored view. The production chart primitives do not import it.
export const CandleShortcut = component({
  traits: [Inspectable, Selectable, HighlightTarget, TargetPresentation],
  render({ candle }: { candle: MarketCandle }, view) {
    return (
      <button
        type="button"
        {...view.bind}
        className="market-shortcut"
        data-market-shortcut={view.id}
        data-selected={view.read(TargetPresentation)?.selected ?? false}
      >
        <span>{new Date(candle.time * 1000).toISOString().slice(11, 16)} UTC</span>
        <strong>${formatPrice(candle.close)}</strong>
      </button>
    );
  },
});
export const MarketDemo = compose({
  components: { Plot, Readout, Table: CandleTable, Shortcut: CandleShortcut },
  render({ candles }, { Plot: BoundPlot, Readout: BoundReadout, Table, Shortcut }) {
    return (
      <>
        <BoundPlot
          ariaLabel="Bitcoin synthetic sample, one-hour candles"
          className="market-showcase-series"
        />
        <BoundReadout />
        <div className="market-shortcuts" aria-label="Recent candle shortcuts">
          {candles.slice(-3).map((candle) => (
            <Shortcut key={candle.time} id={candleId(candle)} candle={candle} />
          ))}
        </div>
        <Table ariaLabel="Bitcoin synthetic sample, one-hour candles" />
      </>
    );
  },
});

function MarketDemoHost({
  sessionKey,
  candles,
  currentPrice,
  theme,
  scheduler,
  children,
}: {
  sessionKey: number;
  candles: readonly MarketCandle[];
  currentPrice: string;
  theme: "light" | "dark";
  scheduler?: DemandScheduler | null;
  children?: ReactNode;
}) {
  const ownerInputs = { candles, currentPrice, theme, scheduler };
  return children === undefined ? (
    <MarketDemo key={sessionKey} {...ownerInputs} />
  ) : (
    <MarketDemo key={sessionKey} {...ownerInputs}>
      {children}
    </MarketDemo>
  );
}

import { useReportTheme } from "./use-report-theme";

const closes: readonly number[] = [
  96842.18, 97104.62, 96770.41, 97488.93, 97932.54, 97618.17, 98270.33, 98810.75, 98544.28,
  99192.46, 98766.81, 99440.12, 99904.67, 99652.38, 100381.55, 100042.91, 100730.44, 101204.83,
  100918.26, 101562.77, 101188.35, 101844.63, 101510.08, 102190.42, 101876.11, 102455.86, 102104.39,
  102820.14, 102476.58, 103044.92, 102702.31, 103381.67, 103028.45, 103646.12, 103214.77, 103812.64,
];

const start = Date.UTC(2026, 9, 5, 0) / 1000;
const syntheticCandles: readonly MarketCandle[] = Object.freeze(
  closes.map((close, index) => {
    const open = index === 0 ? 96680.25 : closes[index - 1]!;
    const wick = 95 + ((index * 37) % 125);
    return Object.freeze({
      time: start + index * 60 * 60,
      open: open.toFixed(2),
      high: (Math.max(open, close) + wick).toFixed(2),
      low: (Math.min(open, close) - wick * 0.82).toFixed(2),
      close: close.toFixed(2),
      volume: (18 + ((index * 13) % 49) + index * 0.35).toFixed(2),
    });
  }),
);
const syntheticPrice = syntheticCandles.at(-1)!.close;

function useShowcaseScheduler(): DemandScheduler | null {
  // This pure store owns no browser resources. The effect acquires the scheduler.
  const [store] = useState(() => {
    let value: DemandScheduler | null = null;
    const listeners = new Set<() => void>();
    return {
      read: () => value,
      subscribe(notify: () => void) {
        listeners.add(notify);
        return () => {
          listeners.delete(notify);
        };
      },
      set(next: DemandScheduler | null) {
        value = next;
        for (const notify of listeners) notify();
      },
    };
  });
  const scheduler = useSyncExternalStore(store.subscribe, store.read, () => null);
  useEffect(() => {
    const next = createDemandScheduler(browserAnimationFrameClock);
    const visibility = () => (document.hidden ? next.suspend() : next.resume());
    visibility();
    document.addEventListener("visibilitychange", visibility);
    store.set(next);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      next.dispose();
      store.set(null);
    };
  }, [store]);
  return scheduler;
}

function formatPrice(price: string): string {
  return Number(price).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function MarketShowcase() {
  const theme = useReportTheme();
  const scheduler = useShowcaseScheduler();
  const [trimmed, setTrimmed] = useState(false);
  const [plotVisible, setPlotVisible] = useState(true);
  const [session, setSession] = useState(0);
  const candles = trimmed ? syntheticCandles.slice(12) : syntheticCandles;
  const alternateArrangement = plotVisible ? undefined : (
    <>
      <MarketDemo.Readout />
      <div className="market-shortcuts" aria-label="Recent candle shortcuts">
        {candles.slice(-3).map((candle) => (
          <MarketDemo.Shortcut key={candle.time} id={candleId(candle)} candle={candle} />
        ))}
      </div>
      <MarketDemo.Table ariaLabel="Bitcoin synthetic sample, one-hour candles" />
    </>
  );

  return (
    <section
      className={["market-showcase", stylex.props(theme === "light" && lightTheme).className]
        .filter(Boolean)
        .join(" ")}
      aria-labelledby="market-showcase-title"
    >
      <div className="market-showcase-head">
        <div className="market-showcase-title">
          <span className="market-showcase-kicker">Market series · interactive</span>
          <h2 id="market-showcase-title">Price has a shape.</h2>
          <p>Inspect the candle. Read the same values in the table.</p>
        </div>
        <div
          className="market-showcase-quote"
          aria-label={`Bitcoin synthetic sample price $${formatPrice(syntheticPrice)}`}
        >
          <span className="market-showcase-symbol">BTC / USD</span>
          <strong>${formatPrice(syntheticPrice)}</strong>
          <span className="market-showcase-sample">Bitcoin / synthetic sample</span>
        </div>
      </div>

      <div className="market-showcase-chart">
        <MarketDemoHost
          sessionKey={session}
          candles={candles}
          currentPrice={syntheticPrice}
          theme={theme}
          scheduler={scheduler}
        >
          {alternateArrangement}
        </MarketDemoHost>
        <details className="market-proof-controls">
          <summary>Test the composition</summary>
          <div>
            <button type="button" onClick={() => setPlotVisible((visible) => !visible)}>
              {plotVisible ? "Unmount plot" : "Remount plot"}
            </button>
            <button type="button" onClick={() => setTrimmed((value) => !value)}>
              {trimmed ? "Restore candles" : "Remove first 12 candles"}
            </button>
            <button type="button" onClick={() => setSession((value) => value + 1)}>
              Reset owner
            </button>
          </div>
        </details>
      </div>
      <div className="market-showcase-foot">
        <span>{candles.length} one-hour candles · synthetic sample</span>
        <span>Focus chart · ←/→ inspect · Enter pin · Esc clear</span>
      </div>
    </section>
  );
}
