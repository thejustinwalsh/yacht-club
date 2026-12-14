import { DatabaseSync } from "node:sqlite";
import { basename, join } from "node:path";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { realpathSync } from "node:fs";
import { tableRowsToCsv } from "../../packages/ui/table-csv.ts";
import {
  calculatePortfolioExposure,
  createPortfolioExposureGroups,
} from "../../packages/domain/src/portfolio-exposure.ts";
import {
  selectNewestEligibleInvestmentQuote,
  summarizeInvestmentLot,
  DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS,
} from "../../packages/domain/src/investment-rules.ts";
import { openStorage } from "../../packages/storage/index.ts";
import { openHarness } from "./browser-harness.mjs";
import { createReviewedTaxAssumptions } from "./investment-tax-checks.mjs";
import {
  openDisclosure,
  fillCalendarDate,
  fillEntryTimestamp,
  chooseSelect,
} from "./form-controls.mjs";
const accountName = `Investment account ${crypto.randomUUID().slice(0, 8)}`;
const asset = `browser-fund-${crypto.randomUUID().slice(0, 8)}`;
const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "Investment verification requires an isolated synthetic fixture.");
assert.match(
  basename(realpathSync(fixture)),
  /^(?:yacht-club-auth-test\.[A-Za-z0-9]+|yacht-club-staging-fixture-resume-[A-Za-z0-9]+)$/,
);
const h = await openHarness({ gpu: true, colorScheme: "dark" });
h.page.setDefaultTimeout(20000);
function signal() {
  const db = new DatabaseSync(join(fixture, "household.sqlite"));
  try {
    return db
      .prepare(
        `SELECT s.* FROM investment_rule_review_signals s JOIN investment_lots l ON l.household_id=s.household_id AND l.id=s.lot_id WHERE s.household_id='synthetic-household' AND l.asset_id=?`,
      )
      .get(asset);
  } finally {
    db.close();
  }
}

