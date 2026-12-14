import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect, fillEntryTimestamp, fillCalendarDate } from "./form-controls.mjs";
const h = await openHarness({ colorScheme: "dark" });
h.page.setDefaultTimeout(25000);
async function coverage() {
  return h.page.evaluate(async () => {
    const m = await import("/packages/data/src/saved-investment-coverage-client.ts");
    const c = m.createSavedInvestmentCoverageClient();
    const refs = await c.request(
      {
        investmentCoverage: {
          args: { householdId: "synthetic-household" },
          view: m.investmentCoverageView,
        },
      },
      { mode: "network-only" },
    );
    return (await c.readView(m.investmentCoverageView, refs.investmentCoverage)).data;
  });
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
    "synthetic-household",
  );
  const eligible = await h.page.evaluate(async () => {
    const m = await import("/packages/data/src/investment-client.ts");
    const c = m.createInvestmentClient();
    const refs = await c.request(
      { investments: { args: { householdId: "synthetic-household" }, view: m.investmentsView } },
      { mode: "network-only" },
    );
    const data = (await c.readView(m.investmentsView, refs.investments)).data;
    const t = await import("/packages/data/src/tax-assumptions-client.ts");
    const tc = t.createTaxAssumptionsClient();
    const tr = await tc.request(
      {
        taxAssumptions: {
          args: { householdId: "synthetic-household" },
          view: t.taxAssumptionsView,
        },
      },
      { mode: "network-only" },
    );
    const taxes = (await tc.readView(t.taxAssumptionsView, tr.taxAssumptions)).data;
    for (const meta of data.book.taxLotMetadata) {
      const ev = meta.metadata.holdingPeriodEvidence;
      const tax = taxes.assumptions.find(
        (x) =>
          x.assumptions.id === ev?.policyId &&
          x.revision === ev?.policyRevision &&
          x.assumptions.status === "approved",
      );
      const lot = data.book.lots.find((x) => x.lot.id === meta.metadata.lotId)?.lot;
      if (
        lot &&
        tax &&
        ev &&
        (lot.assetId.startsWith("browser-fund-") || lot.assetId === "SCENARIO-FUND")
      )
        return { lot, taxId: tax.assumptions.id };
    }
    return null;
  });
  assert.ok(
    eligible,
    "Synthetic fixture must contain a reviewed investment lot from the investment journey.",
  );
  await h.visit(`/investments?lot=${encodeURIComponent(eligible.lot.id)}`);
  await h.page.getByRole("heading", { name: eligible.lot.assetId, exact: true }).waitFor();
  if (await h.page.getByRole("button", { name: "Add observed price", exact: true }).count()) {
    await h.page.getByRole("button", { name: "Add observed price", exact: true }).click();
    await h.page.getByLabel("Unit price", { exact: false }).fill("200");
    await fillEntryTimestamp(h.page, new Date(Date.now() - 1000).toISOString());
    await h.page
      .getByRole("textbox", { name: "Source", exact: true })
      .fill("Synthetic coverage verification");
    await h.page.getByRole("button", { name: "Save observed quote", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save observed quote", exact: true })
      .waitFor({ state: "detached" });
  }
  await h.page.getByRole("button", { name: "Goals", exact: true }).click();
  const goals = h.page.getByRole("region", { name: "Goal policy", exact: true });
  await goals
    .getByRole("group", { name: "No goal policy saved", exact: true })
    .or(goals.getByText("Mortgage payoff", { exact: true }))
    .waitFor();
  if (await goals.getByRole("group", { name: "No goal policy saved", exact: true }).count()) {
    await goals.getByRole("button", { name: "Add goals", exact: true }).click();
    await chooseSelect(h.page, "Policy currency", "USD");
    await goals.getByRole("button", { name: "Add goal", exact: true }).click();
    await fillCalendarDate(h.page, "As of", "2026-09-30");
    await goals.getByLabel("Label", { exact: true }).fill("Mortgage payoff");
    await goals.getByRole("textbox", { name: "Target", exact: true }).fill("10000");
    await fillCalendarDate(h.page, "Target date", "2030-01-01");
    await goals.getByLabel("Target source", { exact: true }).fill("Synthetic browser goal");
    await goals.getByRole("textbox", { name: "Already allocated", exact: true }).fill("0");
    await goals
      .getByRole("textbox", { name: "Protected reserve shortfall", exact: true })
      .fill("0");
    await goals
      .getByLabel("Allocation source", { exact: true })
      .fill("Synthetic allocation evidence");
    await goals.getByLabel("Reserve source", { exact: true }).fill("Synthetic reserve evidence");
    await goals.getByRole("button", { name: "Save policy", exact: true }).click();
  }
  await goals.getByText("Mortgage payoff", { exact: true }).waitFor();
  // Independent synthetic source evidence makes both reserve and goal stages visible.
  await goals.getByRole("button", { name: "Edit goals", exact: true }).click();
  await goals.getByRole("textbox", { name: "Already allocated", exact: true }).first().fill("0");
  await goals
    .getByRole("textbox", { name: "Protected reserve shortfall", exact: true })
    .first()
    .fill("250");
  await goals.getByRole("button", { name: "Save policy", exact: true }).click();
  await goals.getByText("Mortgage payoff", { exact: true }).waitFor();
  await h.visit("/plan");
  const panel = h.page.getByRole("region", { name: "Investment mortgage coverage", exact: true });
  const disclosure = panel.locator("details").first();
  await disclosure.locator(":scope > summary").waitFor();
  let before = await coverage();
  if (!before.snapshot) {
    await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
    await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
    await h.page.getByRole("status").filter({ hasText: "Budget saved." }).waitFor();
    before = await coverage();
  }
  assert.ok(before.snapshot && before.choices.goals.length && before.choices.mortgages.length);
  const goal = before.choices.goals.find((g) => g.label === "Mortgage payoff");
  const mortgage = before.choices.mortgages[0];
  const tax = before.choices.taxes.find((t) => t.id === eligible.taxId);
  assert.ok(goal && tax);
  await disclosure.locator(":scope > summary").click();
  await panel.getByRole("button", { name: /Choose eligible holdings|Edit coverage/ }).click();
  for (const box of await panel.getByRole("checkbox").all())
    if (await box.isChecked()) await box.uncheck();
  await chooseSelect(h.page, "Mortgage goal", goal.label);
  await panel.getByRole("checkbox", { name: eligible.lot.assetId, exact: true }).check();
  await chooseSelect(
    h.page,
    `Tax assumptions for ${eligible.lot.assetId}`,
    `${tax.label} · ${tax.profile} · ${tax.status}`,
  );
  // Blank fees are deliberately unknown, not zero.
  await panel.getByRole("button", { name: "Save coverage", exact: true }).click();
  await panel.getByRole("button", { name: "Edit coverage", exact: true }).waitFor();
  let saved = await coverage();
  assert.equal(saved.snapshot.revision, before.snapshot.revision + 1);
  assert.equal(saved.snapshot.investmentCoverage.selections[0].fees, null);
  assert.equal(saved.result.status, "unavailable");
  assert.equal(saved.result.netProceeds, null);
  await h.page.waitForFunction(() => !document.querySelector("[data-plan-mortgage-coverage]"));
  assert.deepEqual(saved.snapshot.allocations, before.snapshot.allocations);
  await panel.getByRole("button", { name: "Edit coverage", exact: true }).click();
  await panel.getByLabel(`Sale fees for ${eligible.lot.assetId}`, { exact: true }).fill("0");
  await panel.getByRole("button", { name: "Save coverage", exact: true }).click();
  await panel.locator("[data-goal-funding]").waitFor();
  saved = await coverage();
  assert.equal(
    saved.result.status,
    "estimated",
    JSON.stringify({
      reason: saved.result.reason,
      entries: saved.result.entries.map((e) => ({ status: e.status, reason: e.reason })),
    }),
  );
  assert.equal(saved.result.coverage.goalTarget.minor, mortgage.principal.minor);
  assert.equal(saved.result.coverage.goalTarget.currency, mortgage.principal.currency);
  assert.equal(saved.snapshot.investmentCoverage.selections[0].fees.minor, "0");
  assert.deepEqual(saved.snapshot.allocations, before.snapshot.allocations);
  const allocated = BigInt(saved.result.coverage.allocatedToGoal.minor);
  const reserve = BigInt(saved.result.coverage.allocatedToReserve.minor);
  const remainder = BigInt(saved.result.coverage.remainder.minor);
  assert.equal(allocated + reserve + remainder, BigInt(saved.result.netProceeds.minor));
  await h.page.reload();
  await disclosure.locator(":scope > summary").click();
  await panel.locator("[data-goal-funding]").waitFor();
  const reloaded = await coverage();
  assert.equal(reloaded.snapshot.revision, saved.snapshot.revision);
  assert.deepEqual(reloaded.snapshot.investmentCoverage, saved.snapshot.investmentCoverage);
  if (process.env.YACHT_COVERAGE_GRAPH_ONLY !== "1") {
    let inferenceRequests = 0;
    h.page.on("request", (request) => {
      if (request.url().endsWith("/api/assistant/chat")) inferenceRequests++;
    });
    await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
    await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
    const factResponse = h.page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/assistant/plan") && response.request().method() === "POST",
    );
    await h.page
      .getByRole("textbox", { name: "Ask Patch", exact: true })
      .fill("How do my investments cover my mortgage?");
    await h.page.getByRole("button", { name: "Send", exact: true }).click();
    const response = await factResponse;
    assert.equal(response.status(), 200);
    const fact = await response.json();
    assert.equal(fact.source.kind, "saved-investment-coverage");
    assert.equal(fact.source.strategyRevision, reloaded.snapshot.revision);
    assert.ok(fact.text.includes(formatMoney(reloaded.result.coverage.allocatedToGoal)));
    assert.ok(fact.text.includes(formatMoney(reloaded.result.coverage.remainingGoalShortfall)));
    await h.page.getByText(fact.text, { exact: true }).waitFor();
    assert.equal(
      inferenceRequests,
      0,
      "Bounded coverage questions must not contact hosted inference.",
    );
    await panel.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await h.settleVisuals();
    await h.page.screenshot({ path: await h.outputPath("patch-investment-coverage.png") });
    await h.page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
    console.log(
      "Patch narrated the same coverage amounts and strategy revision without inference.",
    );
  }
  console.log(
    "Coverage policy persisted; unknown fees withheld net estimate; explicit zero fees yielded current-principal coverage.",
  );
  for (const [width, height, theme] of [
    [1180, 820, "dark"],
    [820, 1180, "light"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme: theme });
    const funding = panel.locator("[data-goal-funding]");
    await funding.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await h.page.waitForFunction(() => {
      const canvas = document.querySelector("[data-goal-funding] canvas");
      return (
        Number(canvas?.dataset.drawCount) > 0 &&
        Number(canvas?.dataset.pathCount) > 0 &&
        !canvas?.dataset.rendererError
      );
    });
    for (const [id, amount] of [
      ["reserve", saved.result.coverage.allocatedToReserve],
      ["goal", saved.result.coverage.allocatedToGoal],
    ]) {
      assert.ok(
        (await funding.locator(`[data-funding-stage="${id}"]`).getAttribute("title")).includes(
          formatMoney(amount),
        ),
      );
    }
    const projected = await h.page.evaluate(async (coverage) => {
      const { projectFundingWaterfall } =
        await import("/packages/charts/funding-waterfall-geometry.ts");
      return projectFundingWaterfall(coverage)
        .stages.filter((stage) => stage.amountMinor > 0n)
        .map((stage) => ({
          id: stage.id,
          x: stage.x + stage.width / 2,
          y: stage.y + stage.height / 2,
        }));
    }, saved.result.coverage);
    const plotBounds = await funding.locator("[data-funding-waterfall]").boundingBox();
    for (const point of projected) {
      await h.page.mouse.move(
        plotBounds.x + point.x * plotBounds.width,
        plotBounds.y + point.y * plotBounds.height,
      );
      await h.page.waitForFunction(
        (id) =>
          document.querySelector("[data-goal-funding]")?.getAttribute("data-selected-id") === id,
        point.id,
      );
    }
    await h.page.mouse.move(0, 0);
    await h.settleVisuals();
    const raster = (
      await funding
        .locator("canvas")
        .screenshot({ path: await h.outputPath(`goal-funding-raster-${width}.png`) })
    ).toString("base64");
    assert.ok(
      await h.page.evaluate(async (raster) => {
        const img = new Image();
        img.src = `data:image/png;base64,${raster}`;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const context = c.getContext("2d");
        context.drawImage(img, 0, 0);
        const pixels = context.getImageData(0, 0, c.width, c.height).data;
        let colored = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (
            Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) -
              Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >
            45
          )
            colored++;
        return colored > 100;
      }, raster),
      "Actual TypeGPU waterfall pixels, independently of SVG fallback.",
    );
    const reserveStage = funding.locator('[data-funding-stage="reserve"]');
    await reserveStage.focus();
    await reserveStage.press("Enter");
    assert.equal(await funding.getAttribute("data-selected-id"), "reserve");
    await reserveStage.press("Escape");
    await h.page.mouse.move(0, 0);
    await reserveStage.blur();
    await h.settleVisuals();
    const fundingDraws = await funding.locator("canvas").getAttribute("data-draw-count");
    await h.page.waitForTimeout(250);
    assert.equal(
      await funding.locator("canvas").getAttribute("data-draw-count"),
      fundingDraws,
      "Settled funding graph stops scheduling.",
    );
    await funding.screenshot({ path: await h.outputPath(`goal-funding-${width}-${theme}.png`) });
    const graph = h.page.locator("[data-plan-mortgage-coverage]");
    await graph.waitFor();
    await graph.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await h.settleVisuals();
    await h.page.waitForFunction(() => {
      const chart = document.querySelector(
        "[data-plan-mortgage-coverage] [data-mortgage-asset-chart]",
      );
      const canvas = chart?.querySelector("canvas");
      return (
        chart?.getAttribute("data-renderer") === "typegpu-slug" &&
        Number(canvas?.dataset.drawCount) > 0 &&
        Number(canvas?.dataset.pathCount) > 0 &&
        !canvas?.dataset.rendererError
      );
    });
    const plot = graph.locator("[data-chart-inspection]");
    const tip = graph.getByRole("tooltip");
    await plot.focus();
    await plot.press("Home");
    await tip.waitFor();
    assert.ok((await tip.innerText()).includes(formatMoney(saved.result.mortgagePrincipal)));
    const eligible =
      BigInt(saved.result.coverage.alreadyAllocatedToGoal.minor) +
      BigInt(saved.result.coverage.allocatedToGoal.minor);
    assert.ok(
      (await tip.innerText()).includes(
        formatMoney({
          currency: saved.result.mortgagePrincipal.currency,
          minor: eligible.toString(),
        }),
      ),
    );
    const bounds = await plot.boundingBox();
    const popover = await tip.boundingBox();
    assert.ok(
      popover.x >= bounds.x - 1 && popover.x + popover.width <= bounds.x + bounds.width + 1,
    );
    assert.ok(
      popover.y >= bounds.y - 1 && popover.y + popover.height <= bounds.y + bounds.height + 1,
    );
    await plot.press("End");
    await tip.waitFor();
    await plot.press("Escape");
    await tip.waitFor({ state: "hidden" });
    const linePoints = await graph
      .locator("svg[data-webgpu-fallback] path")
      .evaluateAll((paths) => {
        const points = paths.slice(0, 3).map((path) => {
          const numbers = path
            .getAttribute("d")
            .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)
            .map(Number);
          return { x: (numbers[0] + 1) / 2, y: (1 - numbers[1]) / 2 };
        });
        return points;
      });
    for (const point of linePoints) {
      await h.page.mouse.move(
        bounds.x + point.x * bounds.width,
        bounds.y + point.y * bounds.height,
      );
      await tip.waitFor();
      assert.equal(await graph.getByRole("tooltip").count(), 1);
      const next = await tip.boundingBox();
      assert.ok(next.x >= bounds.x - 1 && next.x + next.width <= bounds.x + bounds.width + 1);
      assert.ok(next.y >= bounds.y - 1 && next.y + next.height <= bounds.y + bounds.height + 1);
    }
    await graph.getByText("Mortgage principal", { exact: true }).click();
    await h.page.mouse.move(bounds.x - 10, bounds.y - 10);
    await tip.waitFor({ state: "hidden" });
    const canvas = graph.locator("canvas");
    await h.settleVisuals();
    const draws = await canvas.getAttribute("data-draw-count");
    await h.page.waitForTimeout(250);
    assert.equal(
      await canvas.getAttribute("data-draw-count"),
      draws,
      "Settled graph stops GPU scheduling.",
    );
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await h.page.screenshot({ path: await h.outputPath(`saved-investment-coverage-${width}.png`) });
  }
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/plan");
  await disclosure.locator(":scope > summary").click();
  await panel.locator("[data-goal-funding]").waitFor();
  assert.equal(await panel.getByRole("button", { name: "Edit coverage", exact: true }).count(), 0);
  h.assertNoErrors();
  console.log("Read-only view and responsive coverage verified without browser errors.");
} finally {
  await h.close();
}
function formatMoney(money) {
  const n = BigInt(money.minor);
  return `${money.currency} ${(n / 100n).toLocaleString("en-US")}.${String(n % 100n).padStart(2, "0")}`;
}
