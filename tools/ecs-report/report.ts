import "./report-react.tsx";
import "./report.css";
import "./launch.css";
import "./lifecycle-probe.tsx";
import "./extension-demo.ts";
import "./component-lab.tsx";
import "./composition-proof.tsx";
import "./api-proposal.ts";
import { StrictMode, createElement } from "react";
import { createRoot } from "react-dom/client";
import { MarketShowcase } from "./market-showcase.tsx";
import { ProductShowcase } from "./product-showcase.tsx";

const productElement = document.querySelector("#product-showcase");
if (productElement) {
  const root = createRoot(productElement);
  root.render(createElement(StrictMode, null, createElement(ProductShowcase)));
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}

const marketElement = document.querySelector("#market-showcase");
if (marketElement) {
  const root = createRoot(marketElement);
  root.render(createElement(StrictMode, null, createElement(MarketShowcase)));
  window.addEventListener("pagehide", () => root.unmount(), { once: true });
}
import {
  createAllocationSelectionScope,
  Inspectable,
  Selectable,
  HighlightTarget,
} from "@yacht-club/behaviors";
import {
  createChartInspectionScope,
  placeLinePopover,
} from "@yacht-club/behaviors/chart-inspection";
import { createDemandScheduler, browserAnimationFrameClock } from "@yacht-club/behaviors/scheduler";

// This showcase executes repository behaviors against independent synthetic data.
const scope = createAllocationSelectionScope("report-demo");
const bindings = Array.from(document.querySelectorAll<HTMLElement>("[data-target]")).map((node) => {
  const id = node.dataset.target ?? "";
  const binding = scope.attach(id, [Inspectable, Selectable, HighlightTarget]);
  node.addEventListener("pointerenter", () => binding.inspectable?.events.pointerEnter());
  node.addEventListener("pointerleave", () => binding.inspectable?.events.pointerLeave());
  node.addEventListener("focus", () => binding.inspectable?.events.focus());
  node.addEventListener("blur", () => binding.inspectable?.events.blur());
  node.addEventListener("click", () => binding.selectable?.events.activate());
  return { node, binding };
});
let semanticUpdates = 0;
const stateLabel = document.querySelector("#selection-state");
const semanticCount = document.querySelector("#selection-count");
const unsubscribe = scope.subscribe(() => {
  semanticUpdates += 1;
  const state = scope.getSnapshot();
  const heroState = document.querySelector("#launch-selection-state");
  if (heroState)
    heroState.textContent =
      state.selectedId === "selection" ? (state.source ?? "ready").toUpperCase() : "READY";
  if (stateLabel)
    stateLabel.textContent = state.selectedId
      ? `${state.selectedId} / ${state.source}`
      : "No target";
  if (semanticCount) semanticCount.textContent = String(semanticUpdates);
  for (const { node, binding } of bindings) {
    const selected = binding.highlightTarget?.isHighlighted() ?? false;
    node.dataset.selected = String(selected);
    if (node.tagName === "BUTTON")
      node.setAttribute("aria-pressed", String(state.pinnedId === node.dataset.target));
  }
});
document.querySelector("#clear-selection")?.addEventListener("click", () => scope.clear());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") scope.clear();
});

