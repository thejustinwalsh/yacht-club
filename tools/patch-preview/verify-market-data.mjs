import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
const h = await openHarness({ colorScheme: "dark", gpu: true });
const received = [];
h.page.on("response", async (response) => {
  if (response.url().includes("/api/markets?") && response.ok())
    received.push(await response.json());
});
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/investments");
  const panel = h.page.locator("[data-market-panel]");
  // Market data is visibility-gated; bring the connected panel into view before
  // waiting for its renderer or reveal rather than polling an offscreen canvas.
  await panel.scrollIntoViewIfNeeded();
  const series = panel.locator("[data-market-series]");
  const canvas = series.locator("canvas");
  await series.locator('canvas[data-renderer="typegpu-slug"]').waitFor();
  await h.page.waitForFunction(
    () => document.querySelector("[data-market-series]")?.dataset.renderer === "typegpu-slug",
  );
  assert.ok(received[0].candles.length > 0);
  assert.ok(["Gemini", "Coinbase Exchange"].includes(received[0].source));
  const drawCount = async () => Number(await canvas.getAttribute("data-draw-count"));
  await h.page.waitForFunction(
    () =>
      Number(document.querySelector("[data-market-series] canvas")?.dataset.lightStrength) > 0.1,
  );
  await panel.screenshot({
    path: await h.outputPath("market-reveal-light-band.png"),
  });
  await h.page.waitForTimeout(1500);
  const idle = await drawCount();
  await h.page.waitForTimeout(500);
  assert.equal(await drawCount(), idle, "settled GPU stops drawing");
  const control = series.getByRole("application");
  await control.focus();
  await control.press("ArrowRight");
  await h.page.waitForFunction(
    () => !!document.querySelector("[data-market-series]")?.dataset.selectedCandle,
  );
  await control.press("ArrowRight");
  await control.press("Enter");
  assert.match(await panel.locator("[data-market-inspection]").innerText(), /Open\s+\$/);
  const bounds = await control.boundingBox();
  assert.ok(bounds);
  await control.click({
    position: { x: bounds.width * 0.35, y: bounds.height * 0.4 },
  });
  const clicked = await series.getAttribute("data-selected-candle");
  await h.page.mouse.move(bounds.x + bounds.width * 0.7, bounds.y + bounds.height * 0.4);
  assert.notEqual(
    await series.getAttribute("data-selected-candle"),
    clicked,
    "pointer moves after click",
  );
  const hovered = await series.getAttribute("data-selected-candle");
  await control.press("ArrowLeft");
  assert.notEqual(
    await series.getAttribute("data-selected-candle"),
    hovered,
    "keyboard moves after click",
  );
  assert.match(await series.locator("[data-market-crosshair-value]").innerText(), /\$[\d,]+\.\d+/);
  await panel.screenshot({
    path: await h.outputPath("market-selection-rim.png"),
  });
  await control.press("Escape");
  assert.equal(await series.getAttribute("data-selected-candle"), "");
  await panel.getByRole("heading", { name: "Bitcoin", exact: true }).click();
  await h.page.mouse.move(0, 0);
  await panel.screenshot({
    path: await h.outputPath("market-live-desktop-dark.png"),
  });
  console.log(
    "Real public source loaded; TypeGPU/Slug draws, Koota keyboard inspection and idle sleep verified. Waiting for 60-second refresh.",
  );
  await h.page.waitForFunction(() => !!document.querySelector("[data-market-panel] time"), null, {
    timeout: 10000,
  });
  const first = received[0].receivedAt;
  const deadline = Date.now() + 70000;
  while (!received.some((snapshot) => snapshot.receivedAt !== first) && Date.now() < deadline)
    await h.page.waitForTimeout(1000);
  assert.ok(
    received.some((snapshot) => snapshot.receivedAt !== first),
    "a fresh real provider observation arrives on the 60-second cycle",
  );
  await h.page.waitForTimeout(1500);
  const settled = await drawCount();
  await h.page.waitForTimeout(500);
  assert.equal(await drawCount(), settled, "arrival animation settles");
  for (const [width, height, scheme, name] of [
    [820, 1180, "dark", "tablet-dark"],
    [390, 844, "light", "phone-light"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme: scheme });
    await panel.scrollIntoViewIfNeeded();
    await h.page.waitForTimeout(600);
    assert.ok(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "no horizontal overflow",
    );
    assert.ok(
      await panel.evaluate((root) => {
        const bounds = root.getBoundingClientRect();
        return [...root.querySelectorAll("button")].every((button) => {
          const rect = button.getBoundingClientRect();
          return rect.left >= bounds.left && rect.right <= bounds.right;
        });
      }),
      "controls fit their card, not merely the document",
    );
    await panel.screenshot({
      path: await h.outputPath(`market-live-${name}.png`),
    });
  }
  assert.equal(
    await panel.getByRole("button", { name: "Pause market updates", exact: true }).count(),
    0,
  );
  assert.equal(await panel.getByText("60-second updates", { exact: true }).count(), 0);
  await h.page.emulateMedia({ reducedMotion: "reduce" });
  await h.page.waitForTimeout(500);
  const pausedDraws = await drawCount();
  await h.page.waitForTimeout(500);
  assert.equal(await drawCount(), pausedDraws);
  await h.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await h.page.waitForTimeout(200);
  const hiddenDraws = await drawCount();
  await h.page.waitForTimeout(500);
  assert.equal(await drawCount(), hiddenDraws, "offscreen surface sleeps");
  // Exercise the same connected chart with WebGPU explicitly unavailable.
  // This is browser fallback coverage, not native-device GPU evidence.
  await h.page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", { configurable: true, value: undefined });
  });
  await h.page.reload();
  await panel.scrollIntoViewIfNeeded();
  await series.locator('svg[data-webgpu-fallback="unavailable"]').waitFor();
  for (const width of [1180, 820, 390]) {
    await h.page.setViewportSize({ width, height: 900 });
    await panel.scrollIntoViewIfNeeded();
    await control.focus();
    await control.press("ArrowRight");
    const marker = series.locator("[data-market-fallback-marker]");
    await marker.waitFor();
    const markerBounds = await marker.boundingBox();
    assert.ok(markerBounds);
    assert.equal(markerBounds.width, 8, "fallback marker keeps its CSS-pixel width");
    assert.equal(markerBounds.height, 8, "fallback marker stays circular");
    assert.ok(
      await series
        .locator("svg line")
        .evaluateAll(
          (lines) =>
            lines.length > 0 &&
            lines.every(
              (line) =>
                line.getAttribute("vector-effect") === "non-scaling-stroke" &&
                ["1", "2", "6"].includes(line.getAttribute("stroke-width")),
            ),
        ),
      "fallback strokes use screen-space widths",
    );
    await panel.screenshot({ path: await h.outputPath(`market-fallback-${width}.png`) });
    await control.press("Escape");
    assert.equal(await marker.count(), 0, "clearing inspection removes the fallback marker");
  }
  h.assertNoErrors();
  console.log(
    JSON.stringify({
      source: received.at(-1).source,
      candles: received.at(-1).candles.length,
      initialReceivedAt: first,
      updatedReceivedAt: received.at(-1).receivedAt,
      renderer: "typegpu-slug",
      idleDraws: idle,
      afterUpdateDraws: settled,
      viewports: [1180, 820, 390],
    }),
  );
} finally {
  await h.close();
}