async function auth(cookie) {
  if (!cookie) throw new Error("Source the private browser fixture.");
  await h.page.context().clearCookies();
  await h.page.context().addCookies([
    {
      name: "CF_Authorization",
      value: cookie.slice(cookie.indexOf("=") + 1),
      url: h.url,
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}
async function addQuote(price) {
  await h.page.getByRole("button", { name: "Add observed price", exact: true }).click();
  await h.page.getByLabel("Unit price", { exact: false }).fill(price);
  await fillEntryTimestamp(h.page, new Date(Date.now() - 1000).toISOString());
  await h.page
    .getByRole("textbox", { name: "Source", exact: false })
    .fill("Synthetic browser observation");
  await h.page.getByLabel("Delayed observation").check();
  await h.page.getByRole("button", { name: "Save observed quote", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save observed quote", exact: true })
    .waitFor({ state: "detached" });
}

async function verifySaleEstimateAvailability() {
  await h.page.clock.install({ time: new Date() });
  await h.visit("/accounts");
  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.getByLabel("Account name").fill(accountName);
  await chooseSelect(h.page, "Account kind", "investment");
  await h.page.getByLabel("Currency", { exact: false }).fill("USD");
  await h.page.getByRole("button", { name: "Save account", exact: true }).click();
  await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  await h.visit("/investments");
  await createReviewedTaxAssumptions(h.page, accountName);
  await h.page.getByRole("button", { name: "Tax assumptions", exact: true }).click();
  await h.page.getByRole("button", { name: "Add lot", exact: true }).click();
  await h.page.getByLabel("Asset identifier", { exact: false }).fill(asset);
  await fillCalendarDate(h.page, "Acquired on", "2024-01-15");
  await h.page.getByLabel("Cost basis currency", { exact: false }).fill("USD");
  await h.page.getByLabel("Quantity", { exact: false }).fill("10");
  await h.page.getByLabel("Total cost basis", { exact: false }).fill("1000");
  await h.page.getByRole("button", { name: "Save lot", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save lot", exact: true })
    .waitFor({ state: "detached" });
  const estimate = h.page.getByRole("group", { name: "After-tax sale estimate", exact: true });
  const assertWorksheetFacts = async (worksheet) => {
    if (!(await worksheet.evaluate((element) => element.open)))
      await worksheet.locator(":scope > summary").click();
    const facts = Object.fromEntries(
      await worksheet
        .locator("dt")
        .evaluateAll((labels) =>
          labels.map((label) => [
            label.textContent?.trim(),
            label.nextElementSibling?.textContent?.trim(),
          ]),
        ),
    );
    assert.deepEqual(Object.keys(facts), [
      "Instrument ID",
      "Lot",
      "Quantity",
      "Observed price · not executable",
      "Quote evidence",
      "Planned date",
      "Fees",
      "Gross proceeds",
      "Estimated tax",
      "After-tax proceeds",
      "Evidence as of",
      "Open orders / reserved quantity",
    ]);
    assert.equal(facts["Instrument ID"], asset);
    assert.ok(facts.Lot);
    assert.equal(facts.Quantity, "1");
    assert.match(facts["Observed price · not executable"], /^USD 200\.00 \/ unit · delayed$/);
    assert.match(facts["Quote evidence"], /^Synthetic browser observation · .* · delayed$/);
    assert.equal(facts["Planned date"], "2026-10-06");
    assert.equal(facts.Fees, "USD 0.00");
    assert.equal(facts["Gross proceeds"], "USD 200.00");
    assert.equal(facts["Estimated tax"], "Unknown · tax estimate unavailable");
    assert.equal(facts["After-tax proceeds"], "Unknown");
    assert.ok(facts["Evidence as of"]);
    assert.equal(facts["Open orders / reserved quantity"], "Unknown");
    await worksheet.getByText("Broker support unverified.", { exact: true }).waitFor();
    await worksheet
      .getByText(
        "Confirm order type, price, duration, session and lot selection with your broker. Check open orders and uncommitted quantity; recheck the captured price.",
        { exact: true },
      )
      .waitFor();
    assert.equal(await worksheet.locator("form").count(), 0);
    assert.equal(
      await worksheet.getByRole("button", { name: /place order|submit order/i }).count(),
      0,
    );
    await worksheet.getByRole("button", { name: "Copy worksheet", exact: true }).click();
    await worksheet.getByText("Worksheet copied.", { exact: true }).waitFor();
    const copied = await h.page.evaluate(() => navigator.clipboard.readText());
    const observedAt = facts["Quote evidence"]
      .replace(/^Synthetic browser observation · /, "")
      .replace(/ · delayed$/, "");
    for (const token of [
      "Yacht Club · External sale worksheet · Human review only",
      "Broker support: unverified",
      `Instrument ID: ${facts["Instrument ID"]}`,
      `Lot: ${facts.Lot}`,
      `Quantity: ${facts.Quantity}`,
      "Observed price (not executable): USD 200.00 per unit",
      `Observed at: ${observedAt} · "Synthetic browser observation" · delayed flag: yes`,
      `Planned date: ${facts["Planned date"]}`,
      `Fees: ${facts.Fees}`,
      `Gross proceeds: ${facts["Gross proceeds"]}`,
      `Estimated tax: ${facts["Estimated tax"]}`,
      `After-tax proceeds: ${facts["After-tax proceeds"]}`,
      `Evidence evaluated: ${facts["Evidence as of"]}`,
      "Open orders / reserved quantity: unknown",
      "Confirm uncommitted quantity before any external action.",
      "Confirm with broker: order type, price, time in force, session and lot selection.",
      "Tax assumptions revision:",
      "Lot metadata revision:",
      "Comparison:",
    ])
      assert.ok(copied.includes(token), `Copied worksheet omits ${token}`);
    assert.ok(!/place order|submit order|limit price|stop price/i.test(copied));
    return facts;
  };
  const assertEditorHidden = async (reason) => {
    await estimate.getByText(reason, { exact: true }).waitFor();
    assert.equal(await estimate.getByLabel("Sale quantity", { exact: false }).count(), 0);
    for (const label of ["Sale quantity", "Planned sale date", "Estimated fees"])
      assert.equal(
        await estimate.getByLabel(label, { exact: false }).count(),
        0,
        `${label} is hidden while evidence is unavailable`,
      );
    assert.equal(
      await estimate.getByRole("button", { name: "Estimate after tax", exact: true }).count(),
      0,
    );
  };
  await assertEditorHidden("Price needed.");
  await h.page.setViewportSize({ width: 390, height: 844 });
  await h.page.emulateMedia({ colorScheme: "dark" });
  await h.settleVisuals();
  await estimate.screenshot({ path: await h.outputPath("sale-estimate-no-price-390-dark.png") });
  assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await h.page.getByRole("button", { name: "Tax details", exact: true }).click();
  await chooseSelect(h.page, "Account", accountName);
  await chooseSelect(h.page, "Asset tax profile", "Other");
  await h.page.getByLabel("Adjusted basis", { exact: false }).fill("1000");
  await h.page
    .getByRole("textbox", { name: "Source", exact: false })
    .fill("Synthetic basis evidence");
  await h.page.getByRole("button", { name: "Save tax details", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save tax details", exact: true })
    .waitFor({ state: "detached" });
  await addQuote("200");
  await h.page.getByLabel("Sale quantity", { exact: true }).waitFor();
  assert.equal(await estimate.getByLabel("Sale quantity", { exact: true }).isEnabled(), true);
  assert.equal(
    await estimate
      .getByRole("spinbutton", { name: "month, Planned sale date", exact: true })
      .isEnabled(),
    true,
  );
  assert.equal(await estimate.getByLabel("Estimated fees", { exact: false }).isEnabled(), true);
  assert.equal(
    await estimate.getByRole("button", { name: "Estimate after tax", exact: true }).isDisabled(),
    true,
    "An unfilled estimate cannot submit.",
  );
  await h.page.setViewportSize({ width: 820, height: 1180 });
  await h.page.emulateMedia({ colorScheme: "light" });
  await h.settleVisuals();
  await estimate.screenshot({ path: await h.outputPath("sale-estimate-fresh-820-light.png") });
  assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await estimate.getByLabel("Sale quantity", { exact: true }).fill("1");
  await fillCalendarDate(estimate, "Planned sale date", "2026-10-06");
  await estimate.getByLabel("Estimated fees", { exact: false }).fill("0");
  assert.equal(
    await estimate.getByRole("button", { name: "Estimate after tax", exact: true }).isEnabled(),
    true,
  );
  await estimate.getByRole("button", { name: "Estimate after tax", exact: true }).click();
  const currentResult = estimate.getByRole("status", {
    name: "Sale comparison result",
    exact: true,
  });
  await currentResult.waitFor();
  await currentResult.getByText("Estimate unavailable", { exact: true }).waitFor();
  await currentResult
    .locator("details")
    .filter({ hasText: "Calculation and evidence" })
    .locator(":scope > summary")
    .click();
  assert.ok(
    (await currentResult.innerText()).includes("Planned sale 2026-10-06"),
    "The recorded comparison preserves the chosen sale date.",
  );
  await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(h.url).origin,
  });
  const currentWorksheet = estimate.locator('[aria-label="Order worksheet"]').first();
  const persistedWorksheetFacts = await assertWorksheetFacts(currentWorksheet);
  const instructions = estimate.locator("details").filter({
    has: h.page.locator("summary").filter({ hasText: /^Broker instructions$/ }),
  });
  await instructions.locator(":scope > summary").click();
  await instructions.getByLabel("Limit price per unit", { exact: false }).fill("212.34");
  await chooseSelect(instructions, "Tax lot method", "Selected comparison lot");
  await instructions.getByRole("button", { name: "Save order draft", exact: true }).click();
  await instructions
    .getByText("Draft saved. Verification is incomplete.", { exact: true })
    .waitFor();
  const savedDraft = instructions.getByRole("region", { name: "Saved order draft" }).first();
  await savedDraft.getByText("Sell 1 · Limit USD 212.34", { exact: true }).waitFor();
  await savedDraft.getByRole("button", { name: "Copy draft", exact: true }).click();
  await savedDraft.getByText("Draft copied. Not submitted to broker.", { exact: true }).waitFor();
  const copiedDraft = await h.page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copiedDraft.includes("NOT BROKER-READY"));
  assert.ok(copiedDraft.includes("Limit price: USD 212.34 per unit"));
  assert.ok(copiedDraft.includes("Open orders / available quantity: UNKNOWN"));
  assert.ok(copiedDraft.includes("Review deadline (not broker expiry)"));
  await h.page.setViewportSize({ width: 820, height: 1000 });
  await h.page.emulateMedia({ colorScheme: "light" });
  await h.settleVisuals();
  await instructions.screenshot({ path: await h.outputPath("order-draft-820-light.png") });
  const orderResponse = await h.page.request.get(h.url + "/api/investments/orders");
  assert.equal(orderResponse.status(), 200);
  const orderRecords = (await orderResponse.json()).plans;
  const persistedDraft = orderRecords.find((plan) => plan.snapshot.position.assetId === asset);
  assert.equal(persistedDraft.snapshot.status, "draft");
  assert.equal(persistedDraft.snapshot.order.limitPrice.minorAtoms, "21234");
  assert.equal(
    persistedDraft.events.filter((event) => event.type === "external-copy-recorded").length,
    1,
  );
  assert.equal(persistedDraft.snapshot.position.availableQuantity, null);
  await instructions.locator(":scope > summary").click();
  const history = estimate.locator("details").filter({ hasText: "Recorded comparison history" });
  await history.locator(":scope > summary").click();
  const recorded = history.locator("details");
  await recorded.first().waitFor();
  await recorded.first().locator(":scope > summary").click();
  await recorded
    .first()
    .locator("details")
    .filter({ hasText: "Calculation and evidence" })
    .locator(":scope > summary")
    .click();
  await recorded.first().getByText("Planned sale 2026-10-06", { exact: true }).waitFor();
  const historyWorksheet = recorded.first().locator('[aria-label="Order worksheet"]');
  assert.deepEqual(await assertWorksheetFacts(historyWorksheet), persistedWorksheetFacts);
  await history.locator(":scope > summary").click();
  await h.page.clock.fastForward(901_000);
  await h.page
    .getByRole("article", { name: `${asset} holding decision`, exact: true })
    .getByText("Stale quote", { exact: true })
    .waitFor();
  await assertEditorHidden("Fresh price needed.");
  await currentResult.getByText("Estimate unavailable", { exact: true }).waitFor();
  await currentResult.getByText("Planned sale 2026-10-06", { exact: true }).waitFor();
  assert.deepEqual(await assertWorksheetFacts(currentWorksheet), persistedWorksheetFacts);
  const staleHistory = estimate
    .locator("details")
    .filter({ hasText: "Recorded comparison history" });
  await staleHistory.locator(":scope > summary").click();
  assert.ok(
    (await staleHistory.innerText()).includes("2026-10-06"),
    "Stale evidence must not erase a saved comparison.",
  );
  await h.page.setViewportSize({ width: 1456, height: 900 });
  await h.page.emulateMedia({ colorScheme: "dark" });
  await h.settleVisuals();
  await estimate.screenshot({
    path: await h.outputPath("sale-estimate-stale-history-1456-dark.png"),
  });
  const storage = openStorage({ path: join(fixture, "household.sqlite") });
  let lotId;
  try {
    lotId = storage
      .getInvestmentBook("synthetic-household")
      .lots.find(({ lot }) => lot.assetId === asset)?.lot.id;
  } finally {
    storage.close();
  }
  assert.ok(lotId, "The synthetic lot remains saved for the reader route.");
  await auth(process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit(`/investments?lot=${encodeURIComponent(lotId)}`);
  await h.page.getByRole("article", { name: `${asset} holding decision`, exact: true }).waitFor();
  const readerEstimate = h.page.getByRole("group", {
    name: "After-tax sale estimate",
    exact: true,
  });
  await readerEstimate.getByText("Fresh price needed.", { exact: true }).waitFor();
  assert.equal(await readerEstimate.locator("form").count(), 0);
  const readerInstructions = readerEstimate.locator("details").filter({
    has: h.page.locator("summary").filter({ hasText: /^Broker instructions$/ }),
  });
  await readerInstructions.locator(":scope > summary").click();
  await readerInstructions.getByText("Sell 1 · Limit USD 212.34", { exact: true }).waitFor();
  assert.equal(
    await readerInstructions.getByRole("button", { name: "Save order draft" }).count(),
    0,
  );
  await readerInstructions.getByRole("button", { name: "Copy draft" }).click();
  await readerInstructions
    .getByText("Draft copied. Not submitted to broker.", { exact: true })
    .waitFor();
  const deniedDraft = await h.page.request.post(h.url + "/api/investments/orders", {
    headers: { Origin: new URL(h.url).origin },
    data: {
      requestId: crypto.randomUUID(),
      comparisonId: persistedDraft.snapshot.comparisonId,
      order: {
        quantity: persistedDraft.snapshot.order.quantity,
        limitPrice: persistedDraft.snapshot.order.limitPrice,
        lotInstruction: persistedDraft.snapshot.order.lotInstruction,
      },
    },
  });
  assert.equal(deniedDraft.status(), 403);
  await readerInstructions.locator(":scope > summary").click();
  assert.equal(
    await readerEstimate.getByRole("button", { name: "Estimate after tax", exact: true }).count(),
    0,
  );
  assert.equal(
    await h.page.getByRole("button", { name: "Add observed price", exact: true }).count(),
    0,
  );
  await readerEstimate
    .locator("details")
    .filter({ hasText: "Recorded comparison history" })
    .locator(":scope > summary")
    .click();
  const readerHistory = readerEstimate
    .locator("details")
    .filter({ hasText: "Recorded comparison history" });
  await readerHistory.locator("details").first().locator(":scope > summary").click();
  await readerHistory
    .locator("details")
    .first()
    .locator("details")
    .filter({ hasText: "Calculation and evidence" })
    .locator(":scope > summary")
    .click();
  const readerWorksheet = readerHistory
    .locator("details")
    .first()
    .locator('[aria-label="Order worksheet"]');
  assert.deepEqual(await assertWorksheetFacts(readerWorksheet), persistedWorksheetFacts);
  await readerEstimate.getByText("Planned sale 2026-10-06", { exact: true }).waitFor();
  await h.page.setViewportSize({ width: 390, height: 844 });
  await h.page.emulateMedia({ colorScheme: "light" });
  await h.settleVisuals();
  await readerEstimate.screenshot({
    path: await h.outputPath("sale-estimate-reader-390-light.png"),
  });
  assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  h.assertNoErrors();
  console.log(
    "PASS sale-availability: no-price/fresh/stale/reader editor states and saved comparison history.",
  );
}

async function verifyPortfolioMix() {
  const storage = openStorage({ path: join(fixture, "household.sqlite") });
  let expected;
  try {
    const actor = {
      issuer: "synthetic-browser",
      subject: "portfolio-visual-fixture",
    };
    const stamp = crypto.randomUUID().slice(0, 6);
    for (let index = 0; index < 8; index += 1) {
      const assetId = `MIX-${stamp}-${index}`;
      storage.saveInvestmentLot({
        householdId: "synthetic-household",
        actor,
        lot: {
          id: `lot:${assetId}`,
          assetId,
          acquiredOn: "2026-01-15",
          quantity: { atoms: "10", scale: 0 },
          costBasis: { currency: "USD", minor: "10000" },
        },
      });
      storage.appendInvestmentQuote({
        householdId: "synthetic-household",
        actor,
        id: `quote:${assetId}`,
        quote: {
          assetId,
          unitPrice: {
            currency: "USD",
            minorAtoms: String((index + 1) * 10000),
            scale: 0,
          },
          observedAt: new Date(Date.now() - 1000).toISOString(),
          source: "Synthetic portfolio observation",
          delayed: false,
        },
      });
    }
    const book = storage.getInvestmentBook("synthetic-household");
    const evaluatedAt = new Date().toISOString();
    expected = calculatePortfolioExposure({
      currency: "USD",
      rows: book.lots.map(({ lot }) => {
        const observation = selectNewestEligibleInvestmentQuote(
          book.quotes.filter(({ quote }) => quote.assetId === lot.assetId),
          evaluatedAt,
        );
        const summary = summarizeInvestmentLot({
          lot,
          quote: observation?.quote,
          evaluatedAt,
          maxAgeSeconds:
            observation?.quote.source === "Alpaca IEX"
              ? 3600
              : DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS,
        });
        return {
          lotId: lot.id,
          assetId: lot.assetId,
          currency: lot.costBasis.currency,
          value: summary.currentMarketValue,
          unavailableReason: summary.currentMarketValue
            ? null
            : summary.freshness === "stale"
              ? "stale-price"
              : "missing-price",
        };
      }),
    });
  } finally {
    storage.close();
  }
  const groups = createPortfolioExposureGroups(expected);
  await h.page.reload();
  const mix = h.page.getByRole("region", {
    name: "Priced holdings",
    exact: true,
  });
  await mix.waitFor();
  assert.equal(
    await mix.getAttribute("data-priced-subtotal-minor"),
    expected.totalPricedValue.minor,
  );
  await mix.getByText("View holdings data", { exact: true }).click();
  assert.equal(
    await mix.locator("tbody tr").count(),
    expected.positions.length + expected.unavailableLots.length,
  );
  const exporting = h.page.waitForEvent("download");
  await mix.getByRole("button", { name: "Export CSV", exact: true }).click();
  const exported = await exporting;
  const csv = await readFile(await exported.path(), "utf8");
  assert.ok(csv.includes("Current value") && csv.includes("Priced share"));
  await mix.getByText("View holdings data", { exact: true }).click();
  const chart = mix.locator("[data-portfolio-exposure]");
  for (const [width, colorScheme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await mix.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    await h.page.waitForFunction(() => {
      const chart = document.querySelector(
        '[data-portfolio-exposure][data-renderer="typegpu-slug"]',
      );
      const canvas = chart?.querySelector("canvas");
      return (
        canvas?.dataset.renderer === "typegpu-slug" &&
        !canvas.dataset.rendererError &&
        Number(canvas.dataset.pathCount) >= 6 &&
        Number(canvas.dataset.drawCount) > 0
      );
    });
    const bounds = await chart.boundingBox();
    assert.ok(bounds);
    const firstRatio =
      Number(
        (BigInt(groups[0].value.minor) * 1_000_000n) / BigInt(expected.totalPricedValue.minor),
      ) / 1_000_000;
    await chart.hover({
      position: { x: bounds.width * (0.03 + (firstRatio / 2) * 0.94), y: 32 },
    });
    assert.ok((await chart.textContent()).includes(groups[0].label));
    await chart.focus();
    await chart.press("ArrowRight");
    assert.ok((await chart.textContent()).includes(groups[1].label));
    await chart.press("Enter");
    await h.page
      .getByRole("article", {
        name: `${groups[1].label} holding decision`,
        exact: true,
      })
      .waitFor();
    await mix.scrollIntoViewIfNeeded();
    await chart.press("Escape");
    await h.page.mouse.move(1, 1);
    await chart.evaluate((element) => element.blur());
    await h.settleVisuals();
    await h.page.waitForFunction(
      () =>
        document.querySelector("[data-portfolio-exposure] canvas")?.dataset.lightStrength ===
        "0.000",
    );
    const drawCount = await chart.locator("canvas").getAttribute("data-draw-count");
    await h.page.waitForTimeout(600);
    assert.equal(
      await chart.locator("canvas").getAttribute("data-draw-count"),
      drawCount,
      "settled exposure graph stops drawing",
    );
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await mix.evaluate((element) => element.scrollIntoView({ block: "center" }));
    await h.settleVisuals();
    await mix.screenshot({
      path: await h.outputPath(`portfolio-mix-${width}-${colorScheme}.png`),
    });
    await h.page.screenshot({
      path: await h.outputPath(`portfolio-composition-${width}-${colorScheme}.png`),
    });
  }
  await mix.getByRole("button", { name: /Other holdings/ }).click();
  const other = mix.getByRole("group", {
    name: "Other priced holdings",
    exact: true,
  });
  await other.waitFor();
  const otherPosition = expected.positions.find((position) =>
    groups.at(-1).assetIds.includes(position.assetId),
  );
  await other.getByRole("button", { name: new RegExp(otherPosition.assetId) }).click();
  await h.page
    .getByRole("article", {
      name: `${otherPosition.assetId} holding decision`,
      exact: true,
    })
    .waitFor();
  await chart.scrollIntoViewIfNeeded();
  await h.page.emulateMedia({ reducedMotion: "reduce" });
  await chart.hover();
  await h.settleVisuals();
  await h.page.waitForFunction(
    () =>
      document.querySelector("[data-portfolio-exposure] canvas")?.dataset.lightStrength === "0.000",
  );
  const reducedDraws = await chart.locator("canvas").getAttribute("data-draw-count");
  await h.page.waitForTimeout(400);
  assert.equal(await chart.locator("canvas").getAttribute("data-draw-count"), reducedDraws);
  await h.page.emulateMedia({ reducedMotion: "no-preference" });
  await h.page
    .getByRole("heading", { name: "Investment decisions", exact: true })
    .scrollIntoViewIfNeeded();
  await h.settleVisuals();
  const hiddenDraws = await chart.locator("canvas").getAttribute("data-draw-count");
  await h.page.waitForTimeout(500);
  assert.equal(
    await chart.locator("canvas").getAttribute("data-draw-count"),
    hiddenDraws,
    "offscreen graph suspends GPU draws",
  );
}
async function openLot() {
  await h.page
    .getByRole("heading", {
      name: "Holdings",
      exact: true,
      includeHidden: true,
    })
    .waitFor({ state: "attached" });
  if (await h.page.getByRole("button", { name: /Holding/ }).isVisible()) {
    await h.page.getByRole("button", { name: /Holding/ }).click();
    await h.page.getByRole("option", { name: new RegExp(asset) }).click();
    return;
  }
  await h.page
    .getByRole("listitem")
    .filter({ hasText: asset })
    .getByRole("button", { name: new RegExp(asset) })
    .click();
}
async function verifyRobinhoodReview() {
  await h.visit("/accounts");
  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.getByLabel("Account name").fill(accountName);
  await chooseSelect(h.page, "Account kind", "investment");
  await h.page.getByLabel("Currency", { exact: false }).fill("USD");
  await h.page.getByRole("button", { name: "Save account", exact: true }).click();
  await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  const db = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  const before = db.prepare("SELECT count(*) AS count FROM investment_lots").get().count;
  db.close();
  const mutations = [];
  const transmittedBodies = [];
  h.page.on("request", (request) => {
    if (request.method() !== "POST" || !request.url().includes("/api/")) return;
    transmittedBodies.push(request.postData() ?? "");
    const operations = request.postDataJSON()?.operations;
    if (!Array.isArray(operations) || operations.some((operation) => operation.kind === "mutation"))
      mutations.push(request.url());
  });
  await h.visit("/investments");
  await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
  const review = h.page.getByRole("region", {
    name: "Robinhood activity review",
    exact: true,
  });
  const headers = [
    "Activity Date",
    "Process Date",
    "Settle Date",
    "Instrument",
    "Description",
    "Trans Code",
    "Quantity",
    "Price",
    "Amount",
  ];
  const rows = Array.from({ length: 53 }, (_, i) => [
    "1/2/2028",
    "1/2/2028",
    "1/4/2028",
    i === 0 ? "<img src=x onerror=alert(1)>" : "SYN",
    `Synthetic row ${i + 1}`,
    "Buy",
    "0.125",
    "$16.00",
    "($2.00)",
  ]);
  rows.push(["1/3/2028", "", "", "SYN", "Synthetic sale", "Sell", "0.25", "$16.00", "$4.00"]);
  rows.push(["1/3/2028", "", "", "SYN", "Synthetic unknown event", "SPLIT", "", "", ""]);
  const csv = tableRowsToCsv([headers, ...rows]);
  await review.getByLabel("Robinhood activity CSV", { exact: true }).setInputFiles({
    name: "synthetic-robinhood.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await review.getByText(/synthetic-robinhood.csv · 55 parsed rows/).waitFor();
  await review.getByText(/1 sale entry needs lot allocation/).waitFor();
  await chooseSelect(h.page, "Brokerage account", accountName);
  assert.equal(await review.locator("tbody tr").count(), 50);
  assert.equal(await review.locator("img").count(), 0);
  assert.equal(
    await review.getByRole("cell", { name: "<img src=x onerror=alert(1)>", exact: true }).count(),
    1,
  );
  const header = review.locator("thead");
  assert.equal(await header.evaluate((node) => getComputedStyle(node).position), "sticky");
  for (const [width, colorScheme] of [
    [1180, "light"],
    [820, "dark"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await review.scrollIntoViewIfNeeded();
    assert.equal(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await review.screenshot({
      path: await h.outputPath(`robinhood-activity-${width}-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  await review.getByRole("button", { name: "Next rows", exact: true }).click();
  assert.equal(await review.locator("tbody tr").count(), 5);
  await review.getByText("Needs review", { exact: true }).waitFor();
  const downloading = h.page.waitForEvent("download");
  await header.getByRole("button", { name: "Export CSV", exact: true }).click();
  const downloaded = await downloading;
  assert.equal(await readFile(await downloaded.path(), "utf8"), csv);
  await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await header.getByRole("button", { name: "Copy CSV", exact: true }).click();
  assert.equal(await h.page.evaluate(() => navigator.clipboard.readText()), csv);
  await review.getByLabel("Robinhood activity CSV", { exact: true }).setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("wrong,headers\n1,2"),
  });
  await review.getByText(/Required header.*missing/).waitFor();
  await review.getByText(/synthetic-robinhood.csv · 55 parsed rows/).waitFor();
  assert.deepEqual(mutations, []);
  assert.equal(
    transmittedBodies.some(
      (body) => body.includes("Synthetic row") || body.includes("onerror=alert(1)"),
    ),
    false,
  );
  await review.getByRole("button", { name: "Save report", exact: true }).click();
  await review.getByText(/Report saved for review/).waitFor();
  const receiptDb = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  const savedSource = receiptDb
    .prepare("SELECT id,csv_text FROM robinhood_pending_reports WHERE file_name=?")
    .get("synthetic-robinhood.csv");
  assert.equal(savedSource.csv_text, csv);
  const savedId = savedSource.id;
  receiptDb.close();
  await review.getByRole("button", { name: "Close review", exact: true }).click();
  await review.waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
  assert.equal(await review.getByRole("table").count(), 0);
  await h.page.reload();
  assert.equal(
    await h.page.getByRole("region", { name: "Robinhood activity review", exact: true }).count(),
    0,
  );
  const afterDb = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  assert.equal(
    afterDb.prepare("SELECT count(*) AS count FROM investment_lots").get().count,
    before,
  );
  afterDb.close();
  assert.equal(mutations.length, 1);
  await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
  await chooseSelect(h.page, "Saved reports", /^synthetic-robinhood\.csv · /);
  await review.getByText(/Report saved for review/).waitFor();
  await review.getByText(/synthetic-robinhood.csv · 55 parsed rows/).waitFor();
  assert.equal(await review.locator("tbody tr").count(), 50);
  // Uploading the exact source again uses a different request but preserves one report.
  await review.getByLabel("Robinhood activity CSV", { exact: true }).setInputFiles({
    name: "synthetic-robinhood.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await review.getByRole("button", { name: "Save report", exact: true }).click();
  await review.getByText(/Report saved for review/).waitFor();
  const finalDb = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  assert.equal(
    finalDb
      .prepare("SELECT count(*) AS count FROM robinhood_pending_reports WHERE id=?")
      .get(savedId).count,
    1,
  );
  assert.equal(
    finalDb
      .prepare("SELECT count(*) AS count FROM robinhood_report_requests WHERE report_id=?")
      .get(savedId).count,
    2,
  );
  finalDb.close();
  // A separate complete synthetic source demonstrates both full and partial disposals.
  const importAsset = `RH-SYN-${crypto.randomUUID().slice(0, 8)}`;
  const activationCsv = tableRowsToCsv([
    headers,
    ["1/2/2025", "", "", importAsset, "First purchase", "Buy", "20", "$10.00", "($200.00)"],
    ["2/2/2025", "", "", importAsset, "Second purchase", "Buy", "15", "$10.00", "($150.00)"],
    ["3/2/2025", "", "", importAsset, "Reviewed sale", "Sell", "30", "$12.00", "$360.00"],
  ]);
  await review.getByLabel("Robinhood activity CSV", { exact: true }).setInputFiles({
    name: "synthetic-current-holdings.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(activationCsv),
  });
  await review.getByText(/synthetic-current-holdings.csv · 3 parsed rows/).waitFor();
  await review.getByRole("button", { name: "Save report", exact: true }).click();
  const activation = review.getByRole("region", {
    name: "Activate Robinhood holdings",
    exact: true,
  });
  await activation.getByRole("heading", { name: "Activate holdings", exact: true }).waitFor();
  await activation.getByRole("button", { name: "Add lot allocation", exact: true }).click();
  await chooseSelect(h.page, "Purchase lot", /Row 2 · /);
  await activation.getByRole("textbox", { name: "Quantity", exact: true }).fill("20");
  await activation.getByLabel("Allocated cost basis", { exact: false }).fill("200.00");
  await activation.getByRole("button", { name: "Add lot allocation", exact: true }).click();
  // The shared Select is labelled twice once two allocations are present.
  await activation.getByRole("button", { name: "Purchase lot", exact: false }).last().click();
  await h.page.getByRole("option", { name: /Row 3 · / }).click();
  await activation.getByRole("textbox", { name: "Quantity", exact: true }).last().fill("10");
  await activation.getByLabel("Allocated cost basis", { exact: false }).last().fill("100.00");
  await activation
    .getByRole("checkbox", {
      name: "Use each purchase debit as its acquisition cost basis.",
      exact: true,
    })
    .check();
  for (const [width, colorScheme] of [
    [1180, "light"],
    [820, "dark"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    assert.equal(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await activation.screenshot({
      path: await h.outputPath(`robinhood-activation-${width}-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  await activation.getByRole("button", { name: "Activate holdings", exact: true }).click();
  await review
    .getByText("Holdings updated. 1 remaining lot when this report was applied.", { exact: true })
    .waitFor();
  const activatedDb = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  const activationSource = activatedDb
    .prepare("SELECT id,csv_text FROM robinhood_pending_reports WHERE file_name=?")
    .get("synthetic-current-holdings.csv");
  assert.equal(activationSource.csv_text, activationCsv);
  const rawLots = activatedDb
    .prepare("SELECT lot_json FROM investment_lots WHERE asset_id=? ORDER BY acquired_on")
    .all(importAsset)
    .map((row) => JSON.parse(row.lot_json));
  assert.deepEqual(
    rawLots.map((lot) => lot.quantity.atoms),
    ["20", "15"],
  );
  assert.equal(
    activatedDb
      .prepare("SELECT count(*) AS count FROM investment_sale_allocations WHERE source_report_id=?")
      .get(activationSource.id).count,
    2,
  );
  const activeMetadata = activatedDb
    .prepare("SELECT metadata_json FROM tax_lot_metadata_revisions WHERE lot_id=?")
    .get(`${activationSource.id}:row:3`);
  assert.equal(JSON.parse(activeMetadata.metadata_json).adjustedCostBasis.minor, "5000");
  activatedDb.close();
  await h.page.reload();
  await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
  await chooseSelect(h.page, "Saved reports", /^synthetic-current-holdings\.csv · /);
  await review
    .getByText("Holdings updated. 1 remaining lot when this report was applied.", { exact: true })
    .waitFor();
  assert.equal(
    await review.getByRole("button", { name: "Activate holdings", exact: true }).count(),
    0,
  );
  const currentBook = await h.page.evaluate(async () => {
    const response = await fetch("/api/investments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 1,
        operations: [
          {
            id: "check",
            kind: "query",
            name: "investments",
            args: { householdId: "synthetic-household" },
            select: [],
          },
        ],
      }),
    });
    return (await response.json()).results[0];
  });
  assert.equal(currentBook.ok, true);
  const remainingLots = currentBook.data.book.lots.filter(
    (entry) => entry.lot.assetId === importAsset,
  );
  assert.equal(remainingLots.length, 1);
  assert.deepEqual(remainingLots[0].lot.quantity, { atoms: "5", scale: 0 });
  assert.deepEqual(remainingLots[0].lot.costBasis, {
    currency: "USD",
    minor: "5000",
  });
  const incrementalCsv = tableRowsToCsv([
    headers,
    ["1/2/2025", "", "", importAsset, "First purchase", "Buy", "20.00", "$10.00", "($200.00)"],
    ["2/2/2025", "", "", importAsset, "Second purchase", "Buy", "15.00", "$10.00", "($150.00)"],
    ["3/2/2025", "", "", importAsset, "Reviewed sale", "Sell", "30.00", "$12.00", "$360.00"],
    ["4/2/2025", "", "", importAsset, "New purchase", "Buy", "2", "$10.00", "($20.00)"],
    ["5/2/2025", "", "", importAsset, "New sale", "Sell", "1", "$12.00", "$12.00"],
  ]);
  await review.getByLabel("Robinhood activity CSV", { exact: true }).setInputFiles({
    name: "synthetic-incremental-holdings.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(incrementalCsv),
  });
  await review.getByText(/synthetic-incremental-holdings.csv · 5 parsed rows/).waitFor();
  await review.getByRole("button", { name: "Save report", exact: true }).click();
  await activation
    .getByRole("heading", { name: "Review repeated activity", exact: true })
    .waitFor();
  // Basis confirmation alone must not implicitly duplicate repeated activity.
  await activation
    .getByRole("checkbox", {
      name: "Use each purchase debit as its acquisition cost basis.",
      exact: true,
    })
    .check();
  await activation.getByRole("button", { name: "Activate holdings", exact: true }).click();
  await activation
    .getByText("Choose whether to use exact matches or record those rows separately.", {
      exact: true,
    })
    .waitFor();
  await chooseSelect(h.page, "Repeated activity", /Use exact matches for 3 unambiguous rows/);
  await activation.getByText("1 new purchase · 1 sale", { exact: true }).waitFor();
  await activation.getByRole("button", { name: "Add lot allocation", exact: true }).click();
  await chooseSelect(h.page, "Purchase lot", /2025-02-02 · 5 units remaining/);
  await activation.getByRole("textbox", { name: "Quantity", exact: true }).fill("1");
  await activation.getByLabel("Allocated cost basis", { exact: false }).fill("10.00");
  await activation
    .getByRole("checkbox", {
      name: "Use each purchase debit as its acquisition cost basis.",
      exact: true,
    })
    .check();
  for (const [width, colorScheme] of [
    [1180, "light"],
    [820, "dark"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    assert.equal(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await activation.screenshot({
      path: await h.outputPath(`robinhood-reconciliation-${width}-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  await activation.getByRole("button", { name: "Activate holdings", exact: true }).click();
  await review
    .getByText("Holdings updated. 2 remaining lots when this report was applied.", { exact: true })
    .waitFor();
  const incrementalDb = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  const incrementalSource = incrementalDb
    .prepare("SELECT id FROM robinhood_pending_reports WHERE file_name=?")
    .get("synthetic-incremental-holdings.csv");
  assert.equal(
    incrementalDb
      .prepare("SELECT count(*) AS count FROM robinhood_report_event_links WHERE report_id=?")
      .get(incrementalSource.id).count,
    3,
  );
  assert.equal(
    incrementalDb
      .prepare("SELECT count(*) AS count FROM investment_sale_allocations WHERE source_report_id=?")
      .get(incrementalSource.id).count,
    1,
  );
  assert.deepEqual(
    incrementalDb
      .prepare("SELECT lot_json FROM investment_lots WHERE asset_id=? ORDER BY acquired_on")
      .all(importAsset)
      .map((row) => JSON.parse(row.lot_json).quantity.atoms),
    ["20", "15", "2"],
  );
  const updatedMetadata = incrementalDb
    .prepare(
      "SELECT revision,metadata_json FROM tax_lot_metadata_revisions WHERE lot_id=? ORDER BY revision DESC LIMIT 1",
    )
    .get(`${activationSource.id}:row:3`);
  assert.equal(updatedMetadata.revision, 2);
  assert.equal(JSON.parse(updatedMetadata.metadata_json).adjustedCostBasis.minor, "4000");
  incrementalDb.close();
  await h.page.reload();
  await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
  await chooseSelect(h.page, "Saved reports", /^synthetic-incremental-holdings\.csv · /);
  await review
    .getByText("Holdings updated. 2 remaining lots when this report was applied.", { exact: true })
    .waitFor();
  const updatedBook = await h.page.evaluate(async () => {
    const response = await fetch("/api/investments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 1,
        operations: [
          {
            id: "check",
            kind: "query",
            name: "investments",
            args: { householdId: "synthetic-household" },
            select: [],
          },
        ],
      }),
    });
    return (await response.json()).results[0];
  });
  assert.equal(updatedBook.ok, true);
  const updatedLots = updatedBook.data.book.lots
    .filter((entry) => entry.lot.assetId === importAsset)
    .map((entry) => entry.lot)
    .sort((a, b) => a.acquiredOn.localeCompare(b.acquiredOn));
  assert.deepEqual(
    updatedLots.map((lot) => [lot.quantity, lot.costBasis]),
    [
      [
        { atoms: "4", scale: 0 },
        { currency: "USD", minor: "4000" },
      ],
      [
        { atoms: "2", scale: 0 },
        { currency: "USD", minor: "2000" },
      ],
    ],
  );
  await auth(process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/investments");
  await h.page.getByRole("heading", { name: "Investment decisions", exact: true }).waitFor();
  await h.page
    .getByText(
      "You can review these investment records. An owner or editor can add lots, observations, and rules.",
      { exact: true },
    )
    .waitFor();
  assert.equal(
    await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).count(),
    0,
  );
  h.assertNoErrors();
  console.log(
    "Robinhood activity review: source save/reload/dedup, XSS-safe DOM, pagination/full CSV, invalid-file preservation, explicit sale-lot activation with partial/full disposals, immutable acquisition evidence, remaining holdings after reload, explicit overlap reconciliation and prior-lot sales, read-only hiding, responsive themes passed.",
  );
}

async function verifyRobinhoodHandoff({ evidenceOnly = false } = {}) {
  const ticker = `ZY${crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase()}`;
  const fileName = `synthetic-handoff-${ticker}.csv`;
  await h.visit("/accounts");
  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.getByLabel("Account name").fill(accountName);
  await chooseSelect(h.page, "Account kind", "investment");
  await h.page.getByLabel("Currency", { exact: false }).fill("USD");
  await h.page.getByRole("button", { name: "Save account", exact: true }).click();
  await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  await h.visit("/investments");
  await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
  const review = h.page.getByRole("region", {
    name: "Robinhood activity review",
    exact: true,
  });
  await review.getByLabel("Robinhood activity CSV", { exact: true }).setInputFiles({
    name: fileName,
    mimeType: "text/csv",
    buffer: Buffer.from(
      tableRowsToCsv([
        [
          "Activity Date",
          "Process Date",
          "Settle Date",
          "Instrument",
          "Description",
          "Trans Code",
          "Quantity",
          "Price",
          "Amount",
        ],
        [
          "1/2/2025",
          "",
          "",
          ticker,
          "Synthetic handoff purchase",
          "Buy",
          "2",
          "$10.00",
          "($20.00)",
        ],
      ]),
    ),
  });
  await chooseSelect(h.page, "Brokerage account", accountName);
  await review.getByRole("button", { name: "Save report", exact: true }).click();
  await review
    .getByRole("checkbox", {
      name: "Use each purchase debit as its acquisition cost basis.",
      exact: true,
    })
    .check();
  await review.getByRole("button", { name: "Activate holdings", exact: true }).click();
  await review
    .getByText("Holdings updated. 1 remaining lot when this report was applied.", { exact: true })
    .waitFor();
  await review.getByRole("button", { name: "Review imported holdings", exact: true }).click();
  await review.waitFor({ state: "detached" });
  const holding = h.page.getByRole("article", {
    name: `${ticker} holding decision`,
    exact: true,
  });
  await holding.waitFor();
  await h.page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Selected holding decision",
  );
  const conditionPeer = holding.getByRole("region", {
    name: "Review condition",
    exact: true,
  });
  await conditionPeer
    .getByRole("heading", { name: "No review condition saved", exact: true })
    .waitFor();
  await conditionPeer.getByRole("button", { name: "Add review condition", exact: true }).click();
  const ruleEditor = h.page.locator('[aria-label="Review condition editor"]');
  await ruleEditor.waitFor();
  await h.page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Review condition editor",
  );
  await h.page.setViewportSize({ width: 390, height: 844 });
  await ruleEditor.scrollIntoViewIfNeeded();
  await ruleEditor.screenshot({
    path: await h.outputPath("robinhood-rule-editor-390-dark.png"),
  });
  assert.ok(await ruleEditor.getByRole("button", { name: "Close form", exact: true }).isVisible());
  await h.page.setViewportSize({ width: 1180, height: 853 });
  await ruleEditor.getByRole("button", { name: "Close form", exact: true }).click();
  await h.page.getByRole("button", { name: "Add observed price", exact: true }).click();
  const quoteEditor = h.page.locator('[aria-label="Observed price editor"]');
  await quoteEditor.waitFor();
  await h.page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Observed price editor",
  );
  await quoteEditor.getByRole("textbox", { name: "Unit price", exact: false }).fill("10.005");
  await fillEntryTimestamp(h.page, new Date(Date.now() - 1000).toISOString());
  await quoteEditor
    .getByRole("textbox", { name: "Source", exact: false })
    .fill("Synthetic browser observation");
  await quoteEditor.getByLabel("Delayed observation").check();
  await quoteEditor.getByRole("button", { name: "Save observed quote", exact: true }).click();
  await quoteEditor.waitFor({ state: "detached" });
  const marketSourceAction = holding.getByRole("button", {
    name: "Market source",
    exact: true,
  });
  await marketSourceAction.click();
  const source = h.page.locator("#investment-market-source-details");
  await source.waitFor();
  assert.equal(await source.evaluate((node) => node.open), true);
  const save = source.getByRole("button", {
    name: "Save source link",
    exact: true,
  });
  assert.equal(await save.isDisabled(), true, "a source must be selected explicitly");
  await chooseSelect(h.page, "Choose a source instrument", "US stock or ETF · Alpaca IEX");
  const symbol = source.getByLabel("Stock or ETF symbol", { exact: false });
  assert.equal(await symbol.inputValue(), ticker, "valid imported asset identifier is suggested");
  await symbol.fill("");
  assert.equal(await save.isDisabled(), true, "clearing a suggestion is respected");
  await symbol.fill("ZZEDIT");
  await save.click();
  const collection = h.page.getByRole("status", {
    name: "Market collection status",
    exact: true,
  });
  await collection
    .getByText("ZZEDIT · Alpaca IEX · Waiting for first price", { exact: true })
    .waitFor();
  const db = new DatabaseSync(join(fixture, "household.sqlite"), {
    readOnly: true,
  });
  const mapping = db
    .prepare(
      "SELECT symbol,enabled,revision FROM investment_market_mappings WHERE household_id=? AND asset_id=? ORDER BY revision DESC LIMIT 1",
    )
    .get("synthetic-household", ticker);
  assert.equal(mapping.symbol, "ZZEDIT");
  assert.equal(mapping.enabled, 1);
  assert.equal(mapping.revision, 1);
  db.close();

  const reopenImportedHolding = async () => {
    await h.page.reload();
    await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).click();
    await chooseSelect(
      h.page,
      "Saved reports",
      new RegExp(`^${fileName.replaceAll(".", "\\.")} · `),
    );
    await review.getByRole("button", { name: "Review imported holdings", exact: true }).click();
    await holding.waitFor();
  };
  const recordCollection = (outcome, attemptedAt) => {
    const storage = openStorage({ path: join(fixture, "household.sqlite") });
    try {
      assert.equal(
        storage.investmentMarketMappings().recordCollectionOutcome({
          householdId: "synthetic-household",
          assetId: ticker,
          mappingRevision: 1,
          outcome,
          attemptedAt,
        }),
        true,
      );
    } finally {
      storage.close();
    }
  };
  const failedAt = new Date(Date.now() - 3000).toISOString();
  recordCollection("failed", failedAt);
  await reopenImportedHolding();
  await collection
    .getByText("ZZEDIT · Alpaca IEX · Price request failed", { exact: true })
    .waitFor();
  assert.equal(
    await collection.locator("time").count(),
    1,
    "first failure has no invented successful connection",
  );
  assert.equal(await collection.locator("time").getAttribute("dateTime"), failedAt);
  await collection.screenshot({
    path: await h.outputPath("alpaca-first-collection-failed-1180-dark.png"),
  });

  const seedPrices = (prices) => {
    const storage = openStorage({ path: join(fixture, "household.sqlite") });
    const observedTimes = [];
    try {
      for (const { minutesAgo, minorAtoms } of prices) {
        const observedAt = new Date(Date.now() - minutesAgo * 60_000).toISOString();
        observedTimes.push(observedAt);
        const result = storage.commitInvestmentMarketQuote({
          householdId: "synthetic-household",
          assetId: ticker,
          mappingRevision: 1,
          sourceId: "alpaca-iex-v1",
          quote: {
            assetId: ticker,
            unitPrice: { currency: "USD", minorAtoms, scale: 1 },
            observedAt,
            source: "Alpaca IEX",
            delayed: false,
          },
          receivedAt: observedAt,
        });
        assert.ok(result, "synthetic receipt is committed against the enabled mapping");
      }
    } finally {
      storage.close();
    }
    return observedTimes;
  };
  const firstTimes = seedPrices([{ minutesAgo: 40, minorAtoms: "10005" }]);
  const succeededAt = new Date(Date.now() - 1000).toISOString();
  recordCollection("succeeded", succeededAt);
  await reopenImportedHolding();
  await collection
    .getByText("ZZEDIT · Alpaca IEX · Price feed responded", { exact: true })
    .waitFor();
  assert.equal(await collection.locator("time").count(), 2);
  await holding.getByRole("button", { name: "Market source", exact: true }).click();
  await source.locator("summary").waitFor();
  assert.equal(
    await symbol.inputValue(),
    "ZZEDIT",
    "persisted provider symbol wins over the imported identifier",
  );
  await source.locator("summary").click();
  let history = h.page.getByRole("region", {
    name: "ZZEDIT recorded price history",
    exact: true,
  });
  await history.waitFor();
  await history.getByRole("heading", { name: "Recorded prices", exact: true }).waitFor();
  await history.getByText("1 observation · no trend line", { exact: true }).waitFor();
  await history.getByText("View exact observations", { exact: true }).click();
  assert.equal(
    await history.locator("tbody tr").count(),
    1,
    "singleton history remains inspectable",
  );
  await history.getByText("View exact observations", { exact: true }).click();

  const multiTimes = seedPrices([
    { minutesAgo: 10, minorAtoms: "10015" },
    { minutesAgo: 5, minorAtoms: "10025" },
  ]);
  const laterFailedAt = new Date().toISOString();
  recordCollection("failed", laterFailedAt);
  await reopenImportedHolding();
  await collection
    .getByText("ZZEDIT · Alpaca IEX · Price request failed", { exact: true })
    .waitFor();
  assert.equal(
    await collection.locator("time").nth(1).getAttribute("dateTime"),
    succeededAt,
    "later failure preserves the successful timestamp",
  );
  history = h.page.getByRole("region", {
    name: "ZZEDIT recorded price history",
    exact: true,
  });
  const evidence = h.page.locator("[data-investment-market-evidence]");
  assert.equal(await evidence.count(), 1, "The selected holding has one source/history owner");
  assert.ok(
    await h.page.evaluate(() => {
      const history = document.querySelector('[aria-label="ZZEDIT recorded price history"]');
      const source = document.querySelector("#investment-market-source-details");
      const quantity = document.querySelector('[aria-label="Sale quantity"]');
      return Boolean(
        history &&
        source &&
        quantity &&
        history.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING &&
        history.compareDocumentPosition(quantity) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }),
    "Selected price evidence precedes source management and sale controls",
  );
  await history.getByText("View exact observations", { exact: true }).click();
  const priceTable = history.getByRole("table");
  await priceTable.getByText("USD 10.005", { exact: true }).waitFor();
  await priceTable.getByText("USD 10.015", { exact: true }).waitFor();
  await priceTable.getByText("USD 10.025", { exact: true }).waitFor();
  await history.getByText("View exact observations", { exact: true }).click();
  assert.equal(
    await history.locator("tbody tr").count(),
    3,
    "all receipt-backed points are listed",
  );
  assert.equal(
    await history.locator("div[data-renderer]").locator("svg").nth(1).locator("path").count(),
    2,
    "a gap over fifteen minutes remains a separate chart segment",
  );

  const plot = history.getByRole("application", {
    name: "Inspect ZZEDIT observations by time; use arrow keys",
  });
  const plotBounds = await plot.boundingBox();
  assert.ok(plotBounds);
  await plot.hover({
    position: { x: plotBounds.width * 0.94, y: plotBounds.height * 0.12 },
  });
  const tooltip = history.getByRole("tooltip");
  await tooltip.waitFor();
  assert.ok(
    (await tooltip.textContent())?.includes(multiTimes[1]),
    "edge pointer selects last sample",
  );
  const tooltipBounds = await tooltip.boundingBox();
  const plotElementBounds = await history.locator("div[data-renderer]").boundingBox();
  assert.ok(tooltipBounds && plotElementBounds);
  assert.ok(tooltipBounds.x >= plotElementBounds.x - 1);
  assert.ok(
    tooltipBounds.x + tooltipBounds.width <= plotElementBounds.x + plotElementBounds.width + 1,
  );
  await plot.focus();
  await plot.press("Home");
  await tooltip.waitFor();
  assert.ok((await tooltip.textContent())?.includes(firstTimes[0]));
  assert.match(await tooltip.textContent(), /10\.005/);
  await plot.press("End");
  assert.ok((await tooltip.textContent())?.includes(multiTimes[1]));
  assert.match(await tooltip.textContent(), /10\.025/);
  await plot.press("Escape");
  await tooltip.waitFor({ state: "detached" });

  await history.getByText("View exact observations", { exact: true }).click();
  const table = history.getByRole("table");
  const expectedCsv = tableRowsToCsv(
    await table.locator("tr").evaluateAll((rows) =>
      rows.map((row) =>
        Array.from(row.cells)
          .filter((cell) => !cell.hasAttribute("data-table-actions"))
          .map((cell) => cell.textContent?.trim() ?? ""),
      ),
    ),
  );
  await h.page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const tableActions = history.locator('[role="region"][aria-label="Table data"]');
  const downloadingPrices = h.page.waitForEvent("download");
  await tableActions.getByRole("button", { name: "Export CSV", exact: true }).click();
  const downloadedPrices = await downloadingPrices;
  assert.equal(await readFile(await downloadedPrices.path(), "utf8"), expectedCsv);
  await tableActions.getByRole("button", { name: "Copy CSV", exact: true }).click();
  assert.equal(await h.page.evaluate(() => navigator.clipboard.readText()), expectedCsv);
  await history.getByText("View exact observations", { exact: true }).click();

  for (const [width, colorScheme] of [
    [1180, "light"],
    [820, "dark"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await holding.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await holding.screenshot({
      path: await h.outputPath(`robinhood-first-use-${width}-${colorScheme}-card.png`),
    });
    await history.scrollIntoViewIfNeeded();
    // A readable SVG proves the fallback, not the selected custom GPU pipeline.
    // Acceptance needs the connected holding's actual renderer, at every width.
    await h.page.waitForFunction(() => {
      const region = document.querySelector('[aria-label="ZZEDIT recorded price history"]');
      const plot = region?.querySelector('div[data-renderer="typegpu-slug"]');
      const canvas = plot?.querySelector("canvas");
      return (
        canvas?.dataset.renderer === "typegpu-slug" &&
        !canvas.dataset.rendererError &&
        Number(canvas.dataset.drawCount) > 0 &&
        Number(canvas.dataset.pathCount) > 0
      );
    });
    await history.screenshot({
      path: await h.outputPath(`robinhood-first-use-${width}-${colorScheme}-prices.png`),
    });
    await h.page.screenshot({
      path: await h.outputPath(`investment-evidence-composition-${width}-${colorScheme}.png`),
      fullPage: true,
    });
    await collection.screenshot({
      path: await h.outputPath(`alpaca-collection-status-${width}-${colorScheme}.png`),
    });
    const responsivePlot = await plot.boundingBox();
    assert.ok(responsivePlot);
    await plot.hover({
      position: {
        x: responsivePlot.width * 0.94,
        y: responsivePlot.height * 0.12,
      },
    });
    await tooltip.waitFor();
    const responsiveTooltip = await tooltip.boundingBox();
    assert.ok(responsiveTooltip);
    assert.ok(responsiveTooltip.x >= responsivePlot.x - 1);
    assert.ok(
      responsiveTooltip.x + responsiveTooltip.width <= responsivePlot.x + responsivePlot.width + 1,
    );
    assert.ok(responsiveTooltip.y >= responsivePlot.y - 1);
    assert.ok(
      responsiveTooltip.y + responsiveTooltip.height <=
        responsivePlot.y + responsivePlot.height + 1,
    );
    await history.screenshot({
      path: await h.outputPath(`robinhood-first-use-${width}-${colorScheme}-inspection.png`),
    });
    await plot.press("Escape");
  }

  await history.scrollIntoViewIfNeeded();
  await holding.getByRole("button", { name: "Market source", exact: true }).click();
  await source.getByRole("button", { name: "Pause collection", exact: true }).click();
  await h.page
    .getByText("Collection is paused; saved observations remain available.", {
      exact: true,
    })
    .waitFor();
  await reopenImportedHolding();
  assert.equal(
    await collection.count(),
    0,
    "paused mapping does not show an old active request status",
  );
  history = h.page.getByRole("region", {
    name: "ZZEDIT recorded price history",
    exact: true,
  });
  await history.getByText("Collection paused", { exact: false }).waitFor();
  await history.getByText("View exact observations", { exact: true }).click();
  assert.equal(
    await history.locator("tbody tr").count(),
    3,
    "pausing collection retains saved history",
  );
  const persistedStorage = openStorage({
    path: join(fixture, "household.sqlite"),
  });
  try {
    const pausedMapping = persistedStorage
      .investmentMarketMappings()
      .get("synthetic-household", ticker);
    assert.equal(pausedMapping?.enabled, false);
    assert.equal(pausedMapping?.revision, 2);
  } finally {
    persistedStorage.close();
  }

  if (evidenceOnly) {
    const storage = openStorage({ path: join(fixture, "household.sqlite") });
    let lotId;
    try {
      lotId = storage
        .getInvestmentBook("synthetic-household")
        .lots.find(({ lot }) => lot.assetId === ticker)?.lot.id;
    } finally {
      storage.close();
    }
    assert.ok(lotId);
    await auth(process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await h.visit(`/investments?lot=${encodeURIComponent(lotId)}`);
    await holding.waitFor();
    await history.getByText("Collection paused", { exact: false }).waitFor();
    await source.locator("summary").click();
    assert.equal(
      await source.getByRole("button", { name: /Save source|Resume collection/ }).count(),
      0,
    );
    assert.equal(await source.getByLabel("Alpaca key ID", { exact: false }).count(), 0);
    await source.locator("summary").click();
    await h.page.addInitScript(() =>
      Object.defineProperty(navigator, "gpu", { configurable: true, value: undefined }),
    );
    await h.page.reload();
    await history.scrollIntoViewIfNeeded();
    await history.locator('div[data-renderer="svg-fallback"]').waitFor();
    await history.getByText("View exact observations", { exact: true }).click();
    assert.equal(await history.locator("tbody tr").count(), 3);
    await history.getByText("View exact observations", { exact: true }).click();
    await h.page.emulateMedia({ colorScheme: "light" });
    await h.settleVisuals();
    await history.screenshot({
      path: await h.outputPath("investment-evidence-fallback-390-light.png"),
    });
    h.assertNoErrors();
    console.log(
      "PASS selected holding evidence: Robinhood activation, source focus/mapping, exact receipt persistence, chart-before-sale order, TypeGPU inspection/CSV at three widths, pause/reload, read-only and separate SVG fallback.",
    );
    return;
  }

  // Explicitly review the imported stock's tax profile; neither the import nor a
  // saved signal may silently change its remaining quantity or acquisition basis.
  await h.page.getByRole("button", { name: "Tax details", exact: true }).click();
  const taxEditor = h.page.locator('[aria-label="Holding tax editor"]');
  await taxEditor.waitFor();
  await chooseSelect(h.page, "Asset tax profile", "Taxable security");
  await taxEditor
    .getByRole("textbox", { name: "Source", exact: false })
    .fill("Synthetic reviewed Robinhood stock");
  await taxEditor.getByRole("button", { name: "Save tax details", exact: true }).click();
  await taxEditor.waitFor({ state: "detached" });
  await conditionPeer.getByRole("button", { name: "Add review condition", exact: true }).click();
  await ruleEditor.waitFor();
  await h.page.waitForFunction(
    () => document.activeElement?.getAttribute("aria-label") === "Review condition editor",
  );
  await chooseSelect(h.page, "Condition", "Price at or above");
  await ruleEditor.getByLabel("Price threshold", { exact: false }).fill("10");
  await ruleEditor.getByLabel("Review fraction (%)", { exact: false }).fill("50");
  await ruleEditor.getByRole("button", { name: "Add review condition", exact: true }).click();
  await ruleEditor.waitFor({ state: "detached" });
  await holding.getByText("Review condition met", { exact: true }).waitFor();
  const reviewedStorage = openStorage({
    path: join(fixture, "household.sqlite"),
  });
  let savedLotId;
  let savedRuleId;
  try {
    const book = reviewedStorage.getInvestmentBook("synthetic-household");
    const imported = book.lots.find(({ lot }) => lot.assetId === ticker);
    assert.ok(imported);
    savedLotId = imported.lot.id;
    assert.equal(imported.lot.quantity.atoms, "2");
    assert.equal(imported.lot.costBasis.minor, "2000");
    const metadata = reviewedStorage
      .listTaxLotMetadata("synthetic-household")
      .find(({ metadata }) => metadata.lotId === savedLotId);
    assert.ok(metadata);
    assert.equal(metadata.metadata.assetTaxProfile, "taxable-security");
    assert.equal(metadata.metadata.adjustedCostBasis.minor, "2000");
    assert.equal(metadata.metadata.source, "Synthetic reviewed Robinhood stock");
    const rule = book.rules.find(({ rule }) => rule.lotId === savedLotId);
    assert.ok(rule);
    savedRuleId = rule.rule.id;
  } finally {
    reviewedStorage.close();
  }
  await h.visit("/plan");
  const signals = h.page.getByRole("region", {
    name: "Investment signals",
    exact: true,
  });
  const importedSignal = signals.getByRole("link").filter({ hasText: ticker });
  await importedSignal.waitFor();
  const signalUrl = new URL(await importedSignal.getAttribute("href"), h.url);
  assert.equal(signalUrl.searchParams.get("lot"), savedLotId);
  assert.equal(signalUrl.searchParams.get("rule"), savedRuleId);
  await h.page.getByRole("link", { name: /Continue setup/ }).waitFor();
  assert.equal(await h.page.getByText("Household available spending", { exact: true }).count(), 0);
  await signals.screenshot({
    path: await h.outputPath("robinhood-imported-plan-signal-390-dark.png"),
  });
  await h.page.reload();
  await importedSignal.waitFor();
  await importedSignal.click();
  await holding.waitFor();
  await holding.getByText("Review condition met", { exact: true }).waitFor();
  await h.page.reload();
  await holding.waitFor();
  await holding.getByText("Review condition met", { exact: true }).waitFor();
  await verifyPortfolioMix();
  await auth(process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/investments");
  await h.page.getByRole("heading", { name: "Investment decisions", exact: true }).waitFor();
  await h.page
    .getByText(
      "You can review these investment records. An owner or editor can add lots, observations, and rules.",
      { exact: true },
    )
    .waitFor();
  assert.equal(
    await h.page.getByRole("button", { name: "Review Robinhood CSV", exact: true }).count(),
    0,
  );
  h.assertNoErrors();
  console.log(
    "Robinhood handoff: activation opens the correct holding; nearby rule/quote/source actions, exact receipt-backed history and chart inspection/CSV pass. Explicit tax-profile review and a saved rule retain imported quantity/basis; the Plan signal works before paycheck setup and survives reload/link handoff. Read-only import controls remain unavailable.",
  );
}

try {
  if (process.env.YACHT_INVESTMENT_TEST_SLICE === "selection-lifecycle") {
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await h.visit("/investments");
    for (let cycle = 0; cycle < 3; cycle += 1) {
      const comparison = h.page.getByRole("region", { name: "Price comparison", exact: true });
      await comparison.waitFor();
      const choice = comparison.getByRole("button").first();
      await choice.click();
      await h.page.waitForFunction(
        (button) => button.getAttribute("aria-pressed") === "true",
        await choice.elementHandle(),
      );
      await choice.press("Escape");
      assert.equal(await choice.getAttribute("aria-pressed"), "false");
      h.assertNoErrors();
      await h.page.getByRole("link", { name: "Plan", exact: true }).first().click();
      await h.page.getByRole("heading", { name: "Plan", exact: true, level: 1 }).waitFor();
      await h.page.getByRole("link", { name: "Investments", exact: true }).first().click();
      await h.page
        .getByRole("heading", { name: "Investment decisions", exact: true, level: 1 })
        .waitFor();
    }
    await h.page.reload();
    await h.page.getByRole("region", { name: "Price comparison", exact: true }).waitFor();
    h.assertNoErrors();
    console.log(
      "Selection lifecycle: initial load, repeated route return, pin/Escape, and reload pass.",
    );
  } else if (process.env.YACHT_INVESTMENT_TEST_SLICE === "portfolio-mix") {
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await h.visit("/investments");
    await verifyPortfolioMix();
    await auth(process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await h.visit("/investments");
    const mix = h.page.getByRole("region", {
      name: "Priced holdings",
      exact: true,
    });
    await mix.waitFor();
    await mix.getByRole("button", { name: /MIX-/ }).first().click();
    await h.page
      .getByText(
        "You can review these investment records. An owner or editor can add lots, observations, and rules.",
        { exact: true },
      )
      .waitFor();
    h.assertNoErrors();
    console.log(
      "Portfolio graph: exact current-value aggregation, incomplete-price coverage, TypeGPU draws at desktop/tablet/phone widths, segment and Other selection, CSV export, idle/hidden/reduced-motion suspension, and read-only selection pass.",
    );
  } else if (process.env.YACHT_INVESTMENT_TEST_SLICE === "recorded-evidence") {
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await verifyRobinhoodHandoff({ evidenceOnly: true });
  } else if (process.env.YACHT_INVESTMENT_TEST_SLICE === "sale-availability") {
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await verifySaleEstimateAvailability();
  } else if (process.env.YACHT_INVESTMENT_TEST_SLICE === "robinhood-handoff") {
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await verifyRobinhoodHandoff();
  } else if (process.env.YACHT_INVESTMENT_TEST_SLICE === "robinhood") {
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await verifyRobinhoodReview();
  } else {
    await h.page.clock.install({ time: new Date() });
    await auth(process.env.YACHT_TEST_OWNER_COOKIE);
    await h.visit("/accounts");
    await h.page.getByRole("button", { name: "Add account", exact: true }).click();
    await h.page.getByLabel("Account name").fill(accountName);
    await chooseSelect(h.page, "Account kind", "investment");
    await h.page.getByLabel("Currency", { exact: false }).fill("USD");
    await h.page.getByRole("button", { name: "Save account", exact: true }).click();
    await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
    await h.visit("/investments");
    const assumptionsPanel = await createReviewedTaxAssumptions(h.page, accountName);
    await assumptionsPanel.getByRole("button", { name: "View/edit", exact: true }).click();
    assert.equal(
      await assumptionsPanel.getByLabel("Short-term rate", { exact: true }).inputValue(),
      "22.35",
    );
    assert.equal(
      await assumptionsPanel.getByLabel("Long-term rate", { exact: true }).inputValue(),
      "15.50",
    );
    for (const [width, height] of [
      [1180, 820],
      [820, 1180],
      [390, 844],
    ]) {
      await h.page.setViewportSize({ width, height });
      await assumptionsPanel.scrollIntoViewIfNeeded();
      await h.page.screenshot({
        path: await h.outputPath(`tax-assumptions-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    }
    await h.page.emulateMedia({ colorScheme: "light" });
    await h.page.screenshot({
      path: await h.outputPath("tax-assumptions-light-390.png"),
      fullPage: true,
      animations: "disabled",
    });
    await h.page.emulateMedia({ colorScheme: "dark" });
    await h.page.setViewportSize({ width: 1180, height: 820 });
    await h.page.getByRole("button", { name: "Tax assumptions", exact: true }).click();
    await h.page.getByRole("button", { name: "Add lot", exact: true }).click();
    await h.page.getByLabel("Asset identifier", { exact: false }).fill(asset);
    await fillCalendarDate(h.page, "Acquired on", "2026-01-15");
    await h.page.getByLabel("Cost basis currency", { exact: false }).fill("USD");
    await h.page.getByLabel("Quantity", { exact: false }).fill("12.5");
    await h.page.getByLabel("Total cost basis", { exact: false }).fill("1250");
    await h.page.getByRole("button", { name: "Save lot", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save lot", exact: true })
      .waitFor({ state: "detached" });
    await h.page.getByRole("button", { name: "Tax details", exact: true }).click();
    await chooseSelect(h.page, "Account", accountName);
    await chooseSelect(h.page, "Asset tax profile", "Other");
    await h.page.getByLabel("Adjusted basis", { exact: false }).fill("1300");
    await h.page
      .getByRole("textbox", { name: "Source", exact: false })
      .fill("Synthetic corrected statement");
    for (const width of [1180, 390]) {
      await h.page.setViewportSize({ width, height: 844 });
      await h.page
        .getByRole("button", { name: "Save tax details", exact: true })
        .scrollIntoViewIfNeeded();
      await h.page.screenshot({
        path: await h.outputPath(`tax-details-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    }
    await h.page.setViewportSize({ width: 1180, height: 820 });
    await h.page.getByRole("button", { name: "Save tax details", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save tax details", exact: true })
      .waitFor({ state: "detached" });
    await h.page.getByText("Synthetic corrected statement", { exact: true }).waitFor();
    await h.page.getByRole("button", { name: "Tax details", exact: true }).click();
    await h.page.getByLabel("Adjusted basis", { exact: false }).fill("1325");
    await h.page.getByRole("button", { name: "Save tax details", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save tax details", exact: true })
      .waitFor({ state: "detached" });
    assert.ok((await h.page.locator("main").innerText()).includes("1,325"));
    await addQuote("150");
    await h.page.getByRole("button", { name: "Add review condition", exact: true }).click();
    await chooseSelect(h.page, "Condition", "Cost basis multiple");
    await h.page.getByRole("textbox", { name: "Cost basis multiple", exact: false }).fill("2");
    await h.page.getByLabel("Review fraction (%)", { exact: false }).fill("25");
    const ruleForm = h.page
      .locator("form")
      .filter({ has: h.page.getByRole("group", { name: "Lot review rule" }) });
    await ruleForm.getByRole("button", { name: "Add review condition", exact: true }).click();
    await ruleForm.waitFor({ state: "detached" });
    await h.page.getByText("Condition not met", { exact: true }).waitFor();
    const canvas = h.page.locator("[data-price-ladder] canvas");
    await canvas.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(
      () => Number(document.querySelector("[data-price-ladder] canvas")?.dataset.drawCount) > 0,
    );
    await h.page.getByRole("button", { name: /Your threshold: USD 200/ }).click();
    assert.equal(
      await h.page
        .getByRole("button", { name: /Your threshold: USD 200/ })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await h.page
        .getByRole("button", { name: "Your threshold USD 200.00", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    await h.page.getByRole("button", { name: /Inspect Your threshold: USD 200/ }).press("Escape");
    assert.equal(
      await h.page
        .getByRole("button", { name: "Your threshold USD 200.00", exact: true })
        .getAttribute("aria-pressed"),
      "false",
    );
    await addQuote("200");
    await h.page.getByText("Review condition met", { exact: true }).waitFor();
    assert.equal(signal()?.status, "met");
    assert.equal(signal()?.episode, 1);
    const estimateForm = h.page.getByRole("group", {
      name: "After-tax sale estimate",
      exact: true,
    });
    await fillCalendarDate(h.page, "Planned sale date", "2026-09-29");
    await estimateForm.getByLabel("Estimated fees", { exact: false }).fill("0");
    await estimateForm.getByRole("button", { name: "Estimate after tax", exact: true }).click();
    await estimateForm
      .getByRole("status", { name: "Sale estimate result", exact: true })
      .getByText("Holding-period evidence is required.", { exact: true })
      .waitFor();
    await h.page.getByRole("button", { name: "Tax details", exact: true }).click();
    await openDisclosure(h.page, "Holding-period evidence (optional)");
    await chooseSelect(h.page, "Evidence source", /revision 2/);
    await fillCalendarDate(h.page, "Eligible long-term on", "2026-09-01");
    await h.page.getByRole("button", { name: "Save tax details", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save tax details", exact: true })
      .waitFor({ state: "detached" });
    await h.page.getByText(/Source:.*Revision \d+/).waitFor();
    await fillCalendarDate(h.page, "Planned sale date", "2026-09-29");
    await estimateForm.getByLabel("Estimated fees", { exact: false }).fill("0");
    await estimateForm.getByRole("button", { name: "Estimate after tax", exact: true }).click();
    await estimateForm
      .getByRole("status", { name: "Sale estimate result", exact: true })
      .getByText("USD 45.54", { exact: true })
      .waitFor();
    await estimateForm
      .getByRole("status", { name: "Sale estimate result", exact: true })
      .getByText("USD 579.46", { exact: true })
      .waitFor();
    assert.ok((await h.page.locator("main").innerText()).includes("3.125"));
    assert.ok((await h.page.locator("main").innerText()).includes("625"));
    const proposal = h.page.getByRole("region", {
      name: "Review proposal",
      exact: true,
    });
    await proposal.locator("summary").filter({ hasText: "Calculation details" }).click();
    assert.ok((await proposal.innerText()).includes("USD 331.25"));
    assert.ok((await proposal.innerText()).includes("USD 993.75"));
    assert.match(await proposal.innerText(), /revision \d+/i);
    assert.ok((await proposal.innerText()).includes("Fees"));
    await h.page.setViewportSize({ width: 390, height: 844 });
    await proposal.screenshot({
      path: await h.outputPath("sale-basis-390.png"),
      animations: "disabled",
    });
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await proposal.locator("summary").filter({ hasText: "Calculation details" }).click();
    await proposal.screenshot({
      path: await h.outputPath("sale-summary-390.png"),
      animations: "disabled",
    });
    await h.page.setViewportSize({ width: 1180, height: 820 });
    await canvas.scrollIntoViewIfNeeded();
    await h.page.waitForTimeout(250);
    const settledDraws = await canvas.getAttribute("data-draw-count");
    await h.page.waitForTimeout(250);
    assert.equal(await canvas.getAttribute("data-draw-count"), settledDraws);
    await h.page.getByText("Record a decision", { exact: true }).click();
    assert.equal(await h.page.getByRole("radio", { name: /Keep holding/ }).isChecked(), false);
    await h.page.getByRole("radio", { name: /Keep holding/ }).check();
    await h.page
      .getByLabel("Note", { exact: true })
      .fill("Synthetic decision: retain this lot while reviewing goals.");
    await h.page.getByRole("button", { name: "Save decision", exact: true }).click();
    const history = h.page.getByRole("region", { name: "Decision history" });
    await history.locator("summary").first().waitFor();
    assert.equal(
      signal()?.acknowledged,
      1,
      "saved decision atomically acknowledges the current episode",
    );
    await history.locator("summary").first().click();
    assert.ok((await history.innerText()).includes("USD 625.00"));
    await addQuote("150");
    await h.page.getByText("Condition not met", { exact: true }).waitFor();
    assert.equal(signal()?.status, "not-met");
    assert.equal(signal()?.acknowledged, 0);
    assert.ok((await history.innerText()).includes("USD 200"));
    assert.ok((await history.innerText()).includes("USD 625.00"));
    await h.page.getByText("Record a decision", { exact: true }).click();
    assert.equal(await h.page.getByRole("radio", { name: /Consider a sale/ }).isDisabled(), true);
    for (const [width, height] of [
      [1180, 820],
      [820, 1180],
      [390, 844],
    ]) {
      await h.page.setViewportSize({ width, height });
      await h.page.locator("[data-price-ladder]").scrollIntoViewIfNeeded();
      await h.page
        .getByRole("heading", { name: "Investment decisions", exact: true })
        .scrollIntoViewIfNeeded();
      await h.settleVisuals();
      await h.page.screenshot({
        path: await h.outputPath(`investment-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      );
    }
    await h.page.emulateMedia({ colorScheme: "light" });
    await h.page.screenshot({
      path: await h.outputPath("investment-light-390.png"),
      fullPage: true,
      animations: "disabled",
    });
    await h.page.reload();
    await openLot();
    await h.page.getByText("Synthetic corrected statement", { exact: true }).waitFor();
    if (await h.page.getByRole("button", { name: /Review condition/ }).count()) {
      await h.page.getByRole("button", { name: /Review condition/ }).click();
      await h.page.getByRole("option", { name: /2× basis/ }).click();
    }
    await h.page.getByText("Condition not met", { exact: true }).waitFor();
    await history.locator("summary").first().click();
    assert.ok((await history.innerText()).includes("USD 625.00"));
    assert.ok((await history.innerText()).includes("Synthetic decision: retain this lot"));
    // Goal policy: explicit authorized currency, create/save, reload, and formatted amounts.
    await h.page.getByRole("button", { name: "Goals", exact: true }).click();
    const goalsPanel = h.page.getByRole("region", {
      name: "Goal policy",
      exact: true,
    });
    await goalsPanel
      .getByRole("group", { name: "No goal policy saved", exact: true })
      .or(goalsPanel.getByText("Mortgage payoff", { exact: true }))
      .waitFor();
    if (
      await goalsPanel.getByRole("group", { name: "No goal policy saved", exact: true }).count()
    ) {
      await goalsPanel.getByRole("button", { name: "Add goals", exact: true }).click();
      await chooseSelect(h.page, "Policy currency", "USD");
      await goalsPanel.getByRole("button", { name: "Add goal", exact: true }).click();
      await fillCalendarDate(h.page, "As of", "2026-09-30");
      await goalsPanel.getByLabel("Label", { exact: true }).fill("Mortgage payoff");
      await goalsPanel.getByRole("textbox", { name: "Target", exact: true }).fill("10000");
      await fillCalendarDate(h.page, "Target date", "2030-01-01");
      await goalsPanel.getByLabel("Target source", { exact: true }).fill("Synthetic browser goal");
      await goalsPanel.getByRole("textbox", { name: "Already allocated", exact: true }).fill("0");
      await goalsPanel
        .getByRole("textbox", {
          name: "Protected reserve shortfall",
          exact: true,
        })
        .fill("0");
      await goalsPanel
        .getByLabel("Allocation source", { exact: true })
        .fill("Synthetic allocation evidence");
      await goalsPanel
        .getByLabel("Reserve source", { exact: true })
        .fill("Synthetic reserve evidence");
      await goalsPanel.getByRole("button", { name: "Save policy", exact: true }).click();
    }
    await goalsPanel.getByText("Mortgage payoff", { exact: true }).waitFor();
    // Normalize this disposable synthetic policy so repeated runs assert the same
    // exact allocation rather than accepting whichever old fixture was present.
    await goalsPanel.getByRole("button", { name: "Edit goals", exact: true }).click();
    await goalsPanel.getByRole("textbox", { name: "Target", exact: true }).fill("10000");
    await goalsPanel.getByRole("textbox", { name: "Already allocated", exact: true }).fill("0");
    await goalsPanel
      .getByRole("textbox", {
        name: "Protected reserve shortfall",
        exact: true,
      })
      .fill("100");
    await goalsPanel.getByRole("button", { name: "Save policy", exact: true }).click();
    await goalsPanel.getByRole("button", { name: "Edit goals", exact: true }).waitFor();
    assert.match(await goalsPanel.innerText(), /USD [\d,]+\.\d{2}/);
    assert.ok(!(await goalsPanel.innerText()).includes("USD 10000"));
    await h.page.reload();
    await h.page.getByRole("button", { name: "Goals", exact: true }).click();
    const reloadedGoals = h.page.getByRole("region", {
      name: "Goal policy",
      exact: true,
    });
    await reloadedGoals.getByText("Mortgage payoff", { exact: true }).waitFor();
    assert.match(await reloadedGoals.innerText(), /USD [\d,]+\.\d{2}/);
    await h.page.getByRole("button", { name: "Goals", exact: true }).click();
    await openLot();
    if (await h.page.getByRole("button", { name: "Save tax details", exact: true }).count()) {
      await h.page.getByRole("button", { name: "Save tax details", exact: true }).click();
      await h.page
        .getByRole("button", { name: "Save tax details", exact: true })
        .waitFor({ state: "detached" });
    }
    if (await h.page.getByRole("button", { name: /Review condition/ }).count()) {
      await h.page.getByRole("button", { name: /Review condition/ }).click();
      await h.page.getByRole("option", { name: /2× basis/ }).click();
    }
    await addQuote("200");
    await h.page.getByText("Review condition met", { exact: true }).waitFor();
    await fillCalendarDate(h.page, "Planned sale date", "2026-09-30");
    await estimateForm.getByLabel("Estimated fees", { exact: false }).fill("0");
    await estimateForm.getByRole("button", { name: "Estimate after tax", exact: true }).click();
    const comparison = h.page.getByRole("region", {
      name: "Compare toward",
      exact: true,
    });
    await comparison.getByRole("group", { name: "Goal alternatives", exact: true }).waitFor();
    const mortgageAlternative = comparison.getByRole("button", {
      name: /Mortgage payoff/,
    });
    await mortgageAlternative.click();
    assert.equal(await mortgageAlternative.getAttribute("aria-pressed"), "true");
    await comparison.getByText("Reserved first", { exact: true }).waitFor();
    await comparison.getByText("Toward goal", { exact: true }).waitFor();
    await comparison.getByText("Remainder", { exact: true }).waitFor();
    await comparison.getByText("Goal still needed", { exact: true }).waitFor();
    await comparison.getByText("Reserve still needed", { exact: true }).waitFor();
    for (const [label, amount] of [
      ["Reserved first", "USD 100.00"],
      ["Toward goal", "USD 479.46"],
      ["Remainder", "USD 0.00"],
      ["Goal still needed", "USD 9,520.54"],
      ["Reserve still needed", "USD 0.00"],
    ]) {
      assert.equal(
        await comparison.getByText(label, { exact: true }).locator("..").innerText(),
        `${label.toUpperCase()}\n${amount}`,
      );
    }
    assert.match(await comparison.innerText(), /Goal evidence as of .* revision \d+/);
    assert.ok((await comparison.innerText()).includes("Proposed comparison"));
    await comparison.screenshot({
      path: await h.outputPath("goal-comparison-390.png"),
      animations: "disabled",
    });
    await h.page.getByRole("button", { name: "Edit rule", exact: true }).click();
    const ruleDraft = h.page.getByRole("textbox", {
      name: "Cost basis multiple",
      exact: true,
    });
    await ruleDraft.fill("3");
    await h.page.clock.fastForward(901_000);
    assert.equal(await ruleDraft.inputValue(), "3");
    await h.page.getByRole("button", { name: "Close form", exact: true }).click();
    await h.page.getByText("Quote needs refresh", { exact: true }).waitFor();
    await estimateForm.getByText("Fresh price needed.", { exact: true }).waitFor();
    assert.equal(await estimateForm.locator("form").count(), 0);
    assert.equal(
      await estimateForm.getByRole("button", { name: "Estimate after tax", exact: true }).count(),
      0,
      "Stale prices remove the sale editor instead of leaving a disabled form in the page.",
    );
    const recordedHistory = estimateForm
      .locator("details")
      .filter({ hasText: "Recorded comparison history" });
    await recordedHistory.locator("summary").click();
    assert.ok((await recordedHistory.innerText()).includes("2026-09-30"));
    await recordedHistory.locator("summary").click();
    console.log("Saved investment evidence expires in place and preserves an open rule draft");
    await auth(process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await h.visit("/investments");
    await h.page.getByRole("button", { name: "Goals", exact: true }).click();
    const readerGoals = h.page.getByRole("region", {
      name: "Goal policy",
      exact: true,
    });
    await readerGoals.getByText("Mortgage payoff", { exact: true }).waitFor();
    assert.equal(
      await readerGoals.getByRole("button", { name: "Edit goals", exact: true }).count(),
      0,
    );
    assert.equal(
      await readerGoals.getByRole("button", { name: "Add goals", exact: true }).count(),
      0,
    );
    await h.page.getByRole("button", { name: "Tax assumptions", exact: true }).click();
    assert.equal(
      await assumptionsPanel.getByRole("button", { name: "Add assumptions", exact: true }).count(),
      0,
    );
    await chooseSelect(h.page, "Saved assumptions", new RegExp(accountName));
    await assumptionsPanel.getByRole("button", { name: "View assumptions", exact: true }).click();
    assert.equal(
      await assumptionsPanel
        .getByRole("button", { name: "Save tax assumptions", exact: true })
        .isDisabled(),
      true,
    );
    await h.page.getByRole("button", { name: "Tax assumptions", exact: true }).click();
    await openLot();
    const readerEstimate = h.page.getByRole("group", {
      name: "After-tax sale estimate",
      exact: true,
    });
    await readerEstimate.getByText("Fresh price needed.", { exact: true }).waitFor();
    assert.equal(await readerEstimate.locator("form").count(), 0);
    assert.equal(
      await readerEstimate.getByRole("button", { name: "Estimate after tax", exact: true }).count(),
      0,
    );
    const readerHistory = readerEstimate
      .locator("details")
      .filter({ hasText: "Recorded comparison history" });
    await readerHistory.locator("summary").click();
    assert.ok((await readerHistory.innerText()).includes("2026-09-30"));
    assert.equal(
      await h.page.getByRole("button", { name: "Add lot", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await h.page.getByRole("button", { name: "Add observed price", exact: true }).isDisabled(),
      true,
    );
    assert.equal(
      await h.page.getByRole("button", { name: "Tax details", exact: true }).isDisabled(),
      true,
    );
    await h.page.getByText("Synthetic corrected statement", { exact: true }).waitFor();
    h.assertNoErrors();
    console.log(
      "Investments: tax assumption draft/review revisions, sourced exact rates, and account-linked tax detail saves and revision update, lot/quote/rule saves, exact fractional proposal, reload, read-only, shared GPU inspection, and responsive views passed.",
    );
  }
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("investment-failure.png"),
    fullPage: true,
    animations: "disabled",
  });
  throw error;
} finally {
  await h.close();
}
