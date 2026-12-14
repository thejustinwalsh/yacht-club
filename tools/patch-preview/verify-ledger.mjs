import { fillEntryTimestamp, chooseSelect } from "./form-controls.mjs";
import assert from "node:assert/strict";
import { openHarness } from "./browser-harness.mjs";
const h = await openHarness({ gpu: true });
const run = crypto.randomUUID().slice(0, 8);
const checkingName = `Browser checking ${run}`;
const savingsName = `Browser savings ${run}`;
h.page.setDefaultTimeout(15000);
async function authenticate(cookie) {
  if (!cookie) throw new Error("Source the private browser.env fixture.");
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
async function openReview(reviewId) {
  const row = h.page.locator(`[data-review-id="${reviewId}"]`);
  await row.waitFor({state: "attached"});
  if (!(await row.isVisible())) {
    await h.page.locator("summary").filter({hasText: /^Completed reviews/}).click();
  }
  await row.getByRole("button", {name: "Open review", exact: true}).click();
  await h.page.waitForFunction(() => document.activeElement?.hasAttribute("data-active-review"));
}
try {
  await authenticate(process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/accounts");
  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.waitForFunction(() => document.activeElement?.id === "ledger-form");
  await h.page.getByRole("button", { name: "Close form", exact: true }).click();
  await h.page.waitForFunction(() => document.activeElement?.textContent === "Add account");
  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.getByLabel("Account name").fill(checkingName);
  await chooseSelect(h.page, "Account kind", "checking");
  await h.page.getByLabel("Currency", { exact: false }).fill("USD");
  await h.page.getByRole("button", { name: "Save account", exact: true }).click();
  await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Add entry", exact: true }).click();
  const account = h.page.getByRole("combobox", {
    name: "Account",
    exact: true,
  });
  const option = await account
    .locator("option")
    .evaluateAll(
      (options, name) =>
        options.filter((option) => option.textContent.includes(name)).at(-1)?.value,
      checkingName,
    );
  assert.ok(option);
  await account.selectOption(option);
  await h.page.getByLabel("Amount").fill("42.50");
  await h.page.getByLabel("Direction").selectOption("outflow");
  await h.page.getByLabel("Classification").selectOption("purchase");
  await h.page.getByLabel("Posting status").selectOption("posted");
  await fillEntryTimestamp(h.page, "2026-09-29T18:30:00Z");
  await h.page.getByRole("button", { name: "Add entry", exact: true }).last().click();
  await h.page.getByRole("group", { name: "Manual ledger entry" }).waitFor({ state: "detached" });
  await h.page.reload();
  await h.page.getByText("−USD 42.50", { exact: true }).first().waitFor();
  await h.page.getByRole("button", { name: "Add entry", exact: true }).click();
  await h.page.getByRole("combobox", { name: "Account", exact: true }).selectOption(option);
  await h.page.getByLabel("Amount").fill("12.50");
  await h.page.getByLabel("Direction").selectOption("inflow");
  await h.page.getByLabel("Classification").selectOption("refund");
  await h.page.getByLabel("Posting status").selectOption("posted");
  await fillEntryTimestamp(h.page, "2026-09-30T18:30:00Z");
  await h.page.getByRole("button", { name: "Add entry", exact: true }).last().click();
  await h.page.getByRole("group", { name: "Manual ledger entry" }).waitFor({ state: "detached" });
  await h.page.reload();
  const refund = h.page
    .getByRole("listitem")
    .filter({ hasText: checkingName })
    .filter({ hasText: "refund" });
  await refund.waitFor();
  assert.match(await refund.innerText(), /12\.50/);

  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.getByLabel("Account name").fill(savingsName);
  await chooseSelect(h.page, "Account kind", "savings");
  await h.page.getByLabel("Currency").fill("USD");
  await h.page.getByRole("button", { name: "Save account", exact: true }).click();
  await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  for (const [name, direction] of [
    [checkingName, "outflow"],
    [savingsName, "inflow"],
  ]) {
    await h.page.getByRole("button", { name: "Add entry", exact: true }).click();
    const control = h.page.getByRole("combobox", {
      name: "Account",
      exact: true,
    });
    const id = await control
      .locator("option")
      .evaluateAll(
        (options, name) =>
          options.filter((option) => option.textContent.includes(name)).at(-1)?.value,
        name,
      );
    await control.selectOption(id);
    await h.page.getByLabel("Amount").fill("25.00");
    await h.page.getByLabel("Direction").selectOption(direction);
    await h.page.getByLabel("Classification").selectOption("transfer");
    await h.page.getByLabel("Posting status").selectOption("posted");
    await fillEntryTimestamp(h.page, "2026-09-29T19:00:00Z");
    await h.page.getByRole("button", { name: "Add entry", exact: true }).last().click();
    await h.page.getByRole("group", { name: "Manual ledger entry" }).waitFor({ state: "detached" });
  }
  const matchedBefore = await h.page.getByText("posted · Matched", { exact: true }).count();
  await h.page.getByRole("button", { name: "Match movement", exact: true }).click();
  const debit = h.page.getByRole("combobox", {
    name: "Money leaving",
    exact: true,
  });
  await debit.selectOption(
    await debit
      .locator("option")
      .evaluateAll(
        (options, name) => options.find((option) => option.textContent.includes(name))?.value,
        checkingName,
      ),
  );
  const credit = h.page.getByRole("combobox", {
    name: "Money arriving",
    exact: true,
  });
  await credit.selectOption(
    await credit
      .locator("option")
      .evaluateAll(
        (options, name) => options.find((option) => option.textContent.includes(name))?.value,
        savingsName,
      ),
  );
  await h.page.getByRole("button", { name: "Match entries", exact: true }).click();
  await h.page
    .getByRole("group", { name: "Match a transfer or card payment" })
    .waitFor({ state: "detached" });
  await h.page.reload();
  await h.page.getByText("posted · Matched", { exact: true }).first().waitFor();
  assert.equal(
    await h.page.getByText("posted · Matched", { exact: true }).count(),
    matchedBefore + 2,
  );
  await h.page.getByRole("button", { name: "Import CSV", exact: true }).click();
  await h.page.getByRole("combobox", { name: "Account", exact: true }).selectOption(option);
  const upload = h.page.getByLabel("CSV file");
  const csv = (amount) =>
    Buffer.from(
      `source_id,posted_at,amount_minor,currency,classification,status\nchecking-pending,2026-09-29T20:00:00Z,${amount},USD,purchase,pending\n`,
    );
  await upload.setInputFiles({
    name: "invalid.csv",
    mimeType: "text/csv",
    buffer: csv("not-money"),
  });
  await h.page.getByRole("alert").filter({ hasText: "attention" }).waitFor();
  assert.ok(await h.page.getByRole("button", { name: "Confirm import" }).isDisabled());
  await upload.setInputFiles({
    name: "activity.csv",
    mimeType: "text/csv",
    buffer: csv("-1731"),
  });
  await h.page.getByRole("region", { name: "Staged CSV preview" }).waitFor();
  assert.equal(
    await h.page
      .locator("li")
      .filter({ hasText: checkingName })
      .filter({ hasText: "−USD 17.31" })
      .count(),
    0,
    "Staging must not commit activity",
  );
  for (const [width, colorScheme] of [
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 1000 });
    await h.page.emulateMedia({ colorScheme });
    assert.ok(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "CSV preview must not overflow the page",
    );
    if (width === 390) {
      const preview = h.page.getByRole("region", {
        name: "Staged CSV preview",
      });
      const amount = await preview.locator("tbody td").last().boundingBox();
      assert.ok(
        amount && amount.x >= 0 && amount.x + amount.width <= width,
        "Phone preview must show the amount without scrolling sideways",
      );
    }
    await h.page
      .getByRole("region", { name: "Staged CSV preview" })
      .screenshot({ path: await h.outputPath(`ledger-csv-${width}.png`) });
  }
  await h.page.getByRole("button", { name: "Confirm import" }).click();
  await h.page.getByText("Completed 1 staged entry.", { exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Close form" }).click();
  await h.page.reload();
  const pendingRow = h.page
    .locator("li")
    .filter({ hasText: checkingName })
    .filter({ hasText: "−USD 17.31" });
  await pendingRow.getByRole("button", { name: "Record posting" }).click();
  assert.ok(await h.page.getByLabel("Direction").isDisabled());
  await h.page.getByLabel("Amount").fill("18.06");
  await fillEntryTimestamp(h.page, "2026-09-30T12:00:00Z");
  await h.page.getByRole("button", { name: "Save posted entry" }).click();
  await h.page.getByRole("group", { name: "Manual ledger entry" }).waitFor({ state: "detached" });
  await h.page.reload();
  await h.page.locator("li").filter({ hasText: "−USD 18.06" }).first().waitFor();
  assert.ok(
    await h.page
      .locator("li")
      .filter({ hasText: checkingName })
      .filter({ hasText: "−USD 17.31" })
      .getByText("Superseded", { exact: true })
      .isVisible(),
  );
  for (const [width, theme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 1000 });
    await h.page.emulateMedia({ colorScheme: theme });
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (width === 390)
      assert.ok(
        await h.page.evaluate(() => {
          const drawer = document.querySelector(".patch-drawer").getBoundingClientRect();
          return [...document.querySelectorAll("main li")].every(
            (row) => row.getBoundingClientRect().right <= drawer.left,
          );
        }),
        "Patch drawer overlaps a ledger row",
      );
    await h.settleVisuals();
    await h.page.screenshot({
      path: await h.outputPath(`ledger-${width}.png`),
      fullPage: true,
    });
  }
  // Import the paycheck through the real scoped API; the rest of this journey
  // covers manual entries and CSV reconciliation through household controls.
  assert.ok(process.env.YACHT_TEST_ACCESS_ISSUER);
  assert.ok(process.env.YACHT_TEST_OWNER_SUBJECT);
  const grantResponse = await h.page.request.post(`${h.url}/api/agent/grants`, {
    headers: { origin: new URL(h.url).origin },
    data: {
      action: "create",
      id: `ledger-agent-grant-${run}`,
      agentId: `ledger-agent-${run}`,
      principal: {
        issuer: process.env.YACHT_TEST_ACCESS_ISSUER,
        subject: process.env.YACHT_TEST_OWNER_SUBJECT,
      },
      capabilities: ["read", "import:write"],
      expiresAt: null,
    },
  });
  assert.equal(grantResponse.status(), 200);
  const grant = (await grantResponse.json()).grant;
  const credentialResponse = await h.page.request.post(`${h.url}/api/agent/credentials`, {
    headers: { origin: new URL(h.url).origin },
    data: { grantId: grant.id },
  });
  assert.equal(credentialResponse.status(), 200);
  const credential = await credentialResponse.json();
  const paycheckImport = {
    requestId: `agent-paycheck-${run}`,
    transactions: [
      {
        sourceId: `synthetic/export/${option}/paycheck-${run}`,
        accountId: option,
        amount: { currency: "USD", minor: "210050" },
        postedAt: "2026-09-29T20:00:00Z",
        status: "posted",
        classification: "paycheck",
      },
    ],
    pairs: [],
  };
  for (const replayed of [false, true]) {
    const imported = await h.page.request.post(`${h.url}/api/agent/ledger-import`, {
      headers: { origin: new URL(h.url).origin, authorization: `Bearer ${credential.token}` },
      data: paycheckImport,
    });
    assert.equal(imported.status(), 200);
    assert.equal((await imported.json()).replayed, replayed);
  }
  const revoked = await h.page.request.post(`${h.url}/api/agent/credentials`, {
    headers: { origin: new URL(h.url).origin },
    data: { action: "revoke", credentialId: credential.credentialId },
  });
  assert.equal(revoked.status(), 200);
  await h.visit("/paycheck-reviews");
  await h.page.getByRole("button", { name: "Review paycheck", exact: true }).first().waitFor();
  assert.equal(
    await h.page.getByRole("button", { name: "Review paycheck", exact: true }).count(),
    1,
  );
  await h.page.getByRole("button", { name: "Review paycheck", exact: true }).click();
  await chooseSelect(h.page, "Income source", "Synthetic pay");
  await h.page.getByRole("radio", { name: "Known", exact: true }).check();
  await h.page.getByLabel("Savings to set aside").fill("200.25");
  await h.page.getByRole("button", { name: "Save review settings", exact: true }).click();
  await h.page
    .getByRole("group", { name: "Paycheck review settings" })
    .waitFor({ state: "detached" });
  await h.page
    .getByRole("heading", { name: "This paycheck", exact: true })
    .scrollIntoViewIfNeeded();
  await h.page.waitForFunction(() =>
    [...document.querySelectorAll('canvas[data-renderer="typegpu-slug"]')].some(
      (canvas) => Number(canvas.dataset.drawCount) > 0,
    ),
  );
  await h.page.getByRole("button", { name: /Savings USD 200.25/ }).click();
  assert.equal(
    await h.page.getByRole("button", { name: /Savings USD 200.25/ }).getAttribute("aria-pressed"),
    "true",
  );
  for (const [width, colorScheme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 1000 });
    await h.page.emulateMedia({ colorScheme });
    assert.ok(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "Review page overflow",
    );
    await h.settleVisuals();
    await h.page.screenshot({
      path: await h.outputPath(`paycheck-review-${width}.png`),
      fullPage: true,
    });
  }
  const reviewId = await h.page.locator("[data-active-review]").getAttribute("data-active-review");
  assert.ok(reviewId);
  const applyBudget = h.page.getByRole("button", { name: "Apply budget to this paycheck", exact: true });
  if (await applyBudget.count()) {
    await applyBudget.click();
    await h.page.getByRole("group", { name: "Plan saved", exact: true }).waitFor();
  } else if (await h.page.getByRole("button", { name: "Save plan", exact: true }).count()) {
    await h.page.getByRole("button", { name: "Save plan", exact: true }).click();
    const saved = h.page.locator("summary").filter({ hasText: /^Saved allocation$/ });
    if (await saved.isVisible()) await saved.click();
    await h.page.getByRole("group", { name: "Plan saved", exact: true }).waitFor();
  } else {
    await h.page.getByRole("group", { name: "Plan saved", exact: true }).waitFor();
  }
  await h.page.reload();
  await openReview(reviewId);
  const savedAllocation = h.page.locator("summary").filter({ hasText: /^Saved allocation$/ });
  if (await savedAllocation.isVisible()) await savedAllocation.click();
  await h.page.getByRole("group", { name: "Plan saved", exact: true }).waitFor();
  assert.match(await h.page.getByRole("group", { name: "Plan saved" }).innerText(), /USD 200.25/);
  await h.page
    .locator("summary")
    .filter({ hasText: /^Review 3 entries$/ })
    .click();
  const billRow = h.page.locator("[data-payment-source]").filter({ hasText: "42.50" });
  await billRow.getByRole("button", { name: "Assign payment", exact: true }).click();
  await h.page.getByRole("button", { name: "Add commitment", exact: true }).click();
  await chooseSelect(h.page, "Commitment 1", "Synthetic commitment · 2026-10-01");
  await h.page.getByRole("button", { name: "Save assignments", exact: true }).click();
  await h.page
    .getByRole("group", { name: "Assign payment", exact: true })
    .waitFor({ state: "detached" });
  await h.page.reload();
  await openReview(reviewId);
  await h.page
    .locator("summary")
    .filter({ hasText: /^Review 3 entries$/ })
    .click();
  await billRow.getByRole("button", { name: "Assign payment", exact: true }).click();
  assert.equal(await h.page.getByLabel("Assigned amount 1").inputValue(), "42.50");
  await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "This paycheck", exact: true }).waitFor();
  const planHero = h.page.locator("article").filter({
    has: h.page.getByRole("heading", { name: "Available this period", exact: true }),
  });
  await planHero.getByText("1,244.69", { exact: true }).first().waitFor();
  assert.match(await planHero.innerText(), /607\.50/);
  const rhythm = h.page.locator("figure").filter({has:h.page.getByRole("heading",{name:"Spending rhythm",exact:true})});
  await rhythm.waitFor();
  await rhythm.locator("summary").click();
  const recordedDay = rhythm.getByRole("button", {name:"2026-09-30",exact:true});
  const dailyRow = rhythm.getByRole("row").filter({
    has: h.page.getByRole("button", { name: "2026-09-30", exact: true }),
  });
  assert.equal(await dailyRow.getByRole("cell").nth(0).innerText(), "USD 18.06");
  assert.equal(await dailyRow.getByRole("cell").nth(1).innerText(), "USD 12.50");
  await recordedDay.click();
  assert.equal(await recordedDay.getAttribute("aria-pressed"), "true");
  assert.equal(await rhythm.locator("[data-spending-rhythm]").getAttribute("data-selected-day"), "2026-09-30");
  await h.page.reload();
  await planHero.getByText("1,244.69", { exact: true }).first().waitFor();
  await h.page.getByRole("link", { name: "Open paycheck review", exact: true }).click();
  await h.page.locator(`[data-active-review="${reviewId}"]`).waitFor();
  assert.ok(new URL(h.page.url()).searchParams.has("source"));
  await h.visit("/plan");
  await planHero.getByText("1,244.69", { exact: true }).first().waitFor();
  for (const [width, colorScheme] of [
    [1180, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 1000 });
    await h.page.emulateMedia({ colorScheme });
    await h.page.evaluate(() => document.fonts.ready);
    await h.settleVisuals();
    await h.page.screenshot({
      path: await h.outputPath(`paycheck-plan-${width}.png`),
      fullPage: true,
    });
  }
  await h.visit("/accounts");
  await h.page.getByRole("button", { name: "Add entry", exact: true }).click();
  await h.page.getByRole("combobox", { name: "Account", exact: true }).selectOption(option);
  await h.page.getByLabel("Amount").fill("20.00");
  await h.page.getByLabel("Direction").selectOption("outflow");
  await h.page.getByLabel("Classification").selectOption("purchase");
  await h.page.getByLabel("Posting status").selectOption("posted");
  await fillEntryTimestamp(h.page, "2026-09-30T19:00:00Z");
  await h.page.getByRole("button", { name: "Add entry", exact: true }).last().click();
  await h.page.getByRole("group", { name: "Manual ledger entry" }).waitFor({ state: "detached" });
  await h.visit("/plan");
  await planHero.getByText("1,224.69", { exact: true }).first().waitFor();
  await rhythm.locator("summary").click();
  assert.equal(await dailyRow.getByRole("cell").nth(0).innerText(), "USD 38.06");
  assert.equal(await dailyRow.getByRole("cell").nth(1).innerText(), "USD 12.50");
  await h.page.reload();
  await rhythm.locator("summary").click();
  assert.equal(await dailyRow.getByRole("cell").nth(0).innerText(), "USD 38.06");
  await planHero.getByText("1,224.69", { exact: true }).first().waitFor();
  assert.match(await planHero.innerText(), /607\.50/);
  await h.page.getByRole("link", { name: "Open paycheck review", exact: true }).click();
  await h.page.locator(`[data-active-review="${reviewId}"]`).waitFor();
  await h.page
    .locator("summary")
    .filter({ hasText: /^Review 4 entries$/ })
    .click();
  await billRow.getByRole("button", { name: "Assign payment", exact: true }).click();
  await h.page.getByRole("group", { name: "Assign payment", exact: true }).scrollIntoViewIfNeeded();
  await h.settleVisuals();
  await h.page.screenshot({ path: await h.outputPath("payment-assignment-390.png") });
  await h.page.getByRole("button", { name: "Remove assignment 1", exact: true }).click();
  await h.page.getByRole("button", { name: "Save assignments", exact: true }).click();
  await h.page
    .getByRole("group", { name: "Assign payment", exact: true })
    .waitFor({ state: "detached" });
  await h.visit("/plan");
  await planHero.getByText("1,182.19", { exact: true }).first().waitFor();
  await h.page.reload();
  await planHero.getByText("1,182.19", { exact: true }).first().waitFor();
  await h.visit("/paycheck-reviews");
  await authenticate(process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await h.page
    .getByText("You can read reviews and proposals. An owner or editor can make changes.", {
      exact: true,
    })
    .waitFor();
  await openReview(reviewId);
  await h.page
    .locator("summary")
    .filter({ hasText: /^Saved allocation$/ })
    .click();
  await h.page.getByRole("group", { name: "Plan saved", exact: true }).waitFor();
  assert.equal(
    await h.page.getByRole("button", { name: "Assign payment", exact: true }).count(),
    0,
  );
  await h.visit("/accounts");
  await h.page
    .getByText("You can review these records. An owner or editor can add accounts and entries.", {
      exact: true,
    })
    .waitFor();
  assert.ok(await h.page.getByRole("button", { name: "Add account", exact: true }).isDisabled());
  assert.ok(await h.page.getByRole("button", { name: "Add entry", exact: true }).isDisabled());
  h.assertNoErrors();
  console.log(
    "Ledger: accounts, manual entries, transfer matching, staged CSV, pending posting, scoped agent paycheck/replay, saved review/reload, payment assignment/clear, rolling spending, responsive layouts and read-only controls passed.",
  );
} catch (error) {
  console.error(await h.page.locator("body").innerText());
  throw error;
} finally {
  await h.close();
}
