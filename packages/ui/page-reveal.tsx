"use client";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import * as stylex from "@stylexjs/stylex";
import { tokens } from "./tokens.stylex";
const enter = stylex.keyframes({
  from: { opacity: 0, transform: "translateY(14px)" },
  to: { opacity: 1, transform: "translateY(0)" },
});
const glint = stylex.keyframes({
  "0%": { opacity: 0, transform: "translateX(-105%)" },
  "25%": { opacity: 0.55 },
  "100%": { opacity: 0, transform: "translateX(105%)" },
});
const s = stylex.create({
  root: {
    minWidth: 0,
    position: "relative",
  },
  stretch: {
    "@media (min-width: 56.001rem)": { height: "100%" },
  },
  revealed: {
    animationName: enter,
    animationDuration: "520ms",
    animationTimingFunction: "cubic-bezier(.16,1,.3,1)",
    animationFillMode: "backwards",
    animationDelay: "var(--yc-reveal-delay, 0ms)",
    animationPlayState: "var(--yc-reveal-play-state, paused)",
    "@media (prefers-reduced-motion: reduce)": { animationName: "none" },
  },
  light: {
    position: "absolute",
    inset: 0,
    pointerEvents: "none",
    overflow: "hidden",
    borderRadius: "inherit",
    "::before": {
      content: "''",
      position: "absolute",
      inset: 0,
      backgroundImage:
        "linear-gradient(110deg, transparent 25%, rgb(255 255 255 / .08) 48%, transparent 72%)",
      opacity: 0,
      animationName: glint,
      animationDuration: "900ms",
      animationTimingFunction: "ease-out",
      animationDelay: "var(--yc-reveal-delay, 0ms)",
      animationPlayState: "var(--yc-reveal-play-state, paused)",
    },
    "::after": {
      content: "''",
      position: "absolute",
      top: 0,
      left: 0,
      width: "100%",
      height: 1,
      backgroundImage: `linear-gradient(90deg, transparent, ${tokens.colorViolet}, ${tokens.colorAccent}, transparent)`,
      opacity: 0,
      animationName: glint,
      animationDuration: "900ms",
      animationTimingFunction: "ease-out",
      animationDelay: "var(--yc-reveal-delay, 0ms)",
      animationPlayState: "var(--yc-reveal-play-state, paused)",
    },
    "@media (prefers-reduced-motion: reduce)": { display: "none" },
  },
});
/** Finite compositor motion: order follows information priority, never timer-driven React renders. */
export function Reveal({
  stage = 0,
  shine = false,
  stretch = false,
  children,
}: {
  stage?: 0 | 1 | 2 | 3 | 4;
  shine?: boolean;
  stretch?: boolean;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setRevealed(true);
      return;
    }
    const isInViewport = () => {
      const bounds = element.getBoundingClientRect();
      return bounds.bottom > 0 && bounds.top < window.innerHeight;
    };
    let entered = false;
    let observer: IntersectionObserver;
    const enterWhenVisible = () => {
      setPageVisible(!document.hidden);
      if (entered || document.hidden || !isInViewport()) return;
      entered = true;
      setRevealed(true);
      observer.disconnect();
    };
    observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) enterWhenVisible();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", enterWhenVisible);
    setPageVisible(!document.hidden);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", enterWhenVisible);
    };
  }, []);
  return (
    <div
      ref={root}
      {...stylex.props(s.root, stretch && s.stretch, revealed && s.revealed)}
      data-reveal-stage={stage}
      style={
        {
          "--yc-reveal-delay": `${stage * 100}ms`,
          "--yc-reveal-play-state":
            revealed && pageVisible ? "running" : "paused",
        } as CSSProperties
      }
    >
      {children}
      {shine ? <span aria-hidden="true" {...stylex.props(s.light)} /> : null}
    </div>
  );
}
