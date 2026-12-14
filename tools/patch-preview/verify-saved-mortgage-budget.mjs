import assert from "node:assert/strict";
import { chooseSelect, openDisclosure } from "./form-controls.mjs";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

// This journey creates or reuses its own synthetic mortgage rule in the
// disposable authenticated fixture, preserving other allocations.
const h = await openHarness({ colorScheme: "dark" });
h.page.setDefaultTimeout(20_000);
const run = crypto.randomUUID().slice(0, 8);
const label = `Synthetic saved mortgage ${run}`;
const amount = "1250.00";
const strategyBodies = [];
const mortgageBodies = [];

function findObject(value, predicate) {
  if (value && typeof value === "object") {
    if (predicate(value)) return value;
    for (const child of Object.values(value)) {
      const found = findObject(child, predicate);
      if (found) return found;
    }
  }
  return null;
}

async function waitForEvidence(collection, predicate) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const found = findObject(collection.at(-1), predicate);
    if (found) return found;
    await h.page.waitForTimeout(100);
  }
  return null;
}

async function waitForNewEvidence(collection, start, predicate) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    for (const candidate of collection.slice(start).reverse()) {
      const found = findObject(candidate, predicate);
      if (found) return found;
    }
    await h.page.waitForTimeout(100);
  }
  return null;
}

async function comparisonOutcomes(locator) {
  const values = await locator
    .locator("[data-payoff-outcome]")
    .evaluateAll((elements) =>
      elements
        .filter((element) => element.dataset.payoffOutcome !== "scheduled")
        .map((element) => [element.dataset.payoffOutcome, element.dataset.payoffValue]),
    );
  assert.equal(values.length, 2, "Both surfaces expose the same planned payoff and savings.");
  return JSON.stringify(values);
}

async function fillDateInRow(row, value) {
  const [year, month, day] = value.split("-");
  const group = row.getByRole("group", { name: "Starts", exact: true });
  for (const [part, text] of [
    ["month", month],
    ["day", day],
    ["year", year],
  ]) {
    await group.getByRole("spinbutton", { name: new RegExp(`^${part}`, "i") }).fill(text);
  }
  await group.getByRole("spinbutton", { name: /^year/i }).press("Tab");
}

async function openSavedPolicy(budgetPage) {
  const saved = budgetPage.getByLabel("Saved budget allocations", { exact: true });
  await openDisclosure(saved, "Allocation details");
  await saved.getByRole("table", { name: "Saved allocation policy", exact: true }).waitFor();
}

async function addSavedRule() {
  await h.visit("/budget");
  const budget = h.page;
  if ((await h.page.getByText(label, { exact: true }).count()) > 0) return;
  await budget.getByRole("button", { name: "Edit budget", exact: true }).click();
  const existing = findObject(
    strategyBodies.slice().reverse(),
    (value) =>
      value.snapshot?.allocations?.some((rule) =>
        rule.label.startsWith("Synthetic saved mortgage "),
      ) && value.catalog,
  );
  const savedRule = existing?.snapshot.allocations.find((rule) =>
    rule.label.startsWith("Synthetic saved mortgage "),
  );
  const savedTarget =
    savedRule &&
    existing.catalog.targets.find(
      (target) => target.kind === savedRule.target.kind && target.id === savedRule.target.id,
    );
  if (savedTarget)
    await budget.getByRole("button", { name: `Edit ${savedTarget.label}`, exact: true }).click();
  let row;
  for (const candidate of await budget.locator("[data-budget-row]").all()) {
    const existingLabel = await candidate
      .getByLabel("Allocation name", { exact: true })
      .inputValue();
    if (existingLabel.startsWith("Synthetic saved mortgage ")) {
      row = candidate;
      break;
    }
  }
  if (!row) {
    await budget.getByRole("button", { name: "Add allocation", exact: true }).click();
    row = budget.locator("[data-budget-row]").last();
  }
  await openDisclosure(row, "More allocation settings");
  const destinationControls = await row.getByLabel("Destination", { exact: true }).all();
  let destination = null;
  for (const control of destinationControls) {
    if ((await control.evaluate((element) => element.tagName)) === "SELECT") {
      destination = control;
      break;
    }
  }
  assert.ok(destination, "The budget destination select must be available.");
  const targetId = await destination
    .locator("option")
    .evaluateAll(
      (options) =>
        options.find((option) => option.value.startsWith("mortgage-principal:"))?.value ?? null,
    );
  assert.ok(targetId, "The saved budget must expose a linked mortgage target.");
  await row.getByRole("button", { name: /(?:^| )Destination$/ }).click();
  await h.page.locator(`[role="option"][data-key="${targetId}"]`).click();
  await row.getByLabel("Allocation name", { exact: true }).fill(label);
  await row.getByRole("textbox", { name: /^Amount/ }).fill(amount);
  await fillDateInRow(row, "2026-10-01");
  await chooseSelect(row, "Schedule", "Per paycheck");
  await chooseSelect(row, "Income source", /.+/);
  await budget.getByRole("button", { name: "Save budget", exact: true }).click();
  await budget.getByRole("status").filter({ hasText: "Budget saved." }).waitFor();
  await budget.getByLabel("Saved budget allocations", { exact: true }).waitFor();
  await openSavedPolicy(budget);
}

