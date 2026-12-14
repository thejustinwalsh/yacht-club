import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect, fillCalendarDate } from "./form-controls.mjs";
import { startProductionWorkflows } from "../../packages/server/production-workflows.ts";

const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
if (!fixture?.includes("yacht-club-auth-test."))
  throw new Error("Use the disposable synthetic fixture.");
const databasePath = join(fixture, "household.sqlite");
const h = await openHarness({ viewport: { width: 1180, height: 850 }, colorScheme: "light" });
h.page.setDefaultTimeout(20000);
const asset = `synthetic-btc-${crypto.randomUUID().slice(0, 8)}`;
let worker;
let marketRequests = 0;
h.page.on("request", (request) => {
  if (new URL(request.url()).pathname === "/api/markets") marketRequests++;
});
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/investments");
  const session = await h.page.evaluate(async () => (await fetch("/api/session")).json());
  assert.equal(session.householdId, "synthetic-household");
  await h.page.getByRole("button", { name: "Add lot", exact: true }).click();
  await h.page.getByLabel("Asset identifier", { exact: false }).fill(asset);
  await fillCalendarDate(h.page, "Acquired on", "2026-01-15");
  await h.page.getByLabel("Cost basis currency", { exact: false }).fill("USD");
  await h.page.getByLabel("Quantity", { exact: false }).fill("0.01");
  await h.page.getByLabel("Total cost basis", { exact: false }).fill("500");
  await h.page.getByRole("button", { name: "Save lot", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save lot", exact: true })
    .waitFor({ state: "detached" });
  const disclosure = h.page
    .locator("details")
    .filter({ has: h.page.locator("summary").filter({ hasText: "Market source" }) });
  await disclosure.locator("summary").click();
  const sourceSelect = h.page.getByRole("button", { name: /Choose a source instrument/ });
  await sourceSelect.waitFor();
  assert.match(await sourceSelect.innerText(), /Choose|Select/);
  assert.equal(
    await h.page.locator("[data-market-panel]").count(),
    0,
    "unmapped holding has no unrelated market chart",
  );
  assert.equal(marketRequests, 0, "unmapped holding does not request BTC data");
  await chooseSelect(h.page, "Choose a source instrument", "Bitcoin · USD");
  await disclosure.getByRole("button", { name: "Save source link", exact: true }).click();
  await disclosure.getByText("Collection enabled", { exact: false }).waitFor();
  const market = h.page.locator('[data-market-panel="BTC-USD"]');
  await market.scrollIntoViewIfNeeded();
  await market.getByRole("heading", { name: "Bitcoin", exact: true }).waitFor();
  await market.getByRole("application").waitFor();
  assert.ok(marketRequests > 0, "explicit linked source loads market chart");
  const readMapping = () => {
    const db = new DatabaseSync(databasePath);
    try {
      return db
        .prepare(
          "SELECT * FROM investment_market_mappings WHERE household_id=? AND asset_id=? ORDER BY revision DESC LIMIT 1",
        )
        .get("synthetic-household", asset);
    } finally {
      db.close();
    }
  };
  assert.equal(readMapping().revision, 1);
  assert.equal(readMapping().enabled, 1);
  // Same container worker entrypoint, real public source, no private holdings/credentials.
  worker = await startProductionWorkflows({ YACHT_DATABASE_PATH: databasePath });
  const deadline = Date.now() + 90000;
  let receipt;
  while (Date.now() < deadline) {
    const db = new DatabaseSync(databasePath);
    try {
      receipt = db
        .prepare(
          "SELECT r.mapping_revision,q.quote_json FROM investment_market_quote_receipts r JOIN investment_quotes q ON q.household_id=r.household_id AND q.id=r.quote_id WHERE r.household_id=? AND r.asset_id=?",
        )
        .get("synthetic-household", asset);
    } finally {
      db.close();
    }
    if (receipt) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(receipt, "real public observation persisted by production worker");
  const quote = JSON.parse(receipt.quote_json);
  assert.ok(["Gemini", "Coinbase Exchange"].includes(quote.source));
  assert.equal(receipt.mapping_revision, 1);
  assert.equal(quote.assetId, asset);
  // Wait for the visible product's normal background refresh, not a fabricated UI response.
  await h.page
    .getByRole("article", { name: `${asset} holding decision`, exact: true })
    .getByText(quote.source, { exact: false })
    .waitFor({ timeout: 75000 });
  console.log("PASS public observation persisted and visible holding refreshed");
  await h.page.reload();
  await h.page.getByRole("article", { name: /holding decision$/ }).waitFor();
  if (await h.page.getByRole("button", { name: /Holding/ }).isVisible()) {
    await chooseSelect(h.page, "Holding", new RegExp(asset));
  } else {
    await h.page.getByRole("listitem").filter({ hasText: asset }).getByRole("button").click();
  }
  await disclosure.locator("summary").click();
  await disclosure.getByText("Collection enabled", { exact: false }).waitFor();
  for (const width of [1180, 820, 390]) {
    await h.page.setViewportSize({ width, height: 850 });
    await disclosure.scrollIntoViewIfNeeded();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await disclosure.screenshot({
      path: await h.outputPath(`investment-market-source-${width}.png`),
    });
  }
  await disclosure.getByRole("button", { name: /Pause/ }).click();
  await disclosure.getByText("Collection paused", { exact: false }).waitFor();
  assert.equal(
    await h.page.locator("[data-market-panel]").count(),
    0,
    "paused source stops chart stream",
  );
  assert.equal(readMapping().enabled, 0);
  assert.equal(readMapping().revision, 2);
  await worker.stop();
  worker = null;
  await chooseSelect(h.page, "Source instrument", "US stock or ETF · Alpaca IEX");
  await h.page.getByLabel("Stock or ETF symbol", { exact: false }).fill("AAPL");
  await disclosure.getByRole("button", { name: "Save source", exact: true }).click();
  await disclosure.getByText("US stock or ETF · Alpaca IEX · Collection paused").waitFor();
  assert.equal(readMapping().source_id, "alpaca-iex-v1");
  assert.equal(readMapping().symbol, "AAPL");
  assert.equal(readMapping().revision, 3);
  assert.equal(
    await h.page.locator("[data-market-panel]").count(),
    0,
    "stock mapping never displays the unrelated BTC chart",
  );
  const credentials = await h.page.evaluate(async () => {
    const response = await fetch("/api/investments/market-source-credentials");
    return { status: response.status, body: await response.json() };
  });
  assert.equal(credentials.status, 200);
  assert.deepEqual(
    credentials.body,
    { configured: false },
    "only configured state crosses the credential boundary",
  );
  await h.page.reload();
  await h.page.getByRole("article", { name: /holding decision$/ }).waitFor();
  if (await h.page.getByRole("button", { name: /Holding/ }).isVisible())
    await chooseSelect(h.page, "Holding", new RegExp(asset));
  else await h.page.getByRole("listitem").filter({ hasText: asset }).getByRole("button").click();
  await disclosure.locator("summary").click();
  assert.equal(
    await h.page.getByLabel("Stock or ETF symbol", { exact: false }).inputValue(),
    "AAPL",
  );
  for (const width of [1180, 820, 390]) {
    await h.page.setViewportSize({ width, height: 850 });
    await disclosure.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await disclosure.screenshot({
      path: await h.outputPath(`investment-alpaca-source-${width}.png`),
    });
  }
  assert.equal(readMapping().enabled, 0);
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/investments");
  const response = await h.page.evaluate(async () => {
    const r = await fetch("/api/investments/market-sources");
    return { status: r.status, body: await r.json() };
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.role, "read-only");
  assert.equal(response.body.mappings.find((m) => m.assetId === asset)?.enabled, false);
  await disclosure.locator("summary").click();
  assert.equal(await h.page.getByLabel("Alpaca key ID", { exact: false }).count(), 0);
  h.assertNoErrors();
  console.log(
    "PASS owner mapping save/reload, real worker quote + provenance, visible update, pause persistence, read-only inspection, desktop/tablet/phone source control",
  );
} finally {
  await worker?.stop();
  // Preserve observations, but leave this synthetic source paused even after a failed assertion.
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.page
    .evaluate(async (assetId) => {
      const response = await fetch("/api/investments/market-sources");
      if (!response.ok) return;
      const { mappings } = await response.json();
      const mapping = mappings.find((m) => m.assetId === assetId);
      if (mapping?.enabled)
        await fetch("/api/investments/market-sources", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            assetId,
            sourceId: mapping.sourceId,
            currency: mapping.currency,
            ...(mapping.symbol ? { symbol: mapping.symbol } : {}),
            enabled: false,
            expectedRevision: mapping.revision,
            requestId: crypto.randomUUID(),
          }),
        });
    }, asset)
    .catch(() => {});
  await h.close();
}
