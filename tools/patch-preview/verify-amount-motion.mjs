import assert from "node:assert/strict";
import { openHarness } from "./browser-harness.mjs";
const h = await openHarness();
try {
  await h.visit("/workshop");
  const card = h.page.locator("article").filter({
    has: h.page.getByRole("heading", { name: "Amount motion", exact: true }),
  });
  await card.scrollIntoViewIfNeeded();
  const visual = card.locator("[data-animated-number] [aria-hidden]");
  await h.page.waitForTimeout(650);
  const baselineBox = await visual.boundingBox();
  await card.getByRole("button", { name: "Increase amount" }).click();
  await h.page.waitForTimeout(150);
  const during = await visual.evaluate((el) => ({
    text: el.textContent,
    active: el.dataset.animating,
    filter: getComputedStyle(el).filter,
  }));
  const duringBox = await visual.boundingBox();
  assert.equal(during.active, "true");
  assert.notEqual(during.text, "$1,640.25");
  assert.ok(baselineBox && duringBox);
  assert.ok(Math.abs(duringBox.y - baselineBox.y) < 0.5);
  assert.ok(Math.abs(duringBox.height - baselineBox.height) < 0.5);
  await h.page.waitForTimeout(600);
  assert.equal(await visual.textContent(), "$1,640.25");
  assert.equal(await visual.getAttribute("data-animating"), "false");
  await card.getByRole("button", { name: "Decrease amount" }).click();
  await h.page.waitForTimeout(100);
  await card.getByRole("button", { name: "Decrease amount" }).click();
  await h.page.waitForTimeout(650);
  assert.equal(await visual.textContent(), "$1,158.75");
  await h.page.emulateMedia({ reducedMotion: "reduce" });
  await card.getByRole("button", { name: "Increase amount" }).click();
  assert.equal(await visual.textContent(), "$1,519.00");
  assert.equal(await visual.getAttribute("data-animating"), "false");
  await h.page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await card.screenshot({
    path: await h.outputPath("amount-motion-phone.png"),
  });
  h.assertNoErrors();
  console.log(
    JSON.stringify({
      during,
      settled: "exact",
      interrupted: "exact",
      reducedMotion: "immediate",
      phone: "no overflow",
    }),
  );
} finally {
  await h.close();
}
