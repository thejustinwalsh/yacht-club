"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import * as stylex from "@stylexjs/stylex";
import { createPendingPresentation } from "../behaviors/pending-presentation";
import { tokens } from "./tokens.stylex";

const PendingContext = createContext<ReturnType<typeof createPendingPresentation> | null>(null);
const turn = stylex.keyframes({ to: { transform: "rotate(360deg)" } });
const appear = stylex.keyframes({ from: { opacity: 0 }, to: { opacity: 1 } });
const styles = stylex.create({
  indicator: {
    position: "fixed",
    top: "max(20px, env(safe-area-inset-top))",
    right: "max(20px, env(safe-area-inset-right))",
    zIndex: 60,
    pointerEvents: "none",
    display: "grid",
    placeItems: "center",
    width: 40,
    height: 40,
    borderRadius: tokens.radiusSm,
    backgroundColor: tokens.colorSurface,
    color: tokens.colorViolet,
    border: "1px solid",
    borderColor: tokens.colorBorder,
    opacity: 0,
    transform: "translateY(-3px)",
    transitionProperty: "opacity, transform",
    transitionDuration: "180ms",
    transitionTimingFunction: "ease-out",
    "@media (prefers-reduced-motion: reduce)": { transitionDuration: "0ms", transform: "none" },
  },
  visible: {
    opacity: 1,
    transform: "translateY(0)",
    animationName: appear,
    animationDuration: "180ms",
    animationTimingFunction: "ease-out",
    "@media (prefers-reduced-motion: reduce)": { animationName: "none" },
  },
  glyph: {
    animationName: turn,
    animationDuration: "1600ms",
    animationTimingFunction: "linear",
    animationIterationCount: "infinite",
    "@media (prefers-reduced-motion: reduce)": { animationName: "none" },
  },
});

function PendingIndicator({ store }: { store: ReturnType<typeof createPendingPresentation> }) {
  const phase = useSyncExternalStore(store.subscribe, store.getSnapshot, () => "idle" as const);
  if (phase === "idle" || phase === "waiting") return null;
  return (
    <div
      {...stylex.props(styles.indicator, phase === "visible" && styles.visible)}
      data-pending-feedback={phase}
      role="status"
      aria-label={phase === "visible" ? "Loading" : undefined}
      aria-hidden={phase !== "visible"}
    >
      <svg
        {...stylex.props(styles.glyph)}
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M12 3a9 9 0 0 1 9 9M12 21a9 9 0 0 1-9-9"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path d="m12 8 4 4-4 4-4-4Z" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </div>
  );
}

/** Persistent UI lives outside route/fallback lifetimes, so its exit can finish. */
export function PendingFeedbackProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => createPendingPresentation());
  return (
    <PendingContext.Provider value={store}>
      {children}
      <PendingIndicator store={store} />
    </PendingContext.Provider>
  );
}

/** Zero-layout fallback: only signals pending work to the persistent presenter. */
export function PendingSignal() {
  const store = useContext(PendingContext);
  useEffect(() => store?.begin(), [store]);
  return null;
}