try {
  const ownerCookie = process.env.YACHT_TEST_OWNER_COOKIE;
  assert.ok(ownerCookie, "Synthetic owner cookie is required.");
  h.page.on("response", async (response) => {
    const url = response.url();
    if (!url.includes("/api/household-strategy") && !url.includes("/api/mortgages")) return;
    try {
      const body = await response.text();
      const parsed = JSON.parse(body);
      if (url.includes("/api/household-strategy")) strategyBodies.push(parsed);
      else mortgageBodies.push(parsed);
    } catch {
      // Redirects, prefetches, and aborted reads do not provide evidence.
    }
  });
  await setAccessCookie(h.page, h.url, ownerCookie);
  await h.visit("/plan");
  await h.page.getByRole("region", { name: "Mortgage freedom", exact: true }).waitFor();
  const session = await h.page.evaluate(() =>
    fetch("/api/session", { cache: "no-store" }).then((r) => r.json()),
  );
  assert.equal(
    session.householdId,
    "synthetic-household",
    "Only the isolated synthetic fixture may be modified.",
  );
  await h.page.locator('main[data-theme="dark"]').waitFor();
  await addSavedRule();
  await h.settleVisuals();
  const strategyEvidence = await waitForEvidence(
    strategyBodies,
    (value) => value.snapshot && Array.isArray(value.snapshot.allocations),
  );
  assert.ok(strategyEvidence, "The saved strategy response must include its allocation snapshot.");
  const strategyRevision = strategyEvidence.snapshot.revision;
  assert.ok(Number.isSafeInteger(strategyRevision) && strategyRevision > 0);
  assert.ok(
    strategyEvidence.snapshot.allocations.some((rule) => rule.label === label),
    "The saved strategy response must contain the synthetic mortgage rule.",
  );

  const budgetTextBefore = await h.page
    .getByLabel("Saved budget allocations", { exact: true })
    .innerText();
  await h.visit("/plan");
  const planMortgage = h.page.getByRole("region", { name: "Mortgage freedom", exact: true });
  const outcomes = planMortgage.getByLabel("Payoff outcomes");
  await outcomes.waitFor();
  await planMortgage.getByRole("link", { name: "Mortgage details", exact: true }).waitFor();
  assert.equal(await planMortgage.getByText("Payment schedule", { exact: true }).count(), 0);
  assert.equal(await planMortgage.getByText("View comparison data", { exact: true }).count(), 0);
  assert.equal(
    await planMortgage.getByText("Try a different payment amount", { exact: true }).count(),
    0,
  );
  assert.equal(
    await planMortgage.getByRole("textbox", { name: "Monthly extra principal (what-if)" }).count(),
    0,
  );
  const savedOutcome = await comparisonOutcomes(outcomes);
  assert.notEqual(savedOutcome.length, 0);
  const savedMortgageEvidence = await waitForEvidence(
    mortgageBodies,
    (value) => value.projectionMode === "saved-strategy",
  );
  assert.ok(
    savedMortgageEvidence,
    "Mortgage response must identify saved-strategy projection mode.",
  );
  assert.equal(savedMortgageEvidence.strategyRevision, strategyRevision);
  assert.ok(savedMortgageEvidence.comparison?.baseline?.rows?.length > 0);
  assert.ok(savedMortgageEvidence.comparison?.accelerated?.rows?.length > 0);
  assert.match(savedMortgageEvidence.comparison.baseline.rows[0].paymentOn, /^\d{4}-\d\d-\d\d$/);
  const savedRule = strategyEvidence.snapshot.allocations.find((rule) => rule.label === label);
  const applied = savedMortgageEvidence.comparison.accelerated.rows
    .flatMap((row) => row.appliedExtraPrincipalEvents ?? [])
    .filter((event) => event.allocationId === savedRule.id);
  assert.ok(applied.length > 0, "Saved paycheck events must affect the projection.");
  assert.ok(applied.some((event) => event.amount.minor === "125000"));

  await h.visit("/mortgages");
  const mortgage = h.page.getByRole("region", { name: "Payoff comparison", exact: true }).first();
  const directOutcomes = mortgage.getByLabel("Payoff outcomes");
  await directOutcomes.waitFor();
  const directSavedOutcome = await comparisonOutcomes(directOutcomes);
  assert.equal(
    directSavedOutcome,
    savedOutcome,
    "Mortgage details must use the saved Plan projection.",
  );
  await mortgage.getByRole("textbox", { name: "Monthly extra principal (what-if)" }).fill("100");
  await mortgage.getByRole("button", { name: "Compare", exact: true }).click();
  await mortgage.getByText("What-if monthly payment", { exact: true }).waitFor();
  const whatIfOutcome = await comparisonOutcomes(directOutcomes);
  assert.notEqual(whatIfOutcome, savedOutcome);
  const mortgageResponseCount = mortgageBodies.length;
  await mortgage.getByRole("button", { name: "Return to saved budget", exact: true }).click();
  const returnedProjection = await waitForNewEvidence(
    mortgageBodies,
    mortgageResponseCount,
    (value) => value.projectionMode === "saved-strategy",
  );
  assert.ok(
    returnedProjection,
    "Returning from what-if must reload the saved mortgage projection.",
  );
  assert.equal(await comparisonOutcomes(directOutcomes), savedOutcome);
  const strategyResponseCount = strategyBodies.length;
  await h.visit("/budget");
  await h.page.getByLabel("Saved budget allocations", { exact: true }).waitFor();
  await openSavedPolicy(h.page);
  const strategyAfterWhatIf = await waitForNewEvidence(
    strategyBodies,
    strategyResponseCount,
    (value) => value.snapshot && Array.isArray(value.snapshot.allocations),
  );
  assert.ok(strategyAfterWhatIf, "A fresh strategy read is required after what-if comparison.");
  assert.equal(strategyAfterWhatIf.snapshot.revision, strategyRevision);
  assert.deepEqual(strategyAfterWhatIf.snapshot, strategyEvidence.snapshot);

  await h.visit("/mortgages");
  await h.page.getByRole("region", { name: "Payoff comparison", exact: true }).waitFor();
  const paymentSchedule = mortgage.getByText("Payment schedule", { exact: true });
  await paymentSchedule.click();
  await mortgage.getByRole("button", { name: "Copy CSV", exact: true }).waitFor();
  await mortgage.getByRole("button", { name: "Export CSV", exact: true }).waitFor();

  await h.visit("/budget");
  await h.page.getByLabel("Saved budget allocations", { exact: true }).waitFor();
  await openSavedPolicy(h.page);
  await h.page.reload();
  await h.page.getByLabel("Saved budget allocations", { exact: true }).waitFor();
  await openSavedPolicy(h.page);
  assert.equal(
    await h.page.getByLabel("Saved budget allocations", { exact: true }).innerText(),
    budgetTextBefore,
  );
  await h.visit("/plan");
  await h.page.getByRole("region", { name: "Mortgage freedom", exact: true }).waitFor();
  for (const [width, colorScheme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await h.page.locator(`main[data-theme="${colorScheme}"]`).waitFor();
    await h.settleVisuals();
    await h.page.screenshot({
      path: await h.outputPath(`saved-mortgage-plan-${width}.png`),
      fullPage: true,
      animations: "disabled",
    });
    if (width === 1180 || width === 390) {
      await h.page.getByRole("region", { name: "Mortgage freedom", exact: true }).screenshot({
        path: await h.outputPath(`saved-mortgage-freedom-${width}.png`),
        animations: "disabled",
      });
    }
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  h.assertNoErrors();
  console.log(
    "Saved mortgage budget: persisted strategy rule, saved projection, what-if return, direct mortgage parity, CSV controls, reload, and responsive fit passed.",
  );
} catch (error) {
  console.error("Synthetic route failure:", await h.page.getByRole("alert").allTextContents());
  await h.page.screenshot({
    path: await h.outputPath("saved-mortgage-route-failure.png"),
    fullPage: true,
  });
  throw error;
} finally {
  await h.close();
}
