import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { formatMoneyValue } from "../../packages/ui/money-input.ts";
import { createDebtPayoffGeometry } from "../../packages/charts/debt-payoff-geometry.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect, fillCalendarDate, openDisclosure } from "./form-controls.mjs";

console.log("Card journey: opening browser");
const h = await openHarness({ colorScheme: "dark" });
h.page.setDefaultTimeout(20_000);
const cardName = "Synthetic payoff verification card";
const responses = [];
let readRequest = null;
function find(value, predicate) {
  if (!value || typeof value !== "object") return null;
  if (predicate(value)) return value;
  for (const child of Object.values(value)) {
    const result = find(child, predicate);
    if (result) return result;
  }
  return null;
}
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  console.log("Card journey: accounts");
  await h.visit("/accounts");
  const session = await h.page.evaluate(() => fetch("/api/session").then((r) => r.json()));
  assert.equal(session.householdId, "synthetic-household");
  await h.page.getByRole("button", { name: "Add account", exact: true }).waitFor();
  if (!(await h.page.getByText(cardName, { exact: true }).count())) {
    await h.page.getByRole("button", { name: "Add account", exact: true }).click();
    await h.page.getByLabel("Account name").fill(cardName);
    await chooseSelect(h.page, "Account kind", "credit");
    await h.page.getByLabel("Currency").fill("USD");
    await h.page.getByRole("button", { name: "Save account", exact: true }).click();
    await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  }
  h.page.on("request", (request) => {
    if (!readRequest && request.url().includes("/api/credit-cards") && request.method() === "POST")
      readRequest = request.postData();
  });
  h.page.on("response", async (response) => {
    if (!response.url().includes("/api/credit-cards")) return;
    try {
      responses.push(await response.json());
    } catch {
      /* Aborted reads have no evidence. */
    }
  });
  console.log("Card journey: compact Plan states");
  await h.visit("/plan");
  const planSection = h.page.getByRole("region", { name: "Credit card payoff", exact: true });
  const planCard = planSection.getByRole("region", { name: cardName, exact: true });
  await planCard.waitFor();
  const statementNeeded = planCard.getByText("Statement needed", { exact: true });
  if (await statementNeeded.count()) {
    await statementNeeded.waitFor();
    assert.equal(await planCard.locator("[data-debt-payoff-chart]").count(), 0);
    assert.equal(await planCard.locator("button, form, table").count(), 0);
  }
  console.log("Card journey: detailed Budget editor");
  await h.visit("/budget#credit-card-payoff");
  const card = h.page.getByRole("region", { name: cardName, exact: true });
  await card.waitFor();
  const addStatement = card.getByRole("button", { name: "Add statement", exact: true });
  let createdStatement = false;
  if (await addStatement.count()) {
    await addStatement.click();
    await card.getByLabel(/^Balance owed/).fill("1200.00");
    await fillCalendarDate(card, "Statement date", "2026-10-01");
    await card.getByLabel("APR (%)", { exact: false }).fill("12");
    await card.getByLabel(/^Minimum payment/).fill("25.00");
    await fillCalendarDate(card, "Next payment date", "2026-10-15");
    await card.getByLabel(/^Statement source/).fill("Synthetic browser statement");
    await card.getByRole("button", { name: "Save statement", exact: true }).click();
    await card.getByRole("button", { name: "Update statement", exact: true }).waitFor();
    createdStatement = true;
  }
  if (createdStatement) {
    await h.visit("/plan");
    const unconfigured = h.page
      .getByRole("region", { name: "Credit card payoff", exact: true })
      .getByRole("region", { name: cardName, exact: true });
    await unconfigured.getByText("Assign a budget payment", { exact: true }).waitFor();
    assert.equal(await unconfigured.locator("[data-debt-payoff-chart]").count(), 0);
    assert.equal(
      await unconfigured.getByText("Not estimated", { exact: true }).count(),
      1,
      "An unconfigured card must not display a fabricated payoff horizon.",
    );
    await h.visit("/budget#credit-card-payoff");
  }
  await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
  let rule;
  for (const candidate of await h.page.locator("[data-budget-row]").all()) {
    if (
      (await candidate.getByLabel("Allocation name", { exact: true }).inputValue()) === cardName
    ) {
      rule = candidate;
      break;
    }
  }
  if (!rule) {
    await h.page.getByRole("button", { name: "Add allocation", exact: true }).click();
    rule = h.page.locator("[data-budget-row]").last();
  }
  await openDisclosure(rule, "More allocation settings");
  await chooseSelect(rule, "Destination", cardName);
  await rule.getByLabel("Allocation name", { exact: true }).fill(cardName);
  await rule.getByRole("textbox", { name: /^Amount/ }).fill("150.00");
  await fillCalendarDate(rule, "Starts", "2026-10-02");
  await chooseSelect(rule, "Schedule", "Per paycheck");
  await chooseSelect(rule, "Income source", /.+/);
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByRole("status").filter({ hasText: "Budget saved." }).waitFor();
  await h.page.reload();
  await card.getByRole("button", { name: "Update statement", exact: true }).waitFor();
  assert.ok(readRequest, "The connected card view must request authorized records.");
  const persistedBody = await h.page.evaluate(async (body) => {
    const response = await fetch("/api/credit-cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!response.ok) throw new Error("Persisted card view unavailable.");
    return response.json();
  }, readRequest);
  const evidence = find(
    persistedBody,
    (value) => value.account?.name === cardName && value.payoff?.status === "available",
  );
  assert.ok(evidence, "Saved statement and strategy must yield authoritative payoff evidence.");
  assert.equal(evidence.statement.statement.balance.minor, "120000");
  assert.equal(evidence.statement.revision, 1);
  assert.ok(evidence.payoff.strategyRevision > 0);
  assert.ok(evidence.payoff.projection.rows.length > 0);
  assert.equal(evidence.payoff.projection.rows[0].interest.minor, "1200");
  const geometry = createDebtPayoffGeometry({
    asOfOn: evidence.statement.statement.asOfOn,
    balance: evidence.statement.statement.balance,
    rows: evidence.payoff.projection.rows,
  });
  const lastSample = geometry.samples.at(-1);
  if (evidence.payoff.projection.status === "paid-off") assert.equal(lastSample.balance.minor, "0");
  else
    assert.ok(
      BigInt(lastSample.balance.minor) > 0n,
      "A finite unpaid projection must stop above zero.",
    );
  assert.equal(evidence.payoff.projection.rows[0].payment.minor, "15000");
  assert.equal(evidence.payoff.projection.rows[0].closingBalance.minor, "106200");
  await card.locator("summary").filter({ hasText: "Payoff schedule" }).click();
  await card.getByRole("button", { name: /Copy/ }).waitFor();
  await card.getByRole("button", { name: /Export/ }).waitFor();
  const downloaded = h.page.waitForEvent("download");
  await card.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csv = await readFile(await (await downloaded).path(), "utf8");
  assert.match(csv, /Payment date/);
  assert.match(csv, /2026-10-09/);
  assert.match(csv, /1,062/);
  await card.locator("summary").filter({ hasText: "Payoff schedule" }).click();
  for (const width of [1180, 820, 390]) {
    console.log(`Card journey: capture ${width}`);
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme: width === 820 ? "light" : "dark" });
    await card.evaluate((element) => element.scrollIntoView({ block: "start" }));
    await h.settleVisuals();
    assert.equal(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      true,
    );
    const graph = card.locator("[data-debt-payoff-chart]");
    await h.page.waitForFunction(() =>
      [...document.querySelectorAll("[data-debt-payoff-chart] canvas")].some(
        (canvas) => Number(canvas.dataset.drawCount) > 0,
      ),
    );
    const canvas = graph.locator("canvas");
    assert.equal(await canvas.getAttribute("data-renderer"), "typegpu-slug");
    assert.ok(
      Number(await canvas.getAttribute("data-draw-count")) > 0,
      "Visible debt graph must actually draw with TypeGPU.",
    );
    const raster = (await canvas.screenshot()).toString("base64");
    assert.equal(
      await h.page.evaluate(
        async ({ raster, point }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${raster}`;
          await image.decode();
          const surface = document.createElement("canvas");
          surface.width = image.width;
          surface.height = image.height;
          const context = surface.getContext("2d");
          context.drawImage(image, 0, 0);
          const x = Math.round(point.x * image.width),
            y = Math.round(point.y * image.height);
          const { data } = context.getImageData(Math.max(0, x - 5), Math.max(0, y - 5), 11, 11);
          for (let i = 0; i < data.length; i += 4)
            if (data[i] > 150 && data[i + 1] < 180 && data[i + 2] < 130) return true;
          return false;
        },
        { raster, point: geometry.samples[1] },
      ),
      true,
      "GPU ink must meet the authoritative projected balance point, with the same vertical orientation as the tooltip.",
    );
    const plane = graph.getByRole("application");
    await plane.focus();
    await plane.press("End");
    const tip = graph.getByRole("tooltip");
    await tip.waitFor();
    assert.ok((await tip.textContent()).includes(formatMoneyValue(lastSample.balance)));
    assert.ok(
      (await tip.textContent()).includes(
        new Intl.DateTimeFormat("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        }).format(new Date(`${lastSample.date}T12:00:00Z`)),
      ),
    );
    const bounds = await plane.boundingBox();
    const tipBounds = await tip.boundingBox();
    assert.ok(
      tipBounds.x >= bounds.x - 1 && tipBounds.x + tipBounds.width <= bounds.x + bounds.width + 1,
      "Popover stays inside the plot width.",
    );
    assert.ok(
      tipBounds.y >= bounds.y - 1 && tipBounds.y + tipBounds.height <= bounds.y + bounds.height + 1,
      "Popover stays inside the plot height.",
    );
    await plane.press("Home");
    assert.match(await tip.textContent(), /1,200\.00/);
    await plane.press("ArrowRight");
    assert.match(await tip.textContent(), /1,062\.00/);
    assert.match(await tip.textContent(), /Oct 15, 2026/);
    await plane.press("Escape");
    await tip.waitFor({ state: "detached" });
    await plane.evaluate((element) => element.blur());
    await h.page.mouse.move(
      bounds.x + bounds.width * geometry.samples[1].x,
      bounds.y + bounds.height * geometry.samples[1].y,
    );
    await tip.waitFor();
    assert.match(await tip.textContent(), /1,062\.00/);
    if (width === 1180)
      await card.screenshot({ path: await h.outputPath("credit-card-payoff-1180-inspection.png") });
    await h.page.mouse.move(bounds.x + bounds.width * 0.5, bounds.y + bounds.height * 0.8);
    await tip.waitFor({ state: "detached" });
    await h.page.emulateMedia({ reducedMotion: "reduce" });
    await h.settleVisuals();
    const settledDraws = await canvas.getAttribute("data-draw-count");
    await h.page.waitForTimeout(700);
    assert.equal(
      await canvas.getAttribute("data-draw-count"),
      settledDraws,
      "Settled reduced-motion plot does not schedule frames.",
    );
    await h.page.emulateMedia({ reducedMotion: "no-preference" });
    await h.settleVisuals();
    if (width === 1180) {
      await h.page.waitForTimeout(600);
      const idleDraws = await canvas.getAttribute("data-draw-count");
      await h.page.waitForTimeout(700);
      assert.equal(
        await canvas.getAttribute("data-draw-count"),
        idleDraws,
        "Normal-motion plot stops after its interaction glint.",
      );
      await h.page.evaluate(() => scrollTo(0, 0));
      await h.page.waitForTimeout(300);
      const hiddenDraws = await canvas.getAttribute("data-draw-count");
      await h.page.waitForTimeout(700);
      assert.equal(
        await canvas.getAttribute("data-draw-count"),
        hiddenDraws,
        "Offscreen debt plot does not draw frames.",
      );
      await card.evaluate((element) => element.scrollIntoView({ block: "start" }));
      await h.settleVisuals();
    }
    await card
      .locator("..")
      .screenshot({ path: await h.outputPath(`credit-card-payoff-${width}.png`) });
  }
  console.log("Card journey: facts and reader");
  const answer = await h.page.evaluate(async () => {
    const response = await fetch("/api/assistant/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "debt" }),
    });
    if (!response.ok) throw new Error("Deterministic debt facts unavailable.");
    return response.json();
  });
  assert.equal(answer.source.kind, "household-credit-card-plan");
  assert.equal(answer.source.strategyRevision, evidence.payoff.strategyRevision);
  assert.ok(answer.text.includes(cardName));
  assert.match(answer.text, /1,200/);
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await card.waitFor();
  assert.equal(
    await card.getByRole("button", { name: "Update statement", exact: true }).count(),
    0,
  );
  assert.equal(await card.getByRole("button", { name: "Add statement", exact: true }).count(), 0);
  console.log("Card journey: compact Plan payoff contract");
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  const summary = h.page.getByRole("region", { name: "Credit card payoff", exact: true });
  const summaryCard = summary.getByRole("region", { name: cardName, exact: true });
  await summaryCard.waitFor();
  const planBalance = await summaryCard
    .getByText("Balance owed", { exact: true })
    .evaluate((label) => label.parentElement?.querySelector("strong")?.textContent?.trim());
  assert.equal(planBalance, formatMoneyValue(evidence.statement.statement.balance));
  assert.ok(evidence.payoff.projection.payoffOn, "Saved projection must include its payoff date.");
  const displayDate = (value) => {
    const [year, month, day] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  };
  const payoffValue = await summaryCard
    .getByText("Budgeted payoff", { exact: true })
    .evaluate((label) => label.parentElement?.querySelector("strong")?.textContent?.trim());
  assert.equal(payoffValue, displayDate(evidence.payoff.projection.payoffOn));
  const firstPayment = evidence.payoff.projection.rows[0];
  assert.ok(firstPayment, "Saved projection must include its first scheduled payment.");
  const nextPaymentValue = await summaryCard
    .getByText("Next payment", { exact: true })
    .evaluate((label) => label.parentElement?.querySelector("strong")?.textContent?.trim());
  assert.equal(
    nextPaymentValue,
    `${formatMoneyValue(firstPayment.payment)} · ${displayDate(firstPayment.paymentOn)}`,
  );
  const summaryGraph = summaryCard.locator("[data-debt-payoff-chart]");
  await summaryCard.scrollIntoViewIfNeeded();
  await summaryGraph.waitFor();
  await h.page.waitForFunction(
    (canvas) => Number(canvas.dataset.drawCount) > 0,
    await summaryGraph.locator("canvas").elementHandle(),
  );
  assert.equal(await summaryGraph.getAttribute("data-renderer"), "typegpu-slug");
  assert.ok(
    Math.abs((await summaryGraph.boundingBox()).height - 112) <= 1,
    "Plan uses the compact 112px payoff plot.",
  );
  assert.equal(await summaryCard.locator("button, form, table").count(), 0);
  assert.equal(await summaryGraph.getByRole("application").count(), 1);
  assert.equal(
    await summaryGraph.getByRole("button").count(),
    0,
    "Plot points are not duplicate hit buttons.",
  );
  assert.equal(
    await summaryCard
      .getByRole("link", { name: "Budget details", exact: true })
      .getAttribute("href"),
    "/budget#credit-card-payoff",
  );
  for (const colorScheme of ["light", "dark"]) {
    await h.page.emulateMedia({ colorScheme });
    await h.page.waitForFunction(
      (theme) => document.querySelector("[data-theme]")?.getAttribute("data-theme") === theme,
      colorScheme,
    );
    for (const width of [390, 820, 1456]) {
      await h.page.setViewportSize({ width, height: 900 });
      await summaryCard.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await h.settleVisuals();
      const compactPlane = summaryGraph.getByRole("application");
      await compactPlane.focus();
      await compactPlane.press("End");
      const compactTip = summaryGraph.getByRole("tooltip");
      await compactTip.waitFor();
      assert.ok((await compactTip.textContent()).includes(formatMoneyValue(lastSample.balance)));
      const plotBounds = await compactPlane.boundingBox();
      const tipBounds = await compactTip.boundingBox();
      assert.ok(tipBounds.x >= plotBounds.x - 1 && tipBounds.y >= plotBounds.y - 1);
      assert.ok(tipBounds.x + tipBounds.width <= plotBounds.x + plotBounds.width + 1);
      assert.ok(tipBounds.y + tipBounds.height <= plotBounds.y + plotBounds.height + 1);
      await compactPlane.press("Escape");
      await compactTip.waitFor({ state: "detached" });
      await compactPlane.evaluate((element) => element.blur());
      const labelsFit = await summaryGraph.evaluate((element) => {
        const frame = element.getBoundingClientRect();
        return [...element.querySelectorAll("span")].every((label) => {
          const bounds = label.getBoundingClientRect();
          return !bounds.height || (bounds.top >= frame.top && bounds.bottom <= frame.bottom);
        });
      });
      assert.ok(labelsFit, "Compact plot keeps its amount and date labels inside the frame.");
      const fit = await summaryCard.evaluate((element) => ({
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
      }));
      assert.ok(fit.scrollWidth <= fit.clientWidth + 1, `Card summary overflows at ${width}px.`);
      assert.ok(
        (await h.page.evaluate(() => document.documentElement.scrollWidth)) <= width + 1,
        `Plan overflows horizontally at ${width}px.`,
      );
      if ((await summary.getByRole("region").count()) === 1) {
        const frame = await summary.boundingBox();
        const cell = await summaryCard.boundingBox();
        assert.ok(cell.width >= frame.width - 34, "A lone debt card fills its row.");
        if (width >= 820) assert.ok(frame.height < 310, "Wide debt summary stays compact.");
      }
      await summaryCard.screenshot({
        path: await h.outputPath(`card-summary-${width}-${colorScheme}.png`),
      });
      await h.page.screenshot({
        path: await h.outputPath(`card-plan-${width}-${colorScheme}.png`),
        fullPage: true,
      });
    }
  }
  await summaryCard.getByRole("link", { name: "Budget details", exact: true }).click();
  await h.page.waitForURL("**/budget#credit-card-payoff");
  await card.waitFor();
  await h.settleVisuals();
  assert.ok(
    await card.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return bounds.top >= 0 && bounds.top < innerHeight;
    }),
    "Budget details scrolls to the asynchronously loaded card controls.",
  );
  assert.ok(
    Math.abs((await card.locator("[data-debt-payoff-chart]").boundingBox()).height - 180) <= 1,
    "The detailed Budget payoff plot retains its default 180px height.",
  );
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/budget#credit-card-payoff");
  await card.waitFor();
  console.log("Card journey: SVG fallback");
  await h.page.addInitScript(() =>
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: { requestAdapter: async () => null },
    }),
  );
  await h.page.reload();
  const fallbackGraph = card.locator("[data-debt-payoff-chart]");
  await fallbackGraph.locator('svg[data-webgpu-fallback="unavailable"]').waitFor();
  assert.equal(await fallbackGraph.getAttribute("data-renderer"), "svg-fallback");
  await fallbackGraph.getByRole("application").focus();
  await fallbackGraph.getByRole("application").press("ArrowRight");
  assert.match(await fallbackGraph.getByRole("tooltip").textContent(), /1,062\.00/);
  await fallbackGraph.getByRole("application").press("Escape");
  await fallbackGraph.getByRole("application").evaluate((element) => element.blur());
  await card
    .locator("..")
    .screenshot({ path: await h.outputPath("credit-card-payoff-390-fallback.png") });
  await h.visit("/plan");
  const compactFallback = h.page
    .getByRole("region", { name: cardName, exact: true })
    .locator("[data-debt-payoff-chart]");
  await compactFallback.locator('svg[data-webgpu-fallback="unavailable"]').waitFor();
  await compactFallback.getByRole("application").focus();
  await compactFallback.getByRole("application").press("ArrowRight");
  assert.match(await compactFallback.getByRole("tooltip").textContent(), /1,062\.00/);
  await compactFallback.getByRole("application").press("Escape");
  h.assertNoErrors();
  console.log(
    "Credit-card statement -> saved paycheck budget -> persisted projection journey passed.",
  );
} catch (error) {
  console.error(
    "Visible alerts",
    await h.page.locator('[role="status"], [role="alert"]').allTextContents(),
  );
  console.error(
    "Card response errors",
    responses.map((value) => find(value, (entry) => entry.error)?.error).filter(Boolean),
  );
  throw error;
} finally {
  await h.close();
}
