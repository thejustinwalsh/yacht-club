import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
const h = await openHarness({ viewport: { width: 1456, height: 853 }, colorScheme: "light" });
h.page.setDefaultTimeout(20000);
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    "synthetic-household",
  );
  const plot = h.page.locator("[data-chart-inspection]").first();
  const chart = h.page.locator("[data-payoff-chart]").first();
  const tip = chart.getByRole("tooltip");
  for (const width of [1456, 820, 390]) {
    await h.page.setViewportSize({ width, height: 853 });
    await plot.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await h.settleVisuals();
    const b = await plot.boundingBox();
    const points = await chart.locator("svg[data-webgpu-fallback] path").evaluateAll((paths) => {
      return [paths[0], paths[Math.floor(paths.length / 4)], paths[paths.length - 1]].map((p) => {
        const n = p
          .getAttribute("d")
          .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)
          .map(Number);
        return { x: (n[0] + 1) / 2, y: (1 - n[1]) / 2 };
      });
    });
    for (const p of points) {
      const px = b.x + p.x * b.width,
        py = b.y + p.y * b.height;
      await h.page.mouse.move(px, py);
      await tip.waitFor();
      const t = await tip.boundingBox();
      assert.ok(t.x >= b.x - 1 && t.x + t.width <= b.x + b.width + 1, "horizontal containment");
      assert.ok(t.y >= b.y - 1 && t.y + t.height <= b.y + b.height + 1, "vertical containment");
      const marker = await chart
        .locator("circle")
        .evaluate((e) => ({ x: +e.getAttribute("cx"), y: +e.getAttribute("cy") }));
      assert.ok(
        Math.hypot(marker.x - p.x * b.width, marker.y - p.y * b.height) <= 33,
        "sample within hover radius",
      );
      const leader = await chart
        .locator("line")
        .evaluate((e) => ({ x: +e.getAttribute("x1"), y: +e.getAttribute("y1") }));
      assert.deepEqual(leader, marker, "leader anchored to actual sample");
    }
    await h.page.screenshot({ path: await h.outputPath(`mortgage-line-inspection-${width}.png`) });
    await h.page.mouse.move(b.x + b.width * 0.1, b.y + b.height * 0.85);
    await tip.waitFor({ state: "hidden" });
  }
  await plot.focus();
  await plot.press("Home");
  await tip.waitFor();
  await plot.press("Escape");
  await tip.waitFor({ state: "hidden" });
  h.assertNoErrors();
  console.log(
    "PASS: sample anchored leader, 32px corridor, edges, desktop/tablet/phone and keyboard dismissal",
  );
} finally {
  await h.browser.close();
}
