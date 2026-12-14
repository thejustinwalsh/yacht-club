import assert from "node:assert/strict";
import { validateGeneratedSaleComparisonInput } from "../../packages/domain/src/generated-sale-comparison.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { fillCalendarDate, fillEntryTimestamp } from "./form-controls.mjs";

const householdId = "synthetic-household";
const h = await openHarness({ colorScheme: "dark", viewport: { width: 1180, height: 900 } });
h.page.setDefaultTimeout(25_000);

async function readCoverage() {
  return h.page.evaluate(async (household) => {
    const m = await import("/packages/data/src/saved-investment-coverage-client.ts");
    const c = m.createSavedInvestmentCoverageClient();
    const refs = await c.request(
      { investmentCoverage: { args: { householdId: household }, view: m.investmentCoverageView } },
      { mode: "network-only" },
    );
    return (await c.readView(m.investmentCoverageView, refs.investmentCoverage)).data;
  }, householdId);
}

async function readInvestments() {
  return h.page.evaluate(async (household) => {
    const m = await import("/packages/data/src/investment-client.ts");
    const c = m.createInvestmentClient();
    const refs = await c.request(
      { investments: { args: { householdId: household }, view: m.investmentsView } },
      { mode: "network-only" },
    );
    return (await c.readView(m.investmentsView, refs.investments)).data;
  }, householdId);
}

async function readGoals() {
  return h.page.evaluate(async (household) => {
    const m = await import("/packages/data/src/goal-policy-client.ts");
    const c = m.createGoalPolicyClient();
    const refs = await c.request(
      { goalPolicy: { args: { householdId: household }, view: m.goalPolicyView } },
      { mode: "network-only" },
    );
    return (await c.readView(m.goalPolicyView, refs.goalPolicy)).data;
  }, householdId);
}

async function listComparisons() {
  const response = await h.page.request.get(
    new URL("/api/investments/comparisons", h.url).toString(),
  );
  assert.equal(response.status(), 200);
  return (await response.json()).comparisons;
}

function comparableSnapshot(comparison) {
  return {
    evidence: comparison.evidence,
    result: comparison.result,
    input: comparison.input,
    calculationVersion: comparison.calculationVersion,
    recordedAt: comparison.recordedAt,
  };
}