const inspection = createChartInspectionScope("report-line", scope.world);
const plot = document.querySelector<HTMLElement>("#line-plot");
const tip = document.querySelector<HTMLElement>("#line-tip");
const dot = document.querySelector("#line-dot");
const leader = document.querySelector("#line-leader");
const sampleText = document.querySelector("#sample-label");
const positionText = document.querySelector("#position-count");
const data = Array.from({ length: 49 }, (_, index) => ({
  x: index / 48,
  y: 0.8 - (index / 48) * 0.55 + Math.sin(index / 5) * 0.05,
}));
inspection.setGeometry([{ id: "synthetic-series", points: data }]);
let positionUpdates = 0;
inspection.subscribe(() => {
  const state = inspection.getSnapshot();
  if (sampleText)
    sampleText.textContent = state.active
      ? `Sample ${state.index + 1} / ${data.length}`
      : "Hover or touch the line";
  if (tip) tip.hidden = !state.active;
});
inspection.subscribePosition(() => {
  positionUpdates++;
  if (positionText) positionText.textContent = String(positionUpdates);
  const state = inspection.getPosition();
  if (!state || !plot || !tip || !state.active) return;
  const x = state.normalizedX * plot.clientWidth,
    y = state.normalizedY * plot.clientHeight;
  const placement = placeLinePopover(
    { x, y, tangentX: state.tangentX, tangentY: state.tangentY },
    { width: plot.clientWidth, height: plot.clientHeight },
    { width: tip.offsetWidth, height: tip.offsetHeight },
  );
  tip.style.transform = `translate3d(${placement.left}px,${placement.top}px,0)`;
  tip.textContent = `Sample ${state.index + 1} · ${(100 - state.normalizedY * 100).toFixed(1)}`;
  dot?.setAttribute("cx", String(state.normalizedX * 1000));
  dot?.setAttribute("cy", String(state.normalizedY * 300));
  dot?.setAttribute("visibility", "visible");
  leader?.setAttribute("x1", String(state.normalizedX * 1000));
  leader?.setAttribute("y1", String(state.normalizedY * 300));
  leader?.setAttribute("x2", String((placement.endX / plot.clientWidth) * 1000));
  leader?.setAttribute("y2", String((placement.endY / plot.clientHeight) * 300));
});
const linePath = document.querySelector("#inspection-path");
linePath?.setAttribute(
  "d",
  data.map((p, index) => `${index ? "L" : "M"}${p.x * 1000},${p.y * 300}`).join(" "),
);
const observer = new ResizeObserver(() => {
  if (plot) inspection.setViewport(plot.clientWidth, plot.clientHeight, 32);
});
if (plot) observer.observe(plot);
plot?.addEventListener("pointermove", (event) => {
  const bounds = plot.getBoundingClientRect();
  inspection.inspect(
    (event.clientX - bounds.left) / bounds.width,
    (event.clientY - bounds.top) / bounds.height,
    event.pointerType === "touch" ? "touch" : "pointer",
  );
});
plot?.addEventListener("pointerleave", () => {
  inspection.clear();
  dot?.setAttribute("visibility", "hidden");
});
let keyboardSample = 24;
plot?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    inspection.clear();
    return;
  }
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  event.preventDefault();
  keyboardSample =
    event.key === "Home"
      ? 0
      : event.key === "End"
        ? 48
        : Math.max(0, Math.min(48, keyboardSample + (event.key === "ArrowRight" ? 1 : -1)));
  const point = data[keyboardSample];
  if (point) inspection.inspect(point.x, point.y, "keyboard");
});

const scheduler = createDemandScheduler(browserAnimationFrameClock);
let invalidations = 0,
  draws = 0,
  visible = true;
const drawCount = document.querySelector("#draw-count");
const requestCount = document.querySelector("#request-count");
const schedulerState = document.querySelector("#scheduler-state");
const surface = scheduler.register({
  draw() {
    draws++;
    if (drawCount) drawCount.textContent = String(draws);
    if (schedulerState) schedulerState.textContent = "Settled · no scheduled frame";
  },
});
document.querySelector("#invalidate")?.addEventListener("click", () => {
  for (let i = 0; i < 20; i++) surface.invalidate(++invalidations);
  if (requestCount) requestCount.textContent = String(invalidations);
  if (schedulerState)
    schedulerState.textContent = visible
      ? "Drawing newest version"
      : "Hidden · newest version retained";
});
document
  .querySelector<HTMLButtonElement>("#surface-visibility")
  ?.addEventListener("click", (event) => {
    visible = !visible;
    surface.setVisible(visible);
    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement) {
      button.textContent = visible ? "Hide surface" : "Show surface";
      button.setAttribute("aria-pressed", String(!visible));
    }
    if (schedulerState)
      schedulerState.textContent = visible ? "Visible" : "Hidden · rendering paused";
  });
document.addEventListener("visibilitychange", () =>
  document.hidden ? scheduler.suspend() : scheduler.resume(),
);
document.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((button) =>
  button.addEventListener("click", async () => {
    const code = button.parentElement?.querySelector("code");
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code.textContent ?? "");
      button.setAttribute("aria-label", "Copied");
      button.dataset.copied = "true";
      setTimeout(() => {
        button.setAttribute("aria-label", "Copy code");
        delete button.dataset.copied;
      }, 1600);
    } catch {
      button.setAttribute("aria-label", "Copy unavailable");
    }
  }),
);
window.addEventListener(
  "pagehide",
  () => {
    observer.disconnect();
    unsubscribe();
    inspection.dispose();
    for (const { binding } of bindings) binding.dispose();
    scope.dispose();
    surface.dispose();
    scheduler.dispose();
  },
  { once: true },
);

// Deep links keep the long audit out of the initial product story.
function revealChapter() {
  if (location.hash.startsWith("#chapter-")) {
    const audit = document.querySelector("#audit");
    if (audit instanceof HTMLDetailsElement) audit.open = true;
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }
}
window.addEventListener("hashchange", revealChapter);
revealChapter();
