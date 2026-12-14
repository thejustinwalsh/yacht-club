import { createRoot } from "react-dom/client";
import { useSyncExternalStore } from "react";
import * as stylex from "@stylexjs/stylex";
import { OfflineDeviceControls } from "./components/offline-device-controls";
import { RenderBoundary } from "../packages/ui/render-boundary";
import { tokens, lightTheme } from "../packages/ui/tokens.stylex";
import "./global.css";

const query = matchMedia("(prefers-color-scheme: light)");
const subscribe = (notify: () => void) => {
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
};
const snapshot = () => query.matches;
const styles = stylex.create({
  root: {
    backgroundColor: tokens.colorCanvas,
    color: tokens.colorText,
    minHeight: "100svh",
    padding:
      "max(24px, env(safe-area-inset-top)) max(20px, env(safe-area-inset-right)) max(24px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left))",
  },
  content: { maxWidth: "46rem", marginInline: "auto", display: "grid", gap: tokens.space6 },
  title: {
    fontFamily: tokens.fontHeading,
    fontSize: "clamp(1.75rem, 5vw, 2.5rem)",
    letterSpacing: "-0.04em",
    margin: 0,
  },
  link: {
    fontFamily: tokens.fontUi,
    minHeight: 44,
    display: "inline-flex",
    alignItems: "center",
    width: "fit-content",
  },
});

function OfflineApp() {
  const light = useSyncExternalStore(subscribe, snapshot);
  return (
    <main {...stylex.props(light && lightTheme, styles.root)}>
      <div {...stylex.props(styles.content)}>
        <h1 {...stylex.props(styles.title)}>Yacht Club is offline.</h1>
        <RenderBoundary
          fallback={<p>This device’s offline plan could not be opened. Reconnect to try again.</p>}
        >
          <OfflineDeviceControls offlineOnly />
        </RenderBoundary>
        <a {...stylex.props(styles.link)} href="/plan">
          Reconnect to your plan
        </a>
      </div>
    </main>
  );
}

const root = document.getElementById("offline-root");
if (root) createRoot(root).render(<OfflineApp />);