async function appendQuote(price) {
  const add = h.page.getByRole("button", { name: "Add observed price", exact: true });
  try {
    await add.click();
  } catch (error) {
    await h.page.screenshot({
      path: await h.outputPath("generated-sale-integration-failure.png"),
      animations: "disabled",
    });
    console.error(
      "Synthetic investment page controls:",
      await h.page.getByRole("button").allTextContents(),
    );
    throw error;
  }
  await h.page.getByLabel("Unit price", { exact: false }).fill(price);
  await fillEntryTimestamp(h.page, new Date(Date.now() - 1000).toISOString());
  await h.page
    .getByRole("textbox", { name: "Source", exact: false })
    .fill("Synthetic generated-sale verification");
  await h.page.getByRole("button", { name: "Save observed quote", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save observed quote", exact: true })
    .waitFor({ state: "detached" });
}

function money(value) {
  const minor = BigInt(value.minor);
  return `${value.currency} ${(minor / 100n).toLocaleString("en-US")}.${String(minor % 100n).padStart(2, "0")}`;
}

function decimalQuantity(quantity) {
  const digits = quantity.atoms.padStart(quantity.scale + 1, "0");
  return quantity.scale === 0
    ? digits
    : `${digits.slice(0, -quantity.scale)}.${digits.slice(-quantity.scale)}`;
}

try {
  await h.page.addInitScript(() => localStorage.setItem("yacht-club.patch.muted", "true"));
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/investments");
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    householdId,
    "Use the authorized disposable synthetic household.",
  );

  const initialCoverage = await readCoverage();
  const savedPolicy = initialCoverage.snapshot?.investmentCoverage;
  assert.ok(savedPolicy, "The synthetic household must have an explicit saved coverage policy.");
  const fullLotSelection = savedPolicy.selections.find(
    (selection) => selection.quantity.kind === "full-lot",
  );
  assert.ok(
    fullLotSelection,
    "A full-lot saved policy selection is needed to distinguish aggregate coverage from one sale.",
  );
  const beforeInvestments = await readInvestments();
  const matchingLot = beforeInvestments.book.lots.find(
    (entry) => entry.lot.id === fullLotSelection.lotId,
  )?.lot;
  assert.ok(matchingLot, "The saved coverage holding must resolve to its recorded lot.");
  assert.ok(matchingLot.quantity.scale <= 16, "Synthetic lot permits an exact quarter quantity.");
  const saleQuantity = {
    atoms: String(BigInt(matchingLot.quantity.atoms) * 25n),
    scale: matchingLot.quantity.scale + 2,
  };
  const lotPath = `/investments?lot=${encodeURIComponent(matchingLot.id)}`;
  const genericGoal = initialCoverage.choices.goals.find((goal) => goal.id === savedPolicy.goalId);
  const originalGoalSnapshot = (await readGoals()).snapshot;
  const originalGoal = originalGoalSnapshot?.goals.find((goal) => goal.id === savedPolicy.goalId);
  const mortgage = initialCoverage.choices.mortgages.find(
    (item) => item.id === savedPolicy.mortgageId,
  );
  assert.ok(
    genericGoal && originalGoal && mortgage,
    "Saved policy references must resolve to an explicit goal and mortgage.",
  );
  const saleDate = new Date().toISOString().slice(0, 10);
  for (const selection of savedPolicy.selections) {
    const lot = beforeInvestments.book.lots.find((entry) => entry.lot.id === selection.lotId)?.lot;
    assert.ok(lot, "Every explicit saved coverage selection must resolve to a lot.");
    await h.visit(`/investments?lot=${encodeURIComponent(lot.id)}`);
    await h.page.getByRole("heading", { name: lot.assetId, exact: true }).waitFor();
    await appendQuote("500");
  }
  await h.visit(lotPath);
  await h.page.getByRole("heading", { name: matchingLot.assetId, exact: true }).waitFor();
  const beforeCoverage = await readCoverage();
  assert.equal(beforeCoverage.snapshot.revision, initialCoverage.snapshot.revision);
  assert.deepEqual(
    beforeCoverage.snapshot.investmentCoverage,
    initialCoverage.snapshot.investmentCoverage,
  );
  assert.equal(
    beforeCoverage.result.status,
    "estimated",
    "Fresh quote should make saved aggregate coverage available.",
  );
  const initialComparisons = await listComparisons();
  const startIds = new Set(initialComparisons.map((item) => item.id));

  const estimate = h.page.getByRole("group", { name: "After-tax sale estimate", exact: true });
  await fillCalendarDate(h.page, "Planned sale date", saleDate);
  await estimate.getByLabel("Estimated fees", { exact: false }).fill("0");
  const quantityInput = estimate.getByRole("textbox", { name: "Sale quantity", exact: true });
  const submitEstimate = estimate.getByRole("button", { name: "Estimate after tax", exact: true });
  await quantityInput.fill("0");
  await estimate.getByText("Sale quantity must be greater than zero.", { exact: true }).waitFor();
  assert.equal(await submitEstimate.isDisabled(), true);
  await quantityInput.fill(
    decimalQuantity({
      ...matchingLot.quantity,
      atoms: String(BigInt(matchingLot.quantity.atoms) + 1n),
    }),
  );
  assert.equal(
    await submitEstimate.isDisabled(),
    true,
    "Above-lot quantities are rejected locally.",
  );
  await estimate.getByRole("button", { name: "Whole lot", exact: true }).click();
  assert.equal(await submitEstimate.isDisabled(), false, "Recorded whole-lot preset is usable.");
  await quantityInput.fill(decimalQuantity(saleQuantity));
  const generatedResponse = h.page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/investments/comparisons") &&
      response.request().method() === "POST",
  );
  await estimate.getByRole("button", { name: "Estimate after tax", exact: true }).click();
  const response = await generatedResponse;
  validateGeneratedSaleComparisonInput({ ...response.request().postDataJSON(), householdId });
  if (!response.ok()) console.error("Synthetic comparison rejection:", await response.json());
  assert.equal(response.status(), 200);
  const generated = await response.json();
  if (!generated.result) {
    console.error(
      "SALE_COMPARISON_RESPONSE_SHAPE",
      JSON.stringify({
        keys: Object.keys(generated).sort(),
        status: generated.status ?? null,
        reason: generated.reason ?? null,
        error: generated.error ?? null,
        comparisonPresent: Boolean(generated.comparison),
        evidencePresent: Boolean(generated.evidence),
      }),
    );
  }
  assert.ok(
    generated.comparison?.id,
    "Owner generation must return a persisted immutable comparison.",
  );
  assert.equal(generated.comparison.input.ruleId, null, "Manual quantity has no rule dependency.");
  assert.equal(generated.comparison.input.expectedRuleRevision, null);
  assert.equal(generated.evidence.rule, null);
  assert.equal(
    BigInt(generated.comparison.input.saleQuantity.atoms) * 10n ** BigInt(saleQuantity.scale),
    BigInt(saleQuantity.atoms) * 10n ** BigInt(generated.comparison.input.saleQuantity.scale),
    "The exact entered fractional quantity is retained.",
  );
  assert.equal(generated.result.savedMortgageCoverage.status, "estimated");
  assert.equal(
    generated.evidence.savedMortgageCoverage.strategyRevision,
    beforeCoverage.snapshot.revision,
  );
  assert.equal(
    generated.evidence.goal.goals.find((goal) => goal.id === savedPolicy.goalId).target.minor,
    originalGoal.target.minor,
  );
  assert.notEqual(
    generated.evidence.goal.goals.find((goal) => goal.id === savedPolicy.goalId).target.minor,
    mortgage.principal.minor,
    "Fixture must distinguish the generic goal target from the linked statement principal.",
  );
  assert.equal(
    generated.evidence.savedMortgageCoverage.mortgage.principal.minor,
    mortgage.principal.minor,
  );
  assert.equal(generated.result.savedPolicyParticipation.status, "selected-lot");

  const selectedGoalButton = h.page
    .getByRole("group", { name: "Goal alternatives" })
    .getByRole("button", { name: new RegExp(genericGoal.label) });
  assert.equal(
    await selectedGoalButton.getAttribute("aria-pressed"),
    "true",
    "Saved policy goal defaults selected.",
  );
  const singleSale = generated.result.estimate.afterTaxProceeds;
  const aggregate = generated.result.savedMortgageCoverage.netProceeds;
  assert.ok(singleSale && aggregate);
  const aggregateCoverage = generated.result.savedMortgageCoverage.coverage;
  assert.ok(aggregateCoverage, "Estimated saved aggregate must retain its coverage allocation.");
  assert.notEqual(
    singleSale.minor,
    aggregate.minor,
    "Single-sale and all-selected-holdings totals must be distinct.",
  );
  assert.equal(
    generated.result.goalComparison.alternatives.find(
      (alternative) => alternative.id === savedPolicy.goalId,
    ).result.coverage.goalTarget.minor,
    mortgage.principal.minor,
    "Linked sale alternative must use the captured mortgage statement principal.",
  );
  const coverageRegion = h.page.getByRole("region", {
    name: "Saved mortgage coverage",
    exact: true,
  });
  await coverageRegion
    .getByText(
      "Saved coverage across all selected holdings, after tax and fees. Separate from this sale estimate.",
      { exact: true },
    )
    .waitFor();
  for (const [id, amount] of [
    ["goal", aggregateCoverage.allocatedToGoal],
    ["reserve", aggregateCoverage.allocatedToReserve],
  ]) {
    const stage = coverageRegion.locator(`[data-funding-stage="${id}"]`);
    await stage.waitFor();
    assert.ok((await stage.getAttribute("title")).includes(money(amount)));
  }
  await coverageRegion
    .getByText(money(aggregateCoverage.remainingGoalShortfall), { exact: true })
    .first()
    .waitFor();
  await h.page
    .getByRole("status", { name: "Sale comparison result", exact: true })
    .getByText(money(singleSale), { exact: true })
    .first()
    .waitFor();

  for (const [width, height] of [
    [1180, 900],
    [820, 1180],
    [390, 844],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme: width === 820 ? "light" : "dark" });
    const holding = h.page.getByRole("article", {
      name: `${matchingLot.assetId} holding decision`,
      exact: true,
    });
    const ladder = holding.locator("[data-price-ladder]");
    await ladder.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(() => {
      const canvas = document.querySelector("[data-price-ladder] canvas");
      return canvas?.dataset.renderer === "typegpu-slug" && Number(canvas.dataset.drawCount) > 0;
    });
    await h.settleVisuals();
    await holding.screenshot({
      path: await h.outputPath(`explicit-sale-holding-${width}.png`),
      animations: "disabled",
    });
    await estimate.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    const funding = estimate.locator("[data-goal-funding]").first();
    await funding.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(() => {
      const canvas = document.querySelector(
        '[aria-label="Compare toward"] [data-goal-funding] canvas',
      );
      return (
        Number(canvas?.dataset.drawCount) > 0 &&
        Number(canvas?.dataset.pathCount) > 0 &&
        !canvas?.dataset.rendererError
      );
    });
    await funding.screenshot({ path: await h.outputPath(`sale-goal-funding-${width}.png`) });
    // React Aria keeps a clipped native date input for form validation; inspect its visible segments.
    assert.ok(
      await estimate.evaluate((panel) => {
        const bounds = panel.getBoundingClientRect();
        return [...panel.querySelectorAll("input:not([type=date]), button, [role=spinbutton]")]
          .filter((control) => control.checkVisibility())
          .every((control) => {
            const rect = control.getBoundingClientRect();
            return (
              rect.width <= 1 ||
              rect.height <= 1 ||
              (rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1)
            );
          });
      }),
      "Sale controls must fit their panel, including narrow containers.",
    );
    await estimate.screenshot({
      path: await h.outputPath(`explicit-sale-comparison-${width}.png`),
      animations: "disabled",
    });
  }
  await h.page.setViewportSize({ width: 1180, height: 900 });

  const historicalBefore = comparableSnapshot(generated.comparison);
  await appendQuote("501");
  assert.equal(
    await estimate.getByRole("status", { name: "Sale comparison result", exact: true }).count(),
    0,
    "A quote update clears the current result; historical evidence remains below.",
  );
  const beforeReload = await listComparisons();
  const retainedBeforeReload = beforeReload.find((item) => item.id === generated.comparison.id);
  assert.ok(retainedBeforeReload);
  assert.deepEqual(
    comparableSnapshot(retainedBeforeReload),
    historicalBefore,
    "Source update must not rewrite comparison evidence.",
  );
  await h.page.reload();
  await h.page.getByRole("heading", { name: matchingLot.assetId, exact: true }).waitFor();
  const retainedAfterReload = (await listComparisons()).find(
    (item) => item.id === generated.comparison.id,
  );
  assert.ok(retainedAfterReload);
  assert.deepEqual(
    comparableSnapshot(retainedAfterReload),
    historicalBefore,
    "Reload must preserve the exact captured historical comparison.",
  );
  const recorded = h.page.getByText("Recorded comparison history", { exact: true });
  await recorded.click();
  const historicalSummary = h.page
    .locator("summary")
    .filter({ hasText: "Recorded comparison ·" })
    .filter({ hasText: saleDate })
    .first();
  await historicalSummary.click();
  const historical = historicalSummary.locator("..");
  await historical
    .getByText(
      "Saved coverage across all selected holdings, after tax and fees. Separate from this sale estimate.",
      { exact: true },
    )
    .waitFor();

  for (const [width, height] of [
    [1180, 900],
    [820, 1180],
    [390, 844],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.locator("main").evaluate((element) => element.scrollIntoView({ block: "start" }));
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await estimate.screenshot({
      path: await h.outputPath(`generated-sale-coverage-${width}.png`),
      animations: "disabled",
    });
  }

  const currentOwnerHistory = await listComparisons();
  const ownerIds = new Set(currentOwnerHistory.map((item) => item.id));
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit(lotPath);
  await h.page.getByRole("heading", { name: matchingLot.assetId, exact: true }).waitFor();
  await fillCalendarDate(h.page, "Planned sale date", saleDate);
  const readerEstimate = h.page.getByRole("group", {
    name: "After-tax sale estimate",
    exact: true,
  });
  await readerEstimate
    .getByRole("textbox", { name: "Sale quantity", exact: true })
    .fill(decimalQuantity(saleQuantity));
  await readerEstimate.getByLabel("Estimated fees", { exact: false }).fill("0");
  const readerResponsePromise = h.page.waitForResponse(
    (item) =>
      item.url().endsWith("/api/investments/comparisons") && item.request().method() === "POST",
  );
  await readerEstimate.getByRole("button", { name: "Estimate after tax", exact: true }).click();
  const readerResponse = await readerResponsePromise;
  assert.equal(readerResponse.status(), 200);
  const readerResult = await readerResponse.json();
  assert.equal(readerResult.comparison, null, "Read-only estimate must remain transient.");
  assert.ok(
    readerResult.result && readerResult.evidence,
    "Read-only user may inspect a current estimate.",
  );
  assert.deepEqual(
    new Set((await listComparisons()).map((item) => item.id)),
    ownerIds,
    "Reader estimate must not create an immutable record.",
  );

  const afterCoverage = await readCoverage();
  assert.equal(
    afterCoverage.snapshot.revision,
    beforeCoverage.snapshot.revision,
    "Verifier does not mutate strategy.",
  );
  assert.deepEqual(
    afterCoverage.snapshot.investmentCoverage,
    beforeCoverage.snapshot.investmentCoverage,
  );
  assert.equal(
    afterCoverage.result.provenance.goalRevision,
    originalGoalSnapshot.revision,
    "Verifier does not mutate goals.",
  );
  assert.ok(!startIds.has(generated.comparison.id));
  h.assertNoErrors();
  console.log(
    "Verified exact fractional quantity without a fired rule, saved goal selection, mortgage-statement target, distinct single-sale/aggregate values, immutable history after quote update and reload, and transient read-only calculation.",
  );
} finally {
  await h.close();
}
