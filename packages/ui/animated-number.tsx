"use client";

import { useEffect, useRef } from "react";
import * as stylex from "@stylexjs/stylex";
import { useRenderCoordinator } from "../behaviors/render-coordinator";

const styles = stylex.create({
  root: {
    display: "inline-grid",
    fontVariantNumeric: "tabular-nums",
    lineHeight: "inherit",
    verticalAlign: "baseline",
  },
  exact: { gridArea: "1 / 1", opacity: 0, pointerEvents: "none", lineHeight: "inherit" },
  visual: { gridArea: "1 / 1", lineHeight: "inherit" },
});

// Presentation only: the authoritative formatted string is never recalculated.
// Unsupported locales/notation stay exact instead of guessing their meaning.
function parse(value: string) {
  const match = /^([−+-]?\$?)(\d{1,3}(?:,\d{3})*|\d+)(\.\d{1,8})?$/.exec(value);
  if (!match) return null;
  const digits = (match[2] + (match[3] ?? "")).replaceAll(",", "");
  const number = Number(digits) * (match[1].startsWith("−") || match[1].startsWith("-") ? -1 : 1);
  const decimals = (match[3]?.length ?? 1) - 1;
  if (!Number.isSafeInteger(Math.round(number * 10 ** decimals))) return null;
  return {
    number,
    decimals,
    currency: match[1].includes("$"),
    plus: match[1].includes("+"),
  };
}

/** Bounded, interruptible DOM tween using the app's shared demand scheduler. */
export function AnimatedNumber({ value }: { value: string }) {
  const visual = useRef<HTMLSpanElement>(null);
  const displayed = useRef<number | null>(null);
  const scheduler = useRenderCoordinator();
  useEffect(() => {
    const element = visual.current;
    if (!element) return;
    const target = parse(value);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const from = displayed.current ?? 0;
    let effect: Animation | undefined;
    let settled = false;
    let begun = false;
    let start: number | null = null;
    const finish = () => {
      settled = true;
      element.textContent = value;
      element.dataset.animating = "false";
      displayed.current = target?.number ?? null;
      effect?.cancel();
    };
    if (!scheduler) {
      element.textContent = value;
      return;
    }
    if (!target || reduced.matches || document.hidden || from === target.number) {
      finish();
      return;
    }
    const formatter = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: target.decimals,
      maximumFractionDigits: target.decimals,
    });
    const surface = scheduler.register({
      draw(_version, now) {
        if (settled) return;
        start ??= now;
        const progress = Math.min(1, (now - start) / 560);
        const current = from + (target.number - from) * (1 - (1 - progress) ** 3);
        displayed.current = current;
        element.textContent = `${current < 0 ? "−" : target.plus ? "+" : ""}${target.currency ? "$" : ""}${formatter.format(Math.abs(current))}`;
        if (progress >= 1) finish();
        else surface.invalidate(1);
      },
    });
    // Blur only this small glyph surface; never a card/backdrop. No retained layer.
    const begin = () => {
      if (settled || begun) return;
      begun = true;
      element.dataset.animating = "true";
      effect = element.animate(
        [
          { filter: "blur(0px)" },
          {
            filter: "blur(1px)",
            offset: 0.22,
          },
          { filter: "blur(0px)" },
        ],
        { duration: 560, easing: "ease-out" },
      );
      surface.invalidate(1);
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) begin();
      else if (start !== null) {
        finish();
        surface.setVisible(false);
      }
    });
    observer.observe(element);
    const stop = () => {
      if (document.hidden || reduced.matches) {
        finish();
        surface.dispose();
      }
    };
    document.addEventListener("visibilitychange", stop);
    reduced.addEventListener("change", stop);
    return () => {
      // Before the first scheduled frame, the DOM still shows the exact target.
      // Retarget from that visible value instead of replaying the initial zero.
      if (start === null && !settled) displayed.current = target.number;
      observer.disconnect();
      surface.dispose();
      effect?.cancel();
      document.removeEventListener("visibilitychange", stop);
      reduced.removeEventListener("change", stop);
    };
  }, [value, scheduler]);
  return (
    <span {...stylex.props(styles.root)} data-animated-number="">
      <span {...stylex.props(styles.exact)}>{value}</span>
      <span {...stylex.props(styles.visual)} ref={visual} aria-hidden="true">
        {value}
      </span>
    </span>
  );
}
