import assert from "node:assert/strict";
import { setAccessCookie } from "./browser-harness.mjs";
import { fillCalendarDate, chooseSelect } from "./form-controls.mjs";

// Reused by the mortgage harness; requires its isolated synthetic scenario seed.
export async function verifyMortgageScenarios(h) {
  await h.visit("/mortgages");
  const region = h.page.getByRole("region", { name: "Investment coverage scenario" });
  await region.getByRole("button", { name: "New scenario", exact: true }).click();
  const name = `Mortgage bridge ${crypto.randomUUID().slice(0, 8)}`;
  await region.getByRole("textbox", { name: "Name", exact: false }).fill(name);
  await fillCalendarDate(h.page, "Ends", "2031-12-31");
  const search = region.getByRole("searchbox", { name: "Find an investment", exact: true });
  if (await search.count()) await search.fill("SCENARIO-FUND");
  await region.getByRole("checkbox", { name: /SCENARIO-FUND/ }).check();
  await region.getByRole("textbox", { name: /Selling fees/ }).fill("0");
  await region.getByRole("button", { name: "Add contribution", exact: true }).click();
  await region.getByRole("textbox", { name: /^Amount/ }).fill("5000");
  await region.getByRole("button", { name: "Save scenario", exact: true }).click();
  await region
    .getByRole("button", { name: "Save scenario", exact: true })
    .waitFor({ state: "detached" });
  const chart = region.locator("[data-mortgage-asset-chart]");
  await chart.waitFor();
  await chart.scrollIntoViewIfNeeded();
  await h.page.waitForFunction(
    () =>
      document.querySelector("[data-mortgage-asset-chart]")?.getAttribute("data-renderer") ===
      "typegpu-slug",
  );
  assert.equal(await region.getByText("Unknown", { exact: true }).count(), 0);
  await h.page.reload();
  await region.getByRole("button", { name: "Edit scenario", exact: true }).waitFor();
  if (
    (await region.getByLabel("Scenario", { exact: true }).count()) ||
    (await region.getByRole("button", { name: /Scenario/ }).count())
  ) {
    await chooseSelect(h.page, "Scenario", name);
  }
  await chart.waitFor();
  // Reload must reopen the persisted scenario; edits must retain the chosen lot and amount.
  await region.getByRole("button", { name: "Edit scenario", exact: true }).click();
  assert.equal(
    await region.getByRole("textbox", { name: "Name", exact: false }).inputValue(),
    name,
  );
  assert.equal(await region.getByRole("checkbox", { name: /SCENARIO-FUND/ }).isChecked(), true);
  assert.equal(await region.getByRole("textbox", { name: /^Amount/ }).inputValue(), "5000.00");
  await region.getByRole("button", { name: "Cancel", exact: true }).click();
  // Read-only verification uses the real permission surface. Select the exact
  // saved name because repeated scenario-only runs leave several revisions in
  // the household book, then restore the owner session before returning.
  const ownerCookie = process.env.YACHT_TEST_OWNER_COOKIE;
  const readerCookie = process.env.YACHT_TEST_READ_ONLY_COOKIE;
  assert.ok(ownerCookie && readerCookie, "Synthetic owner and reader cookies are required.");
  await setAccessCookie(h.page, h.url, readerCookie);
  try {
    await h.page.reload();
    await chart.waitFor();
    await region
      .getByRole("button", { name: "Edit scenario", exact: true })
      .waitFor({ state: "detached" });
    if (
      (await region.getByLabel("Scenario", { exact: true }).count()) ||
      (await region.getByRole("button", { name: /Scenario/ }).count())
    ) {
      await chooseSelect(h.page, "Scenario", name);
    }
    await chart.waitFor();
    assert.equal(await region.getByRole("heading", { name: name, exact: true }).count(), 1);
    await region
      .getByRole("button", { name: "New scenario", exact: true })
      .waitFor({ state: "detached" });
    assert.equal(
      await region.getByRole("button", { name: "Edit scenario", exact: true }).count(),
      0,
    );
    assert.equal(
      await region.getByRole("button", { name: "New scenario", exact: true }).count(),
      0,
    );
    assert.equal(
      await region.getByRole("button", { name: "Save scenario", exact: true }).count(),
      0,
    );
  } finally {
    await setAccessCookie(h.page, h.url, ownerCookie);
    await h.page.reload();
    await region.getByRole("button", { name: "Edit scenario", exact: true }).waitFor();
    if (
      (await region.getByLabel("Scenario", { exact: true }).count()) ||
      (await region.getByRole("button", { name: /Scenario/ }).count())
    ) {
      await chooseSelect(h.page, "Scenario", name);
    }
    await region.getByRole("button", { name: "Edit scenario", exact: true }).waitFor();
  }
  for (const [width, colorScheme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await chart.scrollIntoViewIfNeeded();
    await h.page.evaluate(() => document.fonts.ready);
    await region.screenshot({
      path: await h.outputPath(`mortgage-scenario-${width}.png`),
      animations: "disabled",
    });
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    const bounds = await chart.boundingBox();
    assert.ok(bounds && bounds.width > 180);
    await h.page.mouse.click(bounds.x + bounds.width * 0.6, bounds.y + bounds.height * 0.4);
    await region
      .getByRole("button", { name: "Clear selection", exact: true })
      .waitFor({ state: "visible" });
    await region.getByRole("button", { name: "Clear selection", exact: true }).click();
  }
  await verifyPlanMortgageScenario(h);
  h.assertNoErrors();
  console.log(
    "Saved mortgage scenario: lot selection, contribution, save/reload, TypeGPU interaction and responsive captures passed.",
  );
}

export async function verifyPlanMortgageScenario(h) {
  await h.visit("/plan");
  const region = h.page.getByRole("region", { name: "Mortgage freedom", exact: true });
  await region.waitFor();
  // A real mortgage is enough: no saved experiment selection or Compare click.
  const outcomes = region.getByLabel("Payoff outcomes");
  await outcomes.waitFor();
  assert.equal(await region.getByLabel("Scenario", { exact: true }).count(), 0);
  assert.equal(await region.getByText("Choose a saved scenario", { exact: true }).count(), 0);
  const before = await outcomes.innerText();
  await region.getByRole("textbox", { name: "Monthly extra principal (what-if)" }).fill("100");
  await region.getByRole("button", { name: "Compare", exact: true }).click();
  await h.page.waitForFunction(
    (prior) =>
      document
        .querySelector('[aria-label="Payoff outcomes"]')
        ?.textContent?.replace(/\s+/g, " ")
        .trim() !== prior,
    before.replace(/\s+/g, " ").trim(),
  );
  await outcomes.waitFor();
  assert.notEqual(await outcomes.innerText(), before);
  const chart = region.locator("[data-payoff-chart]");
  await chart.waitFor();
  await chart.scrollIntoViewIfNeeded();
  await h.page.waitForFunction(
    () =>
      document.querySelector("[data-payoff-chart]")?.getAttribute("data-renderer") ===
      "typegpu-slug",
  );
  for (const [width, colorScheme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await region.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    await region.screenshot({
      path: await h.outputPath(`plan-mortgage-${width}.png`),
      animations: "disabled",
    });
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  h.assertNoErrors();
}
