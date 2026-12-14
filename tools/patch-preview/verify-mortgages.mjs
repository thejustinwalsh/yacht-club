import { verifyMortgageScenarios } from "./mortgage-scenario-checks.mjs";
import { verifyStatementContinuation } from "./mortgage-statement-continuation.mjs";
import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { fillCalendarDate, chooseSelect } from "./form-controls.mjs";

const h = await openHarness({ colorScheme: "dark" });
h.page.setDefaultTimeout(20000);
const run = crypto.randomUUID().slice(0, 8);
const accountName = `Mortgage account ${run}`;
const billName = `Mortgage bill ${run}`;
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  if (process.env.YACHT_STATEMENT_CONTINUATION_ONLY === "1") {
    await verifyStatementContinuation(h);
  } else if (process.env.YACHT_SCENARIO_ONLY === "1") {
    await verifyMortgageScenarios(h);
  } else {
    // This test uses the dedicated synthetic household; replace its test bills
    // through the actual setup UI, preserving the already configured income.
    await h.visit("/setup");
    for (let step = 0; step < 3; step++)
      await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("group", { name: "Protect what is due" }).waitFor();
    const enable = h.page.getByRole("button", { name: "Add commitments", exact: true });
    if (await enable.isVisible()) await enable.click();
    while (await h.page.getByRole("button", { name: "Remove", exact: true }).count()) {
      await h.page.getByRole("button", { name: "Remove", exact: true }).first().click();
    }
    await h.page.getByLabel("I have no commitments to add right now").uncheck();
    await h.page.getByRole("button", { name: "Add commitment", exact: true }).click();
    await h.page.getByRole("textbox", { name: "Name", exact: true }).fill(billName);
    await h.page.getByRole("textbox", { name: /^Amount/ }).fill("650");
    await fillCalendarDate(h.page, "Next unpaid due date", "2026-10-01");
    await chooseSelect(h.page, "Frequency", "Monthly");
    await h.page.getByLabel("Monthly day", { exact: true }).selectOption("1");
    await h.page.getByRole("button", { name: "Add commitment", exact: true }).click();
    await h.page
      .getByRole("textbox", { name: "Name", exact: true })
      .last()
      .fill(`${billName} secondary`);
    await h.page
      .getByRole("textbox", { name: /^Amount/ })
      .last()
      .fill("650");
    const secondDate = h.page
      .getByRole("group", { name: "Next unpaid due date", exact: true })
      .last();
    for (const [part, value] of [
      ["month", "10"],
      ["day", "01"],
      ["year", "2026"],
    ])
      await secondDate.getByRole("spinbutton", { name: new RegExp(`^${part}`, "i") }).fill(value);
    await secondDate.getByRole("spinbutton", { name: /^year/i }).press("Tab");
    await h.page
      .getByRole("button", { name: /Frequency/ })
      .last()
      .click();
    await h.page.getByRole("option", { name: "Monthly", exact: true }).click();
    await h.page.getByLabel("Monthly day", { exact: true }).last().selectOption("1");

    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("button", { name: "Save setup", exact: true }).click();
    await h.page.getByText("Setup saved.", { exact: true }).waitFor();
    await h.page.getByRole("button", { name: "Complete setup", exact: true }).click();
    await h.page.waitForURL("**/plan");

    // Navigation prefetch must validate its network response before publishing a
    // fresh timestamp; exercise the real pointer path before opening Mortgage.
    const mortgageNav = h.page.getByRole("link", { name: "Mortgage", exact: true });
    await mortgageNav.hover();
    await h.page.waitForTimeout(250);
    await mortgageNav.click();
    await h.page.getByRole("heading", { name: "Mortgage", exact: true }).waitFor();

    await h.visit("/accounts");
    await h.page.getByRole("button", { name: "Add account", exact: true }).click();
    await h.page.getByLabel("Account name").fill(accountName);
    await chooseSelect(h.page, "Account kind", "credit");
    await h.page.getByLabel("Currency", { exact: false }).fill("USD");
    await h.page.getByRole("button", { name: "Save account", exact: true }).click();
    await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });

    await h.page.getByRole("button", { name: "Add account", exact: true }).click();
    await h.page.getByLabel("Account name").fill(`${accountName} secondary`);
    await chooseSelect(h.page, "Account kind", "credit");
    await h.page.getByLabel("Currency", { exact: false }).fill("USD");
    await h.page.getByRole("button", { name: "Save account", exact: true }).click();
    await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
    await h.visit("/mortgages");
    await h.page.getByRole("button", { name: "Add statement", exact: true }).click();
    await chooseSelect(h.page, "Account", accountName);
    await chooseSelect(h.page, "Monthly budget bill", billName);
    await h.page.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).fill("50000");
    await fillCalendarDate(h.page, "Statement date", "2026-09-29");
    await fillCalendarDate(h.page, "Next payment date", "2026-10-01");
    await h.page.getByLabel("Note interest rate", { exact: false }).fill("6.125");
    await h.page.getByLabel("Principal & interest", { exact: false }).fill("500");
    await h.page.getByLabel("Escrow", { exact: false }).fill("150");
    await h.page.getByLabel("Mortgage insurance", { exact: false }).fill("");
    await h.page.getByLabel("Other charges", { exact: false }).fill("0");
    await h.page.getByLabel("Total payment", { exact: false }).fill("650");
    await h.page.getByLabel("Source", { exact: false }).fill(`Synthetic mortgage statement ${run}`);
    for (const width of [1180, 820, 390]) {
      await h.page.setViewportSize({ width, height: 900 });
      await h.page.screenshot({
        path: await h.outputPath(`mortgage-editor-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    }
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save statement", exact: true })
      .waitFor({ state: "detached" });
    await h.page.getByText(`Synthetic mortgage statement ${run}`, { exact: true }).waitFor();
    await h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` })
      .getByRole("button", { name: "Edit statement", exact: true })
      .click();
    assert.equal(await h.page.getByLabel("Mortgage insurance", { exact: false }).inputValue(), "");
    await h.page.getByLabel("Mortgage insurance", { exact: false }).fill("0");
    await h.page.getByLabel("Escrow", { exact: false }).fill("200");
    await h.page.getByLabel("Total payment", { exact: false }).fill("650");
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    // A complete component breakdown must agree with its independently entered total.
    await h.page.getByRole("alert").waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Save statement", exact: true }).isVisible(),
      true,
    );
    await h.page.getByLabel("Total payment", { exact: false }).fill("700");
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save statement", exact: true })
      .waitFor({ state: "detached" });
    await h.page.reload();
    await h.page.getByText(`Synthetic mortgage statement ${run}`, { exact: true }).waitFor();
    assert.match(await h.page.locator("main").innerText(), /mismatch|differs/i);
    await h.page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await h.page.screenshot({
      path: await h.outputPath("mortgage-mismatch-light-390.png"),
      fullPage: true,
      animations: "disabled",
    });
    const savedCard = h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` });
    await savedCard.getByRole("button", { name: "Add loan terms", exact: true }).click();
    await chooseSelect(h.page, "Rate type", "Fixed");
    await chooseSelect(h.page, "Repayment", "Fully amortizing");
    await chooseSelect(h.page, "Payment frequency", "Monthly");
    await chooseSelect(h.page, "Interest calculation", "Monthly note rate");
    await chooseSelect(h.page, "Loan status", "Current");
    await h.page.getByLabel("Original principal", { exact: false }).fill("60000");
    await h.page.getByLabel("Original term (months)", { exact: false }).fill("180");
    await fillCalendarDate(h.page, "First payment", "2024-10-01");
    await h.page.getByLabel("Note interest rate", { exact: false }).fill("6.125");
    await h.page.getByLabel("Monthly principal & interest", { exact: false }).fill("500");
    await chooseSelect(h.page, "Application", "Principal only");
    // Penalty remains explicitly unknown; this cannot authorize a savings claim.
    await fillCalendarDate(h.page, "Effective date", "2026-09-29");
    await h.page.getByLabel("Source", { exact: false }).fill(`Synthetic loan agreement ${run}`);
    for (const width of [1180, 820, 390]) {
      await h.page.setViewportSize({ width, height: 900 });
      await h.page.screenshot({
        path: await h.outputPath(`mortgage-terms-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    }
    await h.page.getByRole("button", { name: "Save terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save terms", exact: true })
      .waitFor({ state: "detached" });
    await h.page.reload();
    await h.page.getByText(`Synthetic loan agreement ${run}`, { exact: true }).waitFor();
    await savedCard.locator("summary").filter({ hasText: "Payoff comparison unavailable" }).click();
    await savedCard
      .getByText("Check whether the loan has a prepayment penalty.", { exact: true })
      .waitFor();
    await savedCard.screenshot({
      path: await h.outputPath("mortgage-eligibility-light-390.png"),
      animations: "disabled",
    });
    await h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` })
      .getByRole("button", { name: "Edit loan terms", exact: true })
      .click();
    await h.page
      .getByRole("button", { name: /Prepayment penalty/ })
      .filter({ hasText: "Unknown" })
      .waitFor();
    await h.page.getByLabel("Source", { exact: false }).fill(`Revised loan agreement ${run}`);
    await h.page.getByRole("button", { name: "Save terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save terms", exact: true })
      .waitFor({ state: "detached" });
    await h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` })
      .getByRole("button", { name: "Edit statement", exact: true })
      .click();
    await h.page.getByLabel("Other charges", { exact: false }).fill("1");
    await h.page.getByLabel("Total payment", { exact: false }).fill("701");
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save statement", exact: true })
      .waitFor({ state: "detached" });
    await h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` })
      .getByText("Review terms against this statement", { exact: true })
      .waitFor();
    await h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` })
      .getByRole("button", { name: "Edit loan terms", exact: true })
      .click();
    await h.page.getByRole("group", { name: "Review statement link", exact: true }).waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Save terms", exact: true }).isDisabled(),
      true,
    );
    await h.page
      .getByRole("button", { name: "Use current statement after review", exact: true })
      .waitFor();
    await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
    // Add another observation for this mortgage, preserving its account and bill.
    // The focused continuation mode additionally checks immutable SQLite history.
    await h.page.getByRole("button", { name: "Add statement", exact: true }).click();
    for (const label of ["Account", "Monthly budget bill"])
      for (const control of await h.page.getByLabel(label, { exact: true }).all())
        if (await control.isVisible()) assert.ok(await control.isDisabled());
    assert.equal(
      await h.page.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).inputValue(),
      "",
    );
    await h.page.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).fill("51000");
    await fillCalendarDate(h.page, "Statement date", "2026-09-29");
    await fillCalendarDate(h.page, "Next payment date", "2026-10-01");
    await h.page.getByLabel("Note interest rate", { exact: false }).fill("6.125");
    await h.page.getByLabel("Principal & interest", { exact: false }).fill("500");
    await h.page.getByLabel("Escrow", { exact: false }).fill("150");
    await h.page.getByLabel("Mortgage insurance", { exact: false }).fill("0");
    await h.page.getByLabel("Other charges", { exact: false }).fill("0");
    await h.page.getByLabel("Total payment", { exact: false }).fill("650");
    await h.page.getByLabel("Source", { exact: false }).fill(`Synthetic mortgage statement ${run}`);
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save statement", exact: true })
      .waitFor({ state: "detached" });
    await h.page.reload();
    await h.page.locator("summary").filter({ hasText: "Statement details" }).click();
    await h.page.getByText(`Synthetic mortgage statement ${run}`, { exact: true }).waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Edit statement", exact: true }).count(),
      1,
    );
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await h.visit("/mortgages");
    await h.page.getByText(`Synthetic mortgage statement ${run}`, { exact: true }).waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Add statement", exact: true }).isDisabled(),
      true,
    );
    for (const button of await h.page
      .getByRole("button", { name: "Edit statement", exact: true })
      .all())
      assert.equal(await button.isDisabled(), true);
    await h.page.getByText(`Revised loan agreement ${run}`, { exact: true }).waitFor();
    const readerCard = h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` });
    await readerCard
      .locator("summary")
      .filter({ hasText: "Payoff comparison unavailable" })
      .click();
    await readerCard
      .getByText("Review the loan terms against the current statement.", { exact: true })
      .waitFor();
    for (const button of await h.page
      .getByRole("button", { name: /^(Add|Edit) loan terms$/ })
      .all())
      assert.equal(await button.isDisabled(), true);
    await h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` })
      .getByRole("button", { name: "View loan terms", exact: true })
      .click();
    await h.page.getByRole("group", { name: "Review statement link", exact: true }).waitFor();
    assert.equal(
      await h.page
        .getByRole("button", { name: "Use current statement after review", exact: true })
        .count(),
      0,
    );
    assert.equal(
      await h.page.getByLabel("Original principal", { exact: false }).inputValue(),
      "60000.00",
    );
    assert.equal(
      await h.page.getByRole("button", { name: "Save terms", exact: true }).isDisabled(),
      true,
    );
    await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save terms", exact: true })
      .waitFor({ state: "detached" });
    // Reconcile an independent, exact zero-rate schedule through the real editors.
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
    await h.visit("/mortgages");
    const scheduleCard = h.page
      .locator("article")
      .filter({ hasText: `Synthetic mortgage statement ${run}` });
    await scheduleCard.getByRole("button", { name: "Edit statement", exact: true }).click();
    await h.page.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).fill("1500");
    await h.page.getByLabel("Note interest rate", { exact: false }).fill("0");
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save statement", exact: true })
      .waitFor({ state: "detached" });
    await scheduleCard.getByRole("button", { name: "Edit loan terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Use current statement after review", exact: true })
      .click();
    await h.page.getByLabel("Original principal", { exact: false }).fill("6000");
    await h.page.getByLabel("Original term (months)", { exact: false }).fill("12");
    await fillCalendarDate(h.page, "First payment", "2026-01-01");
    await h.page.getByLabel("Note interest rate", { exact: false }).fill("0");
    await chooseSelect(h.page, "Prepayment penalty", "None");
    await h.page.getByRole("button", { name: "Save terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save terms", exact: true })
      .waitFor({ state: "detached" });
    await scheduleCard.getByText("Matches contractual schedule", { exact: true }).waitFor();
    await h.page.reload();
    await scheduleCard.getByText("Matches contractual schedule", { exact: true }).waitFor();
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await h.visit("/mortgages");
    await scheduleCard
      .getByLabel("Monthly extra principal (what-if)", { exact: false })
      .fill("500");
    await scheduleCard.getByRole("button", { name: "Compare", exact: true }).click();
    await scheduleCard.getByText("Proposed", { exact: true }).waitFor();
    await scheduleCard.getByText("2026-11-01", { exact: true }).waitFor();
    const payoffChart = scheduleCard.locator("[data-payoff-chart]");
    await payoffChart.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(
      () =>
        document.querySelector("[data-payoff-chart]")?.getAttribute("data-renderer") ===
        "typegpu-slug",
    );
    const payoffCanvas = payoffChart.locator("canvas");
    await scheduleCard.getByRole("button", { name: "With extra principal", exact: true }).click();
    assert.equal(
      await scheduleCard
        .getByRole("button", { name: "With extra principal", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await scheduleCard
      .getByRole("button", { name: "With extra principal", exact: true })
      .press("Escape");
    for (const width of [1180, 820, 390]) {
      await h.page.setViewportSize({ width, height: 900 });
      await payoffChart.scrollIntoViewIfNeeded();
      await scheduleCard.screenshot({
        path: await h.outputPath(`mortgage-payoff-${width}.png`),
        animations: "disabled",
      });
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    }
    await h.page.waitForTimeout(300);
    const settledDraws = await payoffCanvas.getAttribute("data-draw-count");
    await h.page.waitForTimeout(300);
    assert.equal(await payoffCanvas.getAttribute("data-draw-count"), settledDraws);
    await scheduleCard.locator("summary").filter({ hasText: "Payment schedule" }).click();
    await scheduleCard.getByRole("table").waitFor();
    assert.equal(await scheduleCard.getByRole("table").locator("tbody tr").count(), 2);
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
    await h.visit("/mortgages");
    await scheduleCard.getByRole("button", { name: "Edit statement", exact: true }).click();
    await h.page.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).fill("1400");
    await h.page.getByRole("button", { name: "Save statement", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save statement", exact: true })
      .waitFor({ state: "detached" });
    await scheduleCard.getByRole("button", { name: "Edit loan terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Use current statement after review", exact: true })
      .click();
    await h.page.getByRole("button", { name: "Save terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save terms", exact: true })
      .waitFor({ state: "detached" });
    await scheduleCard.getByText("Balance differs from schedule", { exact: true }).waitFor();
    await scheduleCard.getByText("−USD 100.00", { exact: true }).waitFor();
    await scheduleCard.screenshot({
      path: await h.outputPath("mortgage-reconciliation-light-390.png"),
      animations: "disabled",
    });
    // Expired Access must clear the session-backed client instead of leaving the
    // prior household record visible while the periodic check is rejected.
    await h.expectRejectedRequests(async () => {
      await h.page.context().clearCookies();
      await h.visit("/mortgages");
      await h.page.getByRole("group", { name: "Let’s reconnect" }).waitFor();
    }, [{ path: "/api/session", status: 401 }]);
    assert.equal(
      await h.page.getByText(`Synthetic mortgage statement ${run}`, { exact: true }).count(),
      0,
    );
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
    await h.page.reload();
    await h.page.getByText(`Synthetic mortgage statement ${run}`, { exact: true }).waitFor();
    h.assertNoErrors();
    console.log(
      "Mortgage UI: real account/bill links, statement save/revision, mismatch persistence, loan terms save/revision/stale linkage, responsive layouts and read-only controls passed.",
    );
  }
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("mortgage-failure.png"),
    fullPage: true,
    animations: "disabled",
  });
  throw error;
} finally {
  await h.close();
}
