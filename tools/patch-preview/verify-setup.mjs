import { fillCalendarDate, chooseSelect } from "./form-controls.mjs";
import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { openStorage } from "../../packages/storage/index.ts";
import { basename } from "node:path";
import { realpathSync } from "node:fs";
const syntheticRuleCandidates = [
  {
    sourceKey: "synthetic-equity",
    basis: "Independent synthetic lot basis",
    source: "Prepared household plan: sell rules",
    triggers: [
      { kind: "cost-basis-multiple", multipleBasisPoints: 13750, saleBasisPoints: 1250 },
      { kind: "unsupported-event", event: "Independent vesting event", saleBasisPoints: 1000 },
    ],
    retainedBasisPoints: 5000,
    salePercentageScope: null,
    unresolved: ["Choose the eligible holding and confirm the fraction basis"],
  },
];
const h = await openHarness({ gpu: process.env.YACHT_SETUP_TEST_SLICE !== "reserve-fallback" });
try {
  h.page.setDefaultTimeout(15000);
  h.page.setDefaultNavigationTimeout(60000);
  await h.page.emulateMedia({ reducedMotion: "reduce" });
  const dangerBorders = new Set(["rgb(255, 106, 120)", "rgb(193, 47, 67)"]);
  await h.page.addInitScript(() => {
    localStorage.setItem("yacht-club.patch.muted", "true");
  });
  const cookie = process.env.YACHT_TEST_OWNER_COOKIE;
  if (!cookie) throw new Error("Source the private authenticated test browser.env first.");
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
  if (["reserve-fallback", "reserve-visual"].includes(process.env.YACHT_SETUP_TEST_SLICE)) {
    await h.visit("/plan");
    const panel = h.page.getByRole("region", { name: "Household reserves", exact: true });
    await panel.locator('[data-reserve-state="ready"]').waitFor();
    const fallback = process.env.YACHT_SETUP_TEST_SLICE === "reserve-fallback";
    const sizes = fallback
      ? [[1180, 820, "light"]]
      : [
          [1180, 820, "light"],
          [820, 1180, "dark"],
          [390, 844, "dark"],
        ];
    for (const [width, height, colorScheme] of sizes) {
      await h.page.setViewportSize({ width, height });
      await h.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await panel.scrollIntoViewIfNeeded();
      await h.settleVisuals();
      if (!fallback)
        await h.page.waitForFunction(
          () =>
            Number(
              document.querySelector("#household-reserves canvas")?.getAttribute("data-draw-count"),
            ) > 0,
        );
      assert.equal(
        await panel.locator("[data-budget-ring]").getAttribute("data-renderer"),
        fallback ? "svg-fallback" : "typegpu-slug",
      );
      assert.equal(await panel.locator("svg path").count(), 2);
      await panel.screenshot({
        path: await h.outputPath(
          fallback ? "reserve-plan-fallback-light.png" : `reserve-plan-${width}-${colorScheme}.png`,
        ),
      });
    }
    h.assertNoErrors();
    console.log(
      `PASS reserve ${fallback ? "SVG fallback" : "responsive GPU composition"}: actual connected route and known segments.`,
    );
  } else if (process.env.YACHT_SETUP_TEST_SLICE === "prepared-merge") {
    await verifyPreparedMerge(h);
  } else if (process.env.YACHT_SETUP_TEST_SLICE === "prepared-review-only") {
    await verifyPreparedReviewOnly(h);
  } else if (
    [
      "budget-handoff",
      "budget-first-use",
      "budget-paycheck-import",
      "reserve-first-use",
      "investment-first-use",
    ].includes(process.env.YACHT_SETUP_TEST_SLICE)
  ) {
    const reserve = process.env.YACHT_SETUP_TEST_SLICE === "reserve-first-use";
    const investmentRules = process.env.YACHT_SETUP_TEST_SLICE === "investment-first-use";
    const paycheckImport = process.env.YACHT_SETUP_TEST_SLICE === "budget-paycheck-import";
    await verifyBudgetHandoff(
      h,
      reserve ||
        investmentRules ||
        paycheckImport ||
        process.env.YACHT_SETUP_TEST_SLICE === "budget-first-use",
      reserve,
      investmentRules,
      paycheckImport,
    );
  } else {
    await h.visit("/setup");
    const firstUseFile = {
      version: 1,
      setupDraft: {
        baseCurrency: { status: "known", value: "USD" },
        householdTimeZone: { status: "not-entered" },
        asOfOn: { status: "not-entered" },
        availableFunds: { status: "not-entered" },
        incomeSources: { status: "not-entered" },
        obligations: { status: "not-entered" },
        emptyObligationsAcknowledged: false,
      },
    };
    const loadFirstUseFile = () =>
      h.page.locator('input[type="file"]').setInputFiles({
        name: "first-use-synthetic.json",
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(firstUseFile)),
      });
    await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
    await loadFirstUseFile();
    await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
    for (let index = 0; index < 4; index++)
      await h.page.getByRole("button", { name: "Back", exact: true }).click();
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Pay", exact: true }).waitFor();
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
    assert.equal(await h.page.getByLabel("Base currency").inputValue(), "");
    await loadFirstUseFile();
    await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
    await h.page.getByRole("button", { name: "Save setup", exact: true }).click();
    await h.page.getByText("Setup saved.", { exact: true }).waitFor();
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
    assert.equal(await h.page.getByLabel("Base currency").inputValue(), "USD");
    const householdHeading = h.page.getByRole("heading", { name: "Household", exact: true });
    await householdHeading.waitFor();
    await h.page.waitForFunction(() => document.activeElement?.textContent?.trim() === "Household");
    assert.equal(
      await householdHeading.evaluate((heading) => document.activeElement === heading),
      true,
    );
    assert.equal(
      await householdHeading.evaluate((heading) => getComputedStyle(heading).outlineStyle),
      "none",
    );
    const basicsGroup = h.page.getByRole("group", { name: "Your planning basics", exact: true });
    assert.ok(
      !dangerBorders.has(
        await basicsGroup.evaluate((group) => getComputedStyle(group).borderTopColor),
      ),
    );
    const settingsDisclosure = h.page
      .locator("details")
      .filter({ has: h.page.locator("summary").filter({ hasText: /^Device & access settings$/ }) });
    const settingsSummary = h.page.getByText("Device & access settings", { exact: true });
    assert.equal(await settingsDisclosure.getAttribute("open"), null);
    await settingsSummary.focus();
    assert.equal(
      await h.page.evaluate(() => document.activeElement?.textContent),
      "Device & access settings",
    );
    await h.page.keyboard.press("Enter");
    await h.page.getByRole("heading", { name: "Review reminders", exact: true }).waitFor();
    assert.notEqual(await settingsDisclosure.getAttribute("open"), null);
    await h.page.keyboard.press("Enter");
    assert.equal(await settingsDisclosure.getAttribute("open"), null);
    // An empty persisted draft must never look like a funded plan.
    for (let step = 0; step < 4; step++)
      await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
    await h.page.getByText("Incomplete", { exact: true }).waitFor();
    await h.page.getByText("Not yet known", { exact: true }).first().waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Complete setup", exact: true }).count(),
      0,
    );
    assert.equal(
      await h.page.getByRole("heading", { name: "Plan allocation", exact: true }).count(),
      0,
    );
    assert.match(await h.page.locator("main").innerText(), /Still needed:/);
    await h.page.getByRole("button", { name: "Back", exact: true }).click();
    const emptyCommitments = h.page.getByRole("group", {
      name: "Protect what is due",
      exact: true,
    });
    assert.ok(
      !dangerBorders.has(
        await emptyCommitments.evaluate((group) => getComputedStyle(group).borderTopColor),
      ),
    );
    for (let step = 1; step < 4; step++)
      await h.page.getByRole("button", { name: "Back", exact: true }).click();
    await h.page.getByLabel("Base currency").fill("USD");
    await h.page.getByLabel("Household time zone").fill("Example/Unknown");
    await h.page.getByText("Enter a valid time zone.", { exact: true }).waitFor();
    await h.page.getByRole("button", { name: "Use device time zone", exact: true }).click();
    assert.ok((await h.page.getByLabel("Household time zone").inputValue()).length > 0);
    assert.equal(await h.page.getByText("Enter a valid time zone.", { exact: true }).count(), 0);
    await h.page.getByLabel("Household time zone").fill("America/Detroit");
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Pay", exact: true }).waitFor();
    const addIncome = h.page.getByRole("button", {
      name: "Add an income source",
      exact: true,
    });
    if (await addIncome.count()) {
      await addIncome.click();
      await h.page.getByText("Income source", { exact: true }).waitFor();
    }
    await h.page.getByRole("textbox", { name: "Name", exact: true }).fill("Synthetic pay");
    await h.page.getByRole("textbox", { name: "Take-home amount", exact: true }).fill("2100.50");
    const frequency = h.page.locator("button").filter({ hasText: "Irregular" }).first();
    if (await frequency.count()) {
      await frequency.click();
      await h.page.getByRole("option", { name: "Irregular", exact: true }).click();
    }
    const nextDate = h.page.locator('input[type="date"]');
    if (await nextDate.count()) await nextDate.fill("2026-10-09");
    else await fillCalendarDate(h.page, "Next expected date", "2026-10-09");

    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Money today", exact: true }).waitFor();
    const asOfDate = h.page.locator('input[type="date"]');
    if (await asOfDate.count()) await asOfDate.fill("2026-09-29");
    else await fillCalendarDate(h.page, "As-of date", "2026-09-29");
    const availableGroup = h.page.getByRole("group", { name: "Available now", exact: true });
    assert.ok(
      !dangerBorders.has(
        await availableGroup.evaluate((group) => getComputedStyle(group).borderTopColor),
      ),
    );
    await h.page.getByLabel("Available funds").fill("900.25");
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Commitments", exact: true }).waitFor();
    const addCommitments = h.page.getByRole("button", {
      name: "Add commitments",
      exact: true,
    });
    if (await addCommitments.count()) {
      await addCommitments.click();
      await h.page.getByLabel("I have no commitments to add right now").waitFor();
    }
    await h.page.getByRole("button", { name: "Add commitment", exact: true }).click();
    await h.page.getByRole("textbox", { name: "Name", exact: true }).fill("Synthetic obligation");
    await h.page.getByRole("textbox", { name: "Amount", exact: true }).fill("1500.00");
    await fillCalendarDate(h.page, "Next unpaid due date", "2026-10-01");
    await fillCalendarDate(h.page, "Next expected date", "2026-10-01");
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
    assert.ok(
      (await h.page.getByText("−599.75", { exact: true }).count()) > 0,
      "Exact shortfall is not shown",
    );
    await h.page.getByText(/Commitments exceed available funds/).waitFor();
    assert.equal(
      await h.page.getByRole("heading", { name: "Plan allocation", exact: true }).count(),
      0,
    );
    await h.page.getByRole("button", { name: "Back", exact: true }).click();
    await h.page.getByRole("button", { name: "Remove", exact: true }).click();
    await h.page.getByLabel("I have no commitments to add right now").check();
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("button", { name: "Save setup", exact: true }).click();
    await h.page.getByText("Setup saved.", { exact: true }).waitFor();
    assert.match(await h.page.locator("main").innerText(), /USD 900.25/);
    await h.page.screenshot({
      path: await h.outputPath("setup-persisted.png"),
      fullPage: true,
    });
    assert.equal(
      await h.page.getByRole("button", { name: "Complete setup", exact: true }).count(),
      0,
    );
    await h.page.getByRole("button", { name: "Save & continue to Accounts", exact: true }).click();
    await h.page.waitForURL("**/accounts?setup=continue#connections");
    await h.page.getByRole("link", { name: "Finish setup", exact: true }).waitFor();
    await h.settleVisuals();
    await h.page.screenshot({ path: await h.outputPath("setup-accounts-continuation.png") });
    await h.page.getByRole("button", { name: "Add account", exact: true }).click();
    await h.page.getByLabel("Account name").fill("Synthetic setup checking");
    await chooseSelect(h.page, "Account kind", "checking");
    await h.page.getByLabel("Currency", { exact: false }).fill("USD");
    await h.page.getByRole("button", { name: "Save account", exact: true }).click();
    await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
    await h.page.reload();
    await h.page.getByRole("link", { name: "Finish setup", exact: true }).click();
    await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
    for (let step = 0; step < 4; step++)
      await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("button", { name: "Complete setup", exact: true }).click();
    await h.page.waitForURL("**/plan");
    await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
    await h.page
      .getByText(/USD 900\.25/)
      .first()
      .waitFor();
    assert.match(await h.page.locator("main").innerText(), /USD 900.25/);
    await h.page.waitForFunction(() =>
      Array.from(document.querySelectorAll('canvas[data-renderer="typegpu-slug"]')).some(
        (canvas) => Number(canvas.dataset.drawCount) > 0,
      ),
    );
    await h.page.getByRole("button", { name: /Remaining USD/ }).click();
    assert.ok(
      (await h.page.getByRole("button", { name: /Remaining USD/ }).getAttribute("aria-pressed")) ===
        "true",
    );
    const chart = h.page.locator('canvas[data-renderer="typegpu-slug"]');
    await h.page.waitForTimeout(250);
    const draws = await chart.getAttribute("data-draw-count");
    await h.page.waitForTimeout(250);
    assert.equal(
      await chart.getAttribute("data-draw-count"),
      draws,
      "Settled plan chart kept drawing",
    );
    await h.page.screenshot({
      path: await h.outputPath("first-plan.png"),
      fullPage: true,
    });
    await h.visit("/setup");
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
    const preparedSetup = {
      version: 1,
      setupDraft: {
        baseCurrency: { status: "known", value: "USD" },
        householdTimeZone: { status: "known", value: "America/Detroit" },
        asOfOn: { status: "known", value: "2026-09-29" },
        availableFunds: { status: "known", value: { currency: "USD", minor: "77777" } },
        incomeSources: { status: "not-entered" },
        obligations: { status: "known", value: [] },
        emptyObligationsAcknowledged: true,
      },
      incomeCandidates: [
        {
          sourceRow: 0,
          label: "Known synthetic source",
          grossPay: { status: "known", value: { currency: "USD", minor: "200000" } },
          scheduleKindHint: "monthly",
        },
        {
          sourceRow: 1,
          label: "Estimated synthetic source",
          grossPay: { status: "estimated", value: { currency: "USD", minor: "250000" } },
          scheduleKindHint: "semimonthly",
        },
      ],
      strategyDraft: null,
      missing: [],
    };
    const preparedInput = h.page.locator('input[type="file"]');
    const loadPreparedSetup = h.page.getByRole("button", { name: "Load saved setup", exact: true });
    assert.equal(await loadPreparedSetup.count(), 1);
    await preparedInput.setInputFiles({
      name: "prepared-setup-synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(preparedSetup)),
    });
    await h.page
      .getByText(
        "Setup loaded into preview. Review income schedules before adding them. Other prepared items were not imported.",
        { exact: true },
      )
      .waitFor();
    await h.page.getByRole("heading", { name: "Pay", exact: true }).waitFor();
    await h.page.getByText("Known gross per paycheck · USD 2,000.00", { exact: true }).waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Add to setup", exact: true }).count(),
      2,
    );
    assert.ok(
      await h.page.getByRole("button", { name: "Add to setup", exact: true }).first().isDisabled(),
    );
    await h.page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await h.page.setViewportSize({ width: 1180, height: 1000 });
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await h.page.screenshot({
      path: await h.outputPath("setup-import-income-1180.png"),
      fullPage: true,
    });
    await h.page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await h.page.setViewportSize({ width: 390, height: 1000 });
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await h.page.screenshot({
      path: await h.outputPath("setup-import-income-390.png"),
      fullPage: true,
    });
    await h.page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
    await h.page.setViewportSize({ width: 1280, height: 1000 });
    await h.settleVisuals();
    const candidateDayChoices = h.page.locator("button").filter({ hasText: "Choose a day" });
    await candidateDayChoices.first().click();
    await h.page.getByRole("option", { name: "Day 10", exact: true }).click();
    await h.page.getByRole("button", { name: "Add to setup", exact: true }).first().click();
    assert.equal(
      await h.page.getByRole("textbox", { name: "Name", exact: true }).first().inputValue(),
      "Known synthetic source",
    );
    assert.equal(await h.page.getByLabel("Gross amount").first().inputValue(), "2000.00");
    assert.equal(await h.page.getByLabel("Payroll deductions per paycheck").inputValue(), "");
    await h.page.getByLabel("Payroll deductions per paycheck").fill("0");
    await h.page
      .getByText("Estimated gross per paycheck · USD 2,500.00", { exact: true })
      .waitFor();
    const semimonthlyDayChoices = h.page.locator("button").filter({ hasText: "Choose a day" });
    assert.equal(await semimonthlyDayChoices.count(), 2);
    await semimonthlyDayChoices.nth(0).click();
    await h.page.getByRole("option", { name: "Day 5", exact: true }).click();
    const secondDayChoice = h.page.locator("button").filter({ hasText: "Choose a day" }).first();
    await secondDayChoice.click();
    await h.page.getByRole("option", { name: "Day 20", exact: true }).click();
    await h.page.getByRole("button", { name: "Add to setup", exact: true }).click();
    assert.equal(await h.page.getByLabel("Payroll deductions per paycheck").count(), 2);
    assert.equal(await h.page.getByLabel("Gross amount").nth(1).inputValue(), "2500.00");
    assert.equal(
      await h.page.getByLabel("Payroll deductions per paycheck").nth(1).inputValue(),
      "",
    );
    await h.page.getByLabel("Payroll deductions per paycheck").nth(1).fill("0");
    await h.page.getByText("Gross pay remains an estimate.", { exact: true }).waitFor();
    await h.page
      .getByText("This plan uses an estimate. Review it before relying on it.", { exact: true })
      .waitFor();
    await h.page
      .getByRole("navigation", { name: "Plan basics sections" })
      .getByRole("button", { name: "Money today", exact: true })
      .click();
    assert.equal(await h.page.getByLabel("Available funds").inputValue(), "777.77");
    await preparedInput.setInputFiles({
      name: "invalid-synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from('{"version":1,"setupDraft":{"baseCurrency":{"status":"unknown"}}}'),
    });
    await h.page
      .getByText("That setup file is invalid. Your current draft is unchanged.", { exact: true })
      .waitFor();
    assert.equal(await h.page.getByLabel("Available funds").inputValue(), "777.77");
    assert.equal(await preparedInput.inputValue(), "");
    const importedSections = h.page.getByRole("navigation", { name: "Plan basics sections" });
    await importedSections.getByRole("button", { name: "Pay", exact: true }).click();
    const importedNames = await h.page
      .getByRole("textbox", { name: "Name", exact: true })
      .evaluateAll((fields) =>
        fields.map((field) => (field instanceof HTMLInputElement ? field.value : "")),
      );
    assert.ok(importedNames.includes("Known synthetic source"));
    assert.ok(importedNames.includes("Estimated synthetic source"));
    assert.equal(await h.page.getByLabel("Gross amount").first().inputValue(), "2000.00");
    assert.equal(await h.page.getByLabel("Gross amount").nth(1).inputValue(), "2500.00");
    await importedSections.getByRole("button", { name: "Money today", exact: true }).click();
    await preparedInput.setInputFiles({
      name: "oversized-synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.alloc(256 * 1024 + 1, 32),
    });
    await h.page
      .getByText("That file is larger than the 256 KiB limit.", { exact: true })
      .waitFor();
    assert.equal(await h.page.getByLabel("Available funds").inputValue(), "777.77");
    const provenanceDraft = structuredClone(preparedSetup);
    provenanceDraft.setupDraft.availableFundsEvidence = {};
    await preparedInput.setInputFiles({
      name: "observed-provenance-synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(provenanceDraft)),
    });
    await h.page
      .getByText("Prepared setup files cannot establish an observed account balance.", {
        exact: true,
      })
      .waitFor();
    assert.equal(await h.page.getByLabel("Available funds").inputValue(), "777.77");
    assert.equal(await preparedInput.inputValue(), "");
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
    await h.page
      .getByText(/USD 900\.25/)
      .first()
      .waitFor();
    assert.equal(await h.page.getByText(/USD 777\.77/).count(), 0);
    const sections = h.page.getByRole("navigation", { name: "Plan basics sections" });
    await sections.getByRole("button", { name: "Pay", exact: true }).click();
    const savedIncomeNames = await h.page
      .getByRole("textbox", { name: "Name", exact: true })
      .evaluateAll((fields) =>
        fields.map((field) => (field instanceof HTMLInputElement ? field.value : "")),
      );
    assert.ok(!savedIncomeNames.includes("Known synthetic source"));
    assert.ok(!savedIncomeNames.includes("Estimated synthetic source"));
    await sections.getByRole("button", { name: "Money today", exact: true }).click();
    await h.page.getByLabel("Available funds").fill("875.25");
    await sections.getByRole("button", { name: "Household", exact: true }).click();
    await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
    await sections.getByRole("button", { name: "Money today", exact: true }).click();
    assert.equal(await h.page.getByLabel("Available funds").inputValue(), "875.25");
    await sections.getByRole("button", { name: "Changes preview", exact: true }).click();
    await h.page
      .getByText(/USD 875\.25/)
      .first()
      .waitFor();
    await h.page.getByRole("button", { name: "Save draft", exact: true }).click();
    await h.page.getByText("Draft saved. No plan changes were applied.", { exact: true }).waitFor();
    await h.page.getByRole("link", { name: "Back to plan", exact: true }).click();
    await h.page.waitForURL("**/plan");
    await h.page
      .getByText(/USD 900\.25/)
      .first()
      .waitFor();

    await h.visit("/setup");
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
    await h.page
      .getByText(/USD 875\.25/)
      .first()
      .waitFor();
    const savedSections = h.page.getByRole("navigation", { name: "Plan basics sections" });
    await savedSections.getByRole("button", { name: "Money today", exact: true }).click();
    await h.page.getByLabel("Available funds").fill("860.25");
    await savedSections.getByRole("button", { name: "Changes preview", exact: true }).click();
    await h.page
      .getByText(/USD 860\.25/)
      .first()
      .waitFor();
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
    await h.page
      .getByText(/USD 875\.25/)
      .first()
      .waitFor();

    const applySections = h.page.getByRole("navigation", { name: "Plan basics sections" });
    await applySections.getByRole("button", { name: "Money today", exact: true }).click();
    await h.page.getByLabel("Available funds").fill("850.25");
    await applySections.getByRole("button", { name: "Changes preview", exact: true }).click();
    await h.page.getByRole("button", { name: "Apply changes to plan", exact: true }).click();
    await h.page.waitForURL("**/plan");
    await h.page
      .getByText(/USD 850\.25/)
      .first()
      .waitFor();
    await h.page.reload();
    await h.page
      .getByText(/USD 850\.25/)
      .first()
      .waitFor();
    await h.visit("/setup");
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
    await h.page
      .getByText(/USD 850\.25/)
      .first()
      .waitFor();

    const persistedSettingsDisclosure = h.page
      .locator("details")
      .filter({ has: h.page.locator("summary").filter({ hasText: /^Device & access settings$/ }) });
    assert.equal(await persistedSettingsDisclosure.getAttribute("open"), null);
    await h.page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    for (const width of [820, 390]) {
      await h.page.setViewportSize({ width, height: 1000 });
      await h.settleVisuals();
      assert.ok(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "Setup overflow",
      );
      await h.page.screenshot({
        path: await h.outputPath(`setup-dark-${width}.png`),
        fullPage: true,
      });
    }
    const readOnlyCookie = process.env.YACHT_TEST_READ_ONLY_COOKIE;
    if (!readOnlyCookie) throw new Error("Read-only fixture is required.");
    await h.page.context().clearCookies();
    await h.page.context().addCookies([
      {
        name: "CF_Authorization",
        value: readOnlyCookie.slice(readOnlyCookie.indexOf("=") + 1),
        url: h.url,
        secure: true,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    await h.page.reload();
    await h.page
      .getByText("You can review these plan basics, but an owner or editor can make changes.", {
        exact: true,
      })
      .waitFor();
    assert.equal(
      await h.page.getByRole("button", { name: "Load saved setup", exact: true }).count(),
      0,
    );
    const readOnlySections = h.page.getByRole("navigation", { name: "Plan basics sections" });
    assert.ok(
      await readOnlySections.getByRole("button", { name: "Money today", exact: true }).isEnabled(),
    );
    await readOnlySections.getByRole("button", { name: "Money today", exact: true }).click();
    assert.ok(await h.page.getByLabel("Available funds").isDisabled());
    await readOnlySections.getByRole("button", { name: "Household", exact: true }).click();
    assert.ok(await h.page.getByLabel("Base currency").isDisabled());
    await readOnlySections.getByRole("button", { name: "Changes preview", exact: true }).click();
    assert.ok(await h.page.getByRole("button", { name: "Save draft", exact: true }).isDisabled());
    assert.ok(
      await h.page.getByRole("button", { name: "Apply changes to plan", exact: true }).isDisabled(),
    );
    await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
    assert.equal(
      await h.page.locator("[data-voice-enabled]").getAttribute("data-voice-enabled"),
      "false",
    );
    // Speech has its own device suite; keep this authored-help journey muted.
    await h.page.getByRole("button", { name: "Where do I start?", exact: true }).click();
    const editGuidance = h.page.getByText(/Choose the section you want to change\./);
    await editGuidance.waitFor();
    const editGuidanceText = await editGuidance.innerText();
    assert.match(editGuidanceText, /Save draft/);
    assert.match(editGuidanceText, /Apply changes to plan/);
    assert.doesNotMatch(editGuidanceText, /Continue saves each step/i);
    await h.page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
    await h.page.getByRole("button", { name: "What should I reserve?", exact: true }).click();
    await h.page.getByText(/Start with unpaid bills and minimum debt payments/).waitFor();
    await h.page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
    h.assertNoErrors();
    console.log(
      "Setup: first-use shortfall/save/completion, established draft/apply/reload, read-only navigation, and responsive captures passed.",
    );
  }
} catch (error) {
  console.error("Setup journey failed; see the assertion and local synthetic screenshot.");
  await h.page
    .screenshot({
      path: await h.outputPath("setup-failure.png"),
      fullPage: true,
      timeout: 5000,
    })
    .catch(() => {});
  throw error;
} finally {
  await h.close();
}

async function verifyPreparedMerge(h) {
  const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
  assert.ok(fixture, "Prepared merge acceptance requires an isolated synthetic fixture.");
  assert.match(
    basename(realpathSync(fixture)),
    /^(?:yacht-club-auth-test\.[A-Za-z0-9]+|yacht-club-staging-fixture-resume-[A-Za-z0-9]+)$/,
  );
  await h.visit("/setup");
  await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    "synthetic-household",
  );
  const householdId = "synthetic-household";
  const storage = openStorage({ path: `${fixture}/household.sqlite` });
  let expectedRevision;
  let existingStages;
  try {
    expectedRevision = storage.getSetupDraft(householdId)?.revision ?? 0;
    existingStages = {
      budget: storage.getPreparedBudgetReview(householdId),
      reserve: storage.goalPolicies().pendingReserveReview(householdId),
      rules: storage.getPendingInvestmentRuleReview(householdId),
    };
  } finally {
    storage.close();
  }
  const seedNonce = `${Date.now()}-${crypto.randomUUID()}`;
  const original = {
    baseCurrency: { status: "known", value: "USD" },
    householdTimeZone: { status: "known", value: "America/Detroit" },
    asOfOn: { status: "known", value: "2026-10-02" },
    availableFunds: { status: "known", value: { currency: "USD", minor: "245000" } },
    incomeSources: {
      status: "known",
      value: [
        {
          id: "synthetic-pay",
          label: "Synthetic known income",
          schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
          pay: {
            mode: "net",
            takeHome: { status: "known", value: { currency: "USD", minor: "200000" } },
          },
        },
      ],
    },
    obligations: {
      status: "known",
      value: [
        {
          id: "synthetic-rent",
          label: "Synthetic known obligation",
          amount: { status: "known", value: { currency: "USD", minor: "120000" } },
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
          nextDueOn: "2026-11-01",
          essential: true,
        },
      ],
    },
    emptyObligationsAcknowledged: false,
  };
  const seeded = await h.page.evaluate(
    async ({ householdId, original, expectedRevision, seedNonce }) => {
      const m = await import("/packages/data/src/setup-client.ts");
      const c = m.createSetupFateClient();
      const { result, error } = await c.mutations.setup.save({
        input: {
          householdId,
          expectedRevision,
          draft: original,
          requestId: `synthetic-prepared-merge-baseline-${seedNonce}`,
        },
        view: m.setupView,
      });
      return error?.code ?? result?.revision;
    },
    { householdId, original, expectedRevision, seedNonce },
  );
  assert.equal(
    seeded,
    expectedRevision + 1,
    "Seed baseline through the authenticated Fate setup client.",
  );
  const seededStages = await h.page.evaluate(
    async ({ householdId, original, expectedRevision, seedNonce, existingStages }) => {
      const m = await import("/packages/data/src/setup-client.ts");
      const c = m.createSetupFateClient();
      const { result, error } = await c.mutations.setup.save({
        input: {
          householdId,
          expectedRevision,
          draft: original,
          preparedBudgetUpdate: {
            expectedStageId: existingStages.budget?.id ?? null,
            budget: {
              currency: "USD",
              categories: [],
              allocations: [],
              candidates: [
                {
                  sourceKey: "synthetic-unresolved",
                  label: "Synthetic staged budget",
                  targetKind: "budget-category",
                  funding: "available-cash",
                  amount: { kind: "fixed", amount: { currency: "USD", minor: "1234" } },
                  cadenceHint: "monthly",
                },
              ],
            },
          },
          requestId: `synthetic-prepared-merge-budget-${seedNonce}`,
        },
        view: m.setupView,
      });
      if (error) return error.code;
      const g = await import("/packages/data/src/goal-policy-client.ts");
      const gc = g.createGoalPolicyClient();
      const reserve = await gc.mutations.goalPolicy.stageReserve({
        input: {
          householdId,
          expectedStageId: existingStages.reserve?.id ?? null,
          requestId: `synthetic-prepared-merge-reserve-${seedNonce}`,
          draft: {
            id: "synthetic-reserve",
            label: "Synthetic reserve",
            months: 3,
            monthlySpending: null,
            minimum: null,
            reportedBalance: null,
            reportedBalanceOn: null,
            source: "Independent synthetic reserve evidence",
          },
        },
        view: g.goalPolicyView,
      });
      if (reserve.error) return reserve.error.code;
      const i = await import("/packages/data/src/investment-client.ts");
      const ic = i.createInvestmentClient();
      const rules = await ic.mutations.investment.stageRuleReview({
        input: {
          householdId,
          expectedStageId: existingStages.rules?.id ?? null,
          requestId: `synthetic-prepared-merge-rules-${seedNonce}`,
          candidates: [
            {
              sourceKey: "synthetic-rule",
              basis: "Synthetic evidence",
              source: "Prepared household plan: sell rules",
              triggers: [
                { kind: "cost-basis-multiple", multipleBasisPoints: 13750, saleBasisPoints: 1250 },
              ],
              retainedBasisPoints: 5000,
              salePercentageScope: null,
              unresolved: ["Choose an eligible holding"],
            },
          ],
        },
        view: i.investmentRuleReviewView,
      });
      return rules.error?.code ?? { setupRevision: result?.revision };
    },
    { householdId, original, expectedRevision: expectedRevision + 1, seedNonce, existingStages },
  );
  assert.equal(
    typeof seededStages,
    "object",
    "Seed all review stages using authenticated Fate clients.",
  );
  assert.equal(seededStages.setupRevision, expectedRevision + 2);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
  const read = () => {
    const storage = openStorage({ path: `${fixture}/household.sqlite` });
    try {
      return {
        setup: storage.getSetupDraft(householdId),
        plan: storage.getHouseholdPlan(householdId),
        budget: storage.householdStrategy().latestSnapshot(householdId),
        pending: storage.getPreparedBudgetReview(householdId),
        reserve: storage.goalPolicies().pendingReserveReview(householdId),
        rules: storage.getPendingInvestmentRuleReview(householdId),
      };
    } finally {
      storage.close();
    }
  };
  let before = read();
  assert.ok(before.pending && before.reserve && before.rules);
  assert.equal(before.setup.draft.incomeSources.value[0].label, "Synthetic known income");
  assert.equal(before.setup.draft.obligations.value[0].label, "Synthetic known obligation");
  const partial = {
    version: 1,
    setupDraft: {
      baseCurrency: { status: "not-entered" },
      householdTimeZone: { status: "not-entered" },
      asOfOn: { status: "not-entered" },
      availableFunds: { status: "estimated", value: { currency: "USD", minor: "100" } },
      incomeSources: { status: "not-entered" },
      obligations: { status: "not-entered" },
      emptyObligationsAcknowledged: false,
    },
    missing: [],
  };
  const input = h.page.locator('input[type="file"]');
  const load = async (payload, name = "partial-prepared-merge.json") => {
    await input.setInputFiles({
      name,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(payload)),
    });
    await h.page.waitForFunction(() => document.querySelector('input[type="file"]')?.value === "");
  };
  await load(partial);
  await h.page.getByText(/Setup loaded into preview/).waitFor();
  assert.deepEqual(read(), before, "File load is preview-only.");
  await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Save setup", exact: true }).click();
  await h.page.getByText("Setup saved.", { exact: true }).waitFor();
  const preserved = read();
  assert.deepEqual(
    preserved.setup.draft,
    original,
    "Absent and estimated source fields preserve every established answer.",
  );
  assert.deepEqual(preserved.pending.budget, before.pending.budget);
  assert.deepEqual(preserved.reserve, before.reserve);
  assert.deepEqual(preserved.rules, before.rules);
  before = preserved;
  await input.setInputFiles({
    name: "malformed-synthetic.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1,"setupDraft":'),
  });
  await h.page.waitForFunction(() => document.querySelector('input[type="file"]')?.value === "");
  await h.page
    .getByText("That setup file is invalid. Your current draft is unchanged.", { exact: true })
    .waitFor();
  assert.deepEqual(read(), before, "Malformed JSON preserves preview and all staged reviews.");
  const bad = structuredClone(partial);
  bad.setupDraft.baseCurrency = { status: "known", value: "CAD" };
  bad.setupDraft.availableFunds = { status: "known", value: { currency: "USD", minor: "500" } };
  await load(bad, "currency-conflict.json");
  await h.page
    .getByText("That setup file is invalid. Your current draft is unchanged.", { exact: true })
    .waitFor();
  assert.deepEqual(read(), before, "Malformed or conflicting file preserves all staged records.");
  const knownChange = structuredClone(partial);
  knownChange.setupDraft.availableFunds = {
    status: "known",
    value: { currency: "USD", minor: "260000" },
  };
  await load(knownChange, "known-funds-change.json");
  await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
  assert.deepEqual(read(), before, "A valid known change remains preview-only until Save setup.");
  await h.page.getByRole("button", { name: "Save setup", exact: true }).click();
  await h.page.getByText("Setup saved.", { exact: true }).waitFor();
  const saved = read();
  assert.equal(saved.setup.draft.baseCurrency.value, "USD");
  assert.equal(saved.setup.draft.householdTimeZone.value, "America/Detroit");
  assert.equal(saved.setup.draft.asOfOn.value, "2026-10-02");
  assert.deepEqual(saved.setup.draft.availableFunds, knownChange.setupDraft.availableFunds);
  assert.deepEqual(saved.setup.draft.incomeSources, original.incomeSources);
  assert.deepEqual(saved.setup.draft.obligations, original.obligations);
  assert.deepEqual(saved.pending.budget.candidates, before.pending.budget.candidates);
  assert.equal(saved.pending.budget.currency, before.pending.budget.currency);
  assert.equal(saved.pending.setupRevision, saved.setup.revision);
  assert.deepEqual(
    saved.reserve,
    before.reserve,
    "Omitted reserve keeps its stage ID and content.",
  );
  assert.deepEqual(
    saved.rules,
    before.rules,
    "Omitted investment candidates keep their stage ID and content.",
  );
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
  assert.equal((await read()).setup.draft.availableFunds.value.minor, "260000");
  for (const [width, height] of [
    [1180, 820],
    [390, 844],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({
      colorScheme: width === 390 ? "dark" : "light",
      reducedMotion: "reduce",
    });
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await h.page.screenshot({
      path: await h.outputPath(`setup-prepared-merge-${width}.png`),
      fullPage: true,
    });
  }
  h.assertNoErrors();
  console.log(
    "PASS prepared merge: partial file preserves known income/obligation/currency, rejects conflicting currency, saves an explicit known balance change, and retains staged reviews through reload.",
  );
}

async function verifyPreparedReviewOnly(h) {
  const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
  assert.ok(fixture, "Prepared review-only acceptance requires an isolated synthetic fixture.");
  assert.match(
    basename(realpathSync(fixture)),
    /^(?:yacht-club-auth-test\.[A-Za-z0-9]+|yacht-club-staging-fixture-resume-[A-Za-z0-9]+)$/,
  );
  const householdId = "synthetic-household";
  const nonce = `${Date.now()}-${crypto.randomUUID()}`;
  const draft = {
    baseCurrency: { status: "known", value: "USD" },
    householdTimeZone: { status: "known", value: "America/Detroit" },
    asOfOn: { status: "known", value: "2026-10-02" },
    availableFunds: { status: "known", value: { currency: "USD", minor: "245000" } },
    incomeSources: {
      status: "known",
      value: [
        {
          id: "synthetic-pay",
          label: "Synthetic known income",
          schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
          pay: {
            mode: "net",
            takeHome: { status: "known", value: { currency: "USD", minor: "200000" } },
          },
        },
      ],
    },
    obligations: { status: "known", value: [] },
    emptyObligationsAcknowledged: true,
  };
  await h.visit("/setup");
  await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
  const initial = openStorage({ path: `${fixture}/household.sqlite` });
  let revision;
  try {
    revision = initial.getSetupDraft(householdId)?.revision ?? 0;
    assert.equal(
      initial.getSetupDraft(householdId),
      null,
      "This slice requires a fresh setup fixture.",
    );
  } finally {
    initial.close();
  }
  const savedBaseline = await h.page.evaluate(
    async ({ householdId, draft, revision, nonce }) => {
      const m = await import("/packages/data/src/setup-client.ts");
      const client = m.createSetupFateClient();
      const { result, error } = await client.mutations.setup.save({
        input: {
          householdId,
          expectedRevision: revision,
          draft,
          requestId: `prepared-review-only-baseline-${nonce}`,
        },
        view: m.setupView,
      });
      return { revision: result?.revision, error: error?.code };
    },
    { householdId, draft, revision, nonce },
  );
  assert.equal(savedBaseline.error, undefined);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Continue", exact: true }).click();
  await h.page.getByRole("heading", { name: "Pay", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Continue", exact: true }).click();
  await h.page.getByRole("heading", { name: "Money today", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Continue", exact: true }).click();
  await h.page.getByRole("heading", { name: "Commitments", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Continue", exact: true }).click();
  await h.page.getByRole("heading", { name: "First plan", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Save & continue to Accounts", exact: true }).click();
  await h.page.waitForURL("**/accounts?setup=continue#connections");
  await h.page.getByRole("button", { name: "Add account", exact: true }).click();
  await h.page.getByLabel("Account name").fill("Synthetic review-only checking");
  await chooseSelect(h.page, "Account kind", "checking");
  await h.page.getByLabel("Currency", { exact: false }).fill("USD");
  await h.page.getByRole("button", { name: "Save account", exact: true }).click();
  await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
  const completionStorage = openStorage({ path: `${fixture}/household.sqlite` });
  let completionRevision;
  let completionDraft;
  try {
    const persisted = completionStorage.getSetupDraft(householdId);
    assert.ok(persisted, "The synthetic setup draft remains persisted before completion.");
    completionRevision = persisted.revision;
    completionDraft = persisted.draft;
  } finally {
    completionStorage.close();
  }
  const savedIncompleteDraft = await h.page.evaluate(
    async ({ householdId, revision, draft, nonce }) => {
      const m = await import("/packages/data/src/setup-client.ts");
      const client = m.createSetupFateClient();
      const { result, error } = await client.mutations.setup.complete({
        input: { householdId, expectedRevision: revision },
        view: m.setupView,
      });
      if (error) return { stage: "complete", code: error.code };
      if (!result?.completion) return { stage: "complete", code: "missing-completion" };
      const changed = { ...draft, householdTimeZone: { status: "not-entered" } };
      const saved = await client.mutations.setup.save({
        input: {
          householdId,
          expectedRevision: revision,
          draft: changed,
          requestId: `prepared-review-only-incomplete-${nonce}`,
        },
        view: m.setupView,
      });
      if (saved.error) return { stage: "save-incomplete-draft", code: saved.error.code };
      return { stage: "saved-incomplete-draft", revision: saved.result?.revision };
    },
    { householdId, revision: completionRevision, draft: completionDraft, nonce },
  );
  assert.equal(
    savedIncompleteDraft.stage,
    "saved-incomplete-draft",
    `Prepared review seed failed at ${savedIncompleteDraft.stage}: ${savedIncompleteDraft.code ?? "unknown"}`,
  );
  const reviewSeed = await h.page.evaluate(
    async ({ householdId, nonce, syntheticCandidates }) => {
      const goal = await import("/packages/data/src/goal-policy-client.ts");
      const goalClient = goal.createGoalPolicyClient();
      const reserve = await goalClient.mutations.goalPolicy.stageReserve({
        input: {
          householdId,
          expectedStageId: null,
          requestId: `prepared-review-only-reserve-${nonce}`,
          draft: {
            id: `synthetic-reserve-${nonce}`,
            label: "Synthetic reserve review",
            months: 3,
            monthlySpending: null,
            minimum: null,
            reportedBalance: null,
            reportedBalanceOn: null,
            source: "Independent synthetic reserve evidence",
          },
        },
        view: goal.goalPolicyView,
      });
      if (reserve.error) return { error: `reserve:${reserve.error.code}` };
      const investment = await import("/packages/data/src/investment-client.ts");
      const investmentClient = investment.createInvestmentClient();
      const rules = await investmentClient.mutations.investment.stageRuleReview({
        input: {
          householdId,
          expectedStageId: null,
          requestId: `prepared-review-only-rules-${nonce}`,
          candidates: syntheticCandidates,
        },
        view: investment.investmentRuleReviewView,
      });
      return rules.error ? { error: `rules:${rules.error.code}` } : { reserve: true, rules: true };
    },
    { householdId, nonce, syntheticCandidates: syntheticRuleCandidates },
  );
  assert.deepEqual(reviewSeed, { reserve: true, rules: true });
  await h.visit("/setup");
  await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
  const read = () => {
    const storage = openStorage({ path: `${fixture}/household.sqlite` });
    try {
      return {
        setup: storage.getSetupDraft(householdId),
        plan: storage.getHouseholdPlan(householdId),
        budget: storage.householdStrategy().latestSnapshot(householdId),
        pending: storage.getPreparedBudgetReview(householdId),
        reserve: storage.goalPolicies().pendingReserveReview(householdId),
        rules: storage.getPendingInvestmentRuleReview(householdId),
      };
    } finally {
      storage.close();
    }
  };
  const baseline = read();
  assert.ok(baseline.plan, "The persisted household plan proves setup completion.");
  assert.equal(baseline.plan.sourceDraft.householdTimeZone.value, "America/Detroit");
  assert.deepEqual(baseline.setup.draft.householdTimeZone, { status: "not-entered" });
  assert.ok(baseline.reserve && baseline.rules);
  const saveDraft = h.page.getByRole("button", { name: "Save draft", exact: true });
  assert.ok(await saveDraft.isDisabled(), "An untouched incomplete saved draft starts disabled.");
  await h.page.locator('input[type="file"]').setInputFiles({
    name: "malformed-review-only.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1,"setupDraft":'),
  });
  await h.page
    .getByText("That setup file is invalid. Your current draft is unchanged.", { exact: true })
    .waitFor();
  assert.ok(await saveDraft.isDisabled(), "Malformed input cannot unlock Save draft.");
  assert.deepEqual(read(), baseline);
  const prepared = {
    version: 1,
    strategyDraft: null,
    setupDraft: {
      baseCurrency: { status: "not-entered" },
      householdTimeZone: { status: "not-entered" },
      asOfOn: { status: "not-entered" },
      availableFunds: { status: "not-entered" },
      incomeSources: { status: "not-entered" },
      obligations: { status: "not-entered" },
      emptyObligationsAcknowledged: false,
    },
    budgetCandidates: [
      {
        sourceKey: `synthetic-review-only-${nonce}`,
        label: "Synthetic review-only budget",
        targetKind: "budget-category",
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "1850" } },
        cadenceHint: "monthly",
      },
    ],
    missing: [],
  };
  await h.page.locator('input[type="file"]').setInputFiles({
    name: "prepared-review-only.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(prepared)),
  });
  await h.page.getByText(/Setup loaded into preview/).waitFor();
  assert.ok(
    await saveDraft.isEnabled(),
    "A valid prepared review enables explicit Save draft with unchanged fields.",
  );
  assert.equal(
    await h.page.getByRole("button", { name: "Apply changes to plan", exact: true }).isDisabled(),
    true,
  );
  assert.deepEqual(read(), baseline, "Preparation load remains preview-only.");
  await saveDraft.click();
  await h.page.getByText("Draft saved. No plan changes were applied.", { exact: true }).waitFor();
  const saved = read();
  assert.deepEqual(
    saved.setup.draft,
    baseline.setup.draft,
    "Review-only save persists an exactly unchanged setup draft.",
  );
  assert.deepEqual(
    saved.plan,
    baseline.plan,
    "Review-only save preserves the completed plan snapshot.",
  );
  assert.deepEqual(saved.budget, baseline.budget, "Review staging does not activate the budget.");
  assert.equal(
    saved.pending.budget.candidates[0].sourceKey,
    prepared.budgetCandidates[0].sourceKey,
  );
  assert.deepEqual(saved.reserve, baseline.reserve);
  assert.deepEqual(saved.rules, baseline.rules);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
  assert.deepEqual(read(), saved, "Unchanged setup and staged reviews persist after reload.");
  h.assertNoErrors();
  console.log(
    "PASS prepared-review-only: malformed input keeps Save draft disabled; valid omitted-field preparation enables explicit save without changing the completed setup, active budget, reserve review, or investment review.",
  );
}

async function verifyBudgetHandoff(
  h,
  firstUse = false,
  withReserve = false,
  withRules = false,
  paycheckImport = false,
) {
  const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
  assert.ok(fixture, "Budget handoff requires an isolated synthetic fixture.");
  assert.match(
    basename(realpathSync(fixture)),
    /^(?:yacht-club-auth-test\.[A-Za-z0-9]+|yacht-club-staging-fixture-resume-[A-Za-z0-9]+)$/,
  );
  let releaseReserveRead = () => {};
  const stagedReviewEndpoint = withRules ? "**/api/investments" : "**/api/goal-policy";
  const initialReserveRead =
    withReserve || withRules ? h.page.waitForRequest(stagedReviewEndpoint) : null;
  if (withReserve || withRules) {
    const ready = new Promise((resolve) => {
      releaseReserveRead = resolve;
    });
    await h.page.route(stagedReviewEndpoint, async (route) => {
      await ready;
      await route.continue();
    });
  }
  await h.visit("/setup");
  if (initialReserveRead) {
    await initialReserveRead;
    assert.equal(
      await h.page.locator('input[type="file"]').count(),
      0,
      "The setup loader waits for staged reviews before accepting another file",
    );
    releaseReserveRead();
  }
  await h.page
    .getByRole("heading", { name: firstUse ? "Household" : "Changes preview", exact: true })
    .waitFor();
  if (withReserve || withRules) await h.page.unroute(stagedReviewEndpoint);
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    "synthetic-household",
  );
  function readState() {
    const storage = openStorage({ path: `${fixture}/household.sqlite` });
    try {
      return {
        setup: storage.getSetupDraft("synthetic-household"),
        budget: storage.householdStrategy().latestSnapshot("synthetic-household"),
        pending: storage.getPreparedBudgetReview("synthetic-household"),
        ...(withRules
          ? {
              pendingRules: storage.getPendingInvestmentRuleReview("synthetic-household"),
              book: storage.getInvestmentBook("synthetic-household"),
            }
          : {}),
      };
    } finally {
      storage.close();
    }
  }
  const before = readState();
  if (firstUse) {
    assert.equal(before.setup, null, "First-use acceptance requires a fresh synthetic household.");
    assert.equal(before.budget, null);
    assert.equal(before.pending, null);
  } else assert.ok(before.setup?.draft);
  const setupDraft = before.setup?.draft ?? {
    baseCurrency: { status: "known", value: "USD" },
    householdTimeZone: { status: "known", value: "America/Detroit" },
    asOfOn: { status: "known", value: paycheckImport ? "2026-10-09" : "2026-10-02" },
    availableFunds: { status: "known", value: { currency: "USD", minor: "200000" } },
    incomeSources: {
      status: "known",
      value: [
        {
          id: "synthetic-income",
          label: "Synthetic pay",
          schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
          pay: {
            mode: "net",
            takeHome: { status: "known", value: { currency: "USD", minor: "200000" } },
          },
        },
      ],
    },
    obligations: { status: "known", value: [] },
    emptyObligationsAcknowledged: true,
  };
  const id = `synthetic-handoff-${Date.now()}`;
  const mappedLabel = `${id} mapped`;
  const pendingLabel = `${id} pending`;
  const file = {
    version: 1,
    setupDraft,
    incomeCandidates: [],
    strategyDraft: {
      currency: "USD",
      categories: [{ id: `${id}-mapped`, label: mappedLabel }],
      allocations: [
        {
          sourceKey: `${id}-mapped`,
          id: `${id}-mapped-rule`,
          label: mappedLabel,
          target: { kind: "budget-category", id: `${id}-mapped` },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "12525" } },
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 3 } },
          startsOn: "2026-10-02",
          endsOn: null,
        },
      ],
    },
    budgetCandidates: [
      {
        sourceKey: `${id}-pending`,
        label: pendingLabel,
        targetKind: "budget-category",
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "3333" } },
        cadenceHint: "monthly",
      },
    ],
    missing: [],
    ...(withRules ? { investmentRuleCandidates: syntheticRuleCandidates } : {}),
    ...(withReserve
      ? {
          reserveDraft: {
            id: "synthetic-emergency",
            label: "Emergency reserve",
            months: 3,
            monthlySpending: null,
            minimum: null,
            reportedBalance: null,
            reportedBalanceOn: null,
            source: "Independent synthetic reserve plan",
          },
        }
      : {}),
  };
  const load = (payload) =>
    h.page.locator('input[type="file"]').setInputFiles({
      name: "prepared-plan-synthetic.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(payload)),
    });
  await load(file);
  await h.page
    .getByText(
      withRules
        ? "Setup loaded into preview. Save setup to keep your reviews, then review the imported conditions in Investments."
        : withReserve
          ? "Setup loaded into preview. Save setup to keep your budget and reserve reviews, then finish them on Plan."
          : firstUse
            ? "Setup loaded into preview. Continue to accounts to save it, then return to review your budget."
            : "Setup loaded into preview. Apply setup to review your budget allocations.",
      {
        exact: true,
      },
    )
    .waitFor();
  assert.deepEqual(readState(), before, "Loading the plan changes neither setup nor budget.");
  await load({ ...file, strategyDraft: { syntheticOnly: true } });
  await h.page
    .getByText("That setup file is invalid. Your current draft is unchanged.", { exact: true })
    .waitFor();
  assert.deepEqual(
    readState(),
    before,
    "Invalid mapped policy preserves the complete prior import.",
  );
  if (withRules) {
    await load({
      ...file,
      investmentRuleCandidates: [
        {
          ...syntheticRuleCandidates[0],
          triggers: [
            { kind: "cost-basis-multiple", multipleBasisPoints: "1.375", saleBasisPoints: 2000 },
          ],
        },
      ],
    });
    await h.page
      .getByText("That setup file is invalid. Your current draft is unchanged.", { exact: true })
      .waitFor();
    assert.deepEqual(
      readState(),
      before,
      "Malformed conditions cannot write any source or policy.",
    );
  }
  if (firstUse) {
    assert.equal(
      await h.page.getByRole("button", { name: "Complete setup", exact: true }).count(),
      0,
    );
    await h.page.getByRole("button", { name: "Save & continue to Accounts", exact: true }).click();
    await h.page.waitForURL("**/accounts?setup=continue#connections");
    const staged = readState();
    assert.ok(staged.pending, "Continuing to accounts must persist the pending review.");
    assert.equal(staged.pending.setupRevision, staged.setup.revision);
    assert.deepEqual(staged.budget, before.budget);
    await h.page.reload();
    await h.page.getByRole("button", { name: "Add account", exact: true }).click();
    await h.page.getByLabel("Account name").fill("Synthetic budget checking");
    await chooseSelect(h.page, "Account kind", "checking");
    await h.page.getByLabel("Currency", { exact: false }).fill("USD");
    await h.page.getByRole("button", { name: "Save account", exact: true }).click();
    await h.page.getByRole("group", { name: "Account details" }).waitFor({ state: "detached" });
    await h.page.getByRole("link", { name: "Finish setup", exact: true }).click();
    await h.page.getByRole("heading", { name: "Household", exact: true }).waitFor();
    for (let step = 0; step < 4; step++)
      await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("button", { name: "Complete setup", exact: true }).click();
  } else {
    await h.page.getByRole("button", { name: "Apply changes to plan", exact: true }).click();
  }
  const review = h.page.getByRole("region", { name: "Review imported budget", exact: true });
  await review.waitFor();
  assert.equal(new URL(h.page.url()).pathname, "/setup");
  assert.deepEqual(
    readState().budget,
    before.budget,
    "Setup completion cannot activate allocations.",
  );
  const staged = readState();
  assert.ok(staged.pending);
  assert.equal(staged.pending.setupRevision, staged.setup.revision);
  await h.page.reload();
  await review.waitFor();
  assert.deepEqual(readState(), staged, "Reload resumes without another source load or write.");

  // A completed owner can resume the same staged review from the dedicated Budget route.
  await h.visit("/budget");
  await h.page.getByRole("heading", { name: "Budget", exact: true, level: 1 }).waitFor();
  await h.page.getByRole("heading", { name: "Review prepared budget", exact: true }).waitFor();
  assert.equal(await h.page.getByLabel("Imported budget allocations", { exact: true }).count(), 1);
  assert.deepEqual(
    readState(),
    staged,
    "Opening Budget resumes without consuming or saving the stage.",
  );

  // A read-only member sees the saved budget only and cannot mutate the staged review.
  const readOnlyCookie = process.env.YACHT_TEST_READ_ONLY_COOKIE;
  const ownerCookie = process.env.YACHT_TEST_OWNER_COOKIE;
  assert.ok(readOnlyCookie, "Read-only fixture is required for prepared budget authorization.");
  assert.ok(ownerCookie, "Owner fixture is required to resume the prepared budget.");
  await h.page.context().clearCookies();
  await h.page.context().addCookies([
    {
      name: "CF_Authorization",
      value: readOnlyCookie.slice(readOnlyCookie.indexOf("=") + 1),
      url: h.url,
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Budget", exact: true, level: 1 }).waitFor();
  assert.equal(
    await h.page.getByRole("heading", { name: "Review prepared budget", exact: true }).count(),
    0,
  );
  assert.equal(await h.page.getByLabel("Imported budget allocations", { exact: true }).count(), 0);
  assert.equal(await h.page.getByRole("button", { name: "Save budget", exact: true }).count(), 0);
  assert.equal(
    await h.page.getByRole("button", { name: "Discard import", exact: true }).count(),
    0,
  );
  const denial = await h.page.evaluate(
    async ({ setup, stage }) => {
      const m = await import("/packages/data/src/setup-client.ts");
      const client = m.createSetupFateClient();
      try {
        const result = await client.mutations.setup.save({
          input: {
            householdId: "synthetic-household",
            expectedRevision: setup.revision,
            draft: setup.draft,
            requestId: `synthetic-read-only-stage-${crypto.randomUUID()}`,
            preparedBudgetUpdate: { expectedStageId: stage.id, budget: stage.budget },
          },
          view: m.setupView,
        });
        return result.error?.code ?? null;
      } catch (error) {
        return error.code;
      }
    },
    { setup: staged.setup, stage: staged.pending },
  );
  assert.equal(denial, "FORBIDDEN", "Read-only members cannot restage prepared budgets.");
  assert.deepEqual(
    readState(),
    staged,
    "Denied read-only mutation leaves the stage and policy unchanged.",
  );

  // Cancel exits the local editor only; after reload the still-pending stage is available again.
  await h.page.context().clearCookies();
  await h.page.context().addCookies([
    {
      name: "CF_Authorization",
      value: ownerCookie.slice(ownerCookie.indexOf("=") + 1),
      url: h.url,
      secure: true,
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Review prepared budget", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save budget", exact: true })
    .waitFor({ state: "detached" });
  assert.deepEqual(readState(), staged, "Cancel leaves the durable prepared review unchanged.");
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Review prepared budget", exact: true }).waitFor();
  await h.page.getByLabel("Imported budget allocations", { exact: true }).waitFor();
  assert.equal(
    await h.page.getByRole("button", { name: "Save budget", exact: true }).isEnabled(),
    false,
    "The unresolved imported candidate must be mapped before saving.",
  );
  assert.deepEqual(
    readState(),
    staged,
    "Reload restores the canceled review without another write.",
  );

  // Preserve the existing setup-route edit and responsive acceptance for the same stage.
  await h.visit("/setup");
  await review.waitFor();
  await review.getByRole("button", { name: "Cancel", exact: true }).click();
  await h.page.waitForURL("**/plan");
  assert.deepEqual(readState(), staged, "Cancel preserves the staged review without activation.");
  await h.visit("/setup");
  await review.waitFor();
  const imported = review.getByLabel("Imported budget allocations", { exact: true });
  await imported.waitFor();
  assert.equal(
    await review.getByRole("button", { name: "Save budget", exact: true }).isEnabled(),
    false,
  );
  await chooseSelect(imported, "Destination", "New category");
  await fillCalendarDate(imported, "Starts", "2026-10-02");
  if (paycheckImport) {
    const schedule = imported.getByRole("button", { name: /(?:^| )Schedule$/ });
    assert.equal(await schedule.isEnabled(), true, "Imported categories support schedule changes.");
    assert.match(
      await schedule.innerText(),
      /Monthly/,
      "Explicit source cadence is retained initially.",
    );
    await imported.getByLabel("Monthly day", { exact: true }).fill("3");
    await chooseSelect(imported, "Schedule", "Per paycheck");
    assert.equal(await imported.getByLabel("Monthly day", { exact: true }).count(), 0);
    assert.equal(
      await imported.getByRole("button", { name: "Add to budget", exact: true }).isEnabled(),
      false,
      "A per-paycheck allocation requires an explicitly chosen income source.",
    );
    await chooseSelect(imported, "Schedule income source", "Synthetic pay");
  } else await imported.getByLabel("Monthly day", { exact: true }).fill("3");
  await imported.getByRole("button", { name: "Add to budget", exact: true }).click();
  assert.equal(
    await review.getByRole("button", { name: "Save budget", exact: true }).isEnabled(),
    true,
  );
  for (const [width, height, colorScheme] of [
    [1180, 820, "light"],
    [820, 1180, "dark"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const rail = review.getByRole("group", { name: "Choose an allocation", exact: true });
    if (await rail.isVisible())
      assert.ok(
        await rail.evaluate((element) => {
          const rows = [...element.querySelectorAll("button[aria-pressed]")];
          return rows.every(
            (row, index) =>
              index === 0 ||
              row.getBoundingClientRect().top >= rows[index - 1].getBoundingClientRect().bottom,
          );
        }),
        "Allocation rows must retain their height inside the scrollable rail.",
      );
    await review.screenshot({
      path: await h.outputPath(
        `setup-budget-${paycheckImport ? "paycheck-import" : "handoff"}-${width}-${colorScheme}.png`,
      ),
    });
  }
  await review.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText("Budget saved.", { exact: true }).waitFor();
  const after = readState();
  assert.equal(after.budget.revision, (before.budget?.revision ?? 0) + 1);
  assert.equal(
    after.budget.allocations.find((r) => r.label === mappedLabel).amount.amount.minor,
    "12525",
  );
  assert.equal(
    after.budget.allocations.find((r) => r.label === pendingLabel).amount.amount.minor,
    "3333",
  );
  if (paycheckImport)
    assert.deepEqual(after.budget.allocations.find((r) => r.label === pendingLabel).schedule, {
      kind: "per-paycheck",
      incomeSourceId: "synthetic-income",
    });
  for (const rule of before.budget?.allocations ?? [])
    assert.deepEqual(
      after.budget.allocations.find((r) => r.id === rule.id),
      rule,
    );
  assert.deepEqual(after.budget.investmentCoverage, before.budget?.investmentCoverage ?? null);
  assert.equal(after.pending, null, "Budget save atomically consumes the staged review.");
  await h.visit("/budget");
  await h.page.waitForURL("**/budget");
  await h.page.getByRole("heading", { name: "Budget", exact: true, level: 1 }).waitFor();
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Budget", exact: true, level: 1 }).waitFor();
  assert.equal(
    Number(await h.page.locator("[data-budget-breakdown]").getAttribute("data-budget-revision")),
    after.budget.revision,
  );
  assert.deepEqual(readState().budget, after.budget, "Plan reload preserves saved policy.");
  if (paycheckImport) {
    const graph = h.page.locator("[data-budget-breakdown]");
    await graph.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(
      () =>
        Number(
          document.querySelector("[data-budget-breakdown] canvas")?.getAttribute("data-draw-count"),
        ) > 0,
    );
    assert.equal(
      await graph.locator("[data-budget-ring]").getAttribute("data-renderer"),
      "typegpu-slug",
    );
    assert.equal(
      await graph.getAttribute("data-budget-cash-minor"),
      "3333",
      "This saved period resolves the fixed target once on its configured payday.",
    );
    const dates = await h.page.evaluate(async (strategy) => {
      const { resolveStrategyPeriod } = await import("/packages/domain/src/household-strategy.ts");
      return ["2026-10-09", "2026-10-23"].map((start, index) =>
        resolveStrategyPeriod(
          strategy,
          { startsOn: start, endsOn: index ? "2026-11-05" : "2026-10-22" },
          [],
          [
            {
              incomeSourceId: "synthetic-income",
              schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
            },
          ],
        )
          .entries.filter(
            (e) =>
              strategy.allocations.find((rule) => rule.id === e.allocationId)?.schedule.kind ===
              "per-paycheck",
          )
          .map((e) => e.on),
      );
    }, after.budget);
    assert.deepEqual(
      dates,
      [["2026-10-09"], ["2026-10-23"]],
      "Recurring dates derive from the income schedule without another manual anchor.",
    );
    await graph.screenshot({
      path: await h.outputPath("budget-import-paycheck-saved-390-dark.png"),
    });
  }
  await h.visit("/setup");
  await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
  assert.equal(await review.count(), 0, "Consumed imports must not reappear after navigation.");
  await load(file);
  await h.page.getByRole("button", { name: "Apply changes to plan", exact: true }).click();
  await review.waitFor();
  const beforeDiscard = readState();
  assert.ok(beforeDiscard.pending);
  await review.getByRole("button", { name: "Discard import", exact: true }).click();
  await h.page.waitForURL("**/plan");
  const afterDiscard = readState();
  assert.equal(afterDiscard.pending, null);
  assert.deepEqual(
    afterDiscard.setup,
    beforeDiscard.setup,
    "Discard must not bump Setup revision.",
  );
  assert.deepEqual(afterDiscard.budget, beforeDiscard.budget, "Discard must not activate policy.");
  if (withReserve) await verifyReserveHandoff(h, fixture);
  if (withRules) await verifyInvestmentRuleHandoff(h, fixture);
  h.assertNoErrors();
  console.log(
    "PASS setup -> budget persisted handoff: one source load, mapped/pending review, no implicit policy activation, exact save/merge/reload, responsive captures.",
  );
}

async function verifyInvestmentRuleHandoff(h, fixture) {
  const read = () => {
    const storage = openStorage({ path: `${fixture}/household.sqlite` });
    try {
      return {
        pending: storage.getPendingInvestmentRuleReview("synthetic-household"),
        book: storage.getInvestmentBook("synthetic-household"),
      };
    } finally {
      storage.close();
    }
  };
  const before = read();
  assert.deepEqual(before.pending.candidates, syntheticRuleCandidates);
  assert.equal(before.book.rules.length, 0, "Setup cannot activate imported conditions.");
  await h.visit("/investments");
  const disclosure = h.page.locator("details").filter({
    has: h.page.locator("summary").getByText("Imported review conditions", { exact: true }),
  });
  await disclosure.locator("summary").first().click();
  await disclosure.getByText("synthetic-equity", { exact: true }).click();
  await disclosure.getByText("At 1.375× cost basis", { exact: true }).waitFor();
  assert.equal(
    await disclosure.getByRole("button", { name: "Use threshold", exact: true }).isEnabled(),
    false,
  );
  assert.match(await disclosure.innerText(), /Unsupported.*event model/);
  assert.deepEqual(read(), before, "Reading source intent writes neither conditions nor stage.");
  await h.page.evaluate(async () => {
    const m = await import("/packages/data/src/investment-client.ts");
    const c = m.createInvestmentClient();
    for (const [id, assetId] of [
      ["synthetic-unrelated-lot", "UNRELATED"],
      ["synthetic-rule-lot", "RULE-FUND"],
    ]) {
      const result = await c.mutations.investment.saveLot({
        input: {
          householdId: "synthetic-household",
          requestId: id,
          lot: {
            id,
            assetId,
            acquiredOn: "2026-01-15",
            quantity: { atoms: "12", scale: 0 },
            costBasis: { currency: "USD", minor: "120000" },
          },
        },
        view: m.investmentsView,
      });
      if (result.error) throw result.error;
    }
    const quoted = await c.mutations.investment.appendQuote({
      input: {
        householdId: "synthetic-household",
        requestId: "synthetic-rule-quote",
        id: "synthetic-rule-quote",
        quote: {
          assetId: "RULE-FUND",
          unitPrice: { currency: "USD", minorAtoms: "20000", scale: 0 },
          observedAt: new Date(Date.now() - 1000).toISOString(),
          source: "Independent synthetic observation",
          delayed: true,
        },
      },
      view: m.investmentsView,
    });
    if (quoted.error) throw quoted.error;
  });
  await h.page.reload();
  await disclosure.locator("summary").first().click();
  await disclosure.getByText("synthetic-equity", { exact: true }).click();
  assert.match(
    await disclosure.getByRole("button", { name: /Holding for this condition$/ }).innerText(),
    /Choose a holding/,
  );
  await chooseSelect(disclosure, "Holding for this condition", /RULE-FUND/);
  const use = disclosure.getByRole("button", { name: "Use threshold", exact: true });
  assert.equal(
    await use.isEnabled(),
    false,
    "Explicit holding alone does not resolve fraction scope.",
  );
  await disclosure.getByRole("checkbox", { name: /remaining position/ }).check();
  assert.equal(await use.isEnabled(), true);
  await use.click();
  // The editor is a focusable div, rather than a landmark; use its accessible label.
  const form = h.page.locator('[aria-label="Review condition editor"]');
  await form.waitFor();
  assert.equal(
    await form.getByRole("textbox", { name: "Cost basis multiple", exact: true }).inputValue(),
    "1.375",
  );
  assert.equal(
    await form.getByRole("textbox", { name: "Review fraction (%)", exact: true }).inputValue(),
    "12.5",
  );
  assert.equal(read().book.rules.length, 0, "A preset is not a saved condition.");
  assert.deepEqual(read().pending, before.pending);
  await form.getByRole("button", { name: "Add review condition", exact: true }).click();
  await form.waitFor({ state: "detached" });
  let after = read();
  assert.equal(after.book.rules.length, 1);
  assert.equal(after.book.rules[0].rule.lotId, "synthetic-rule-lot");
  assert.equal(after.book.rules[0].rule.multipleBps, 13750);
  assert.equal(after.book.rules[0].rule.sellFractionBps, 1250);
  assert.deepEqual(
    after.pending,
    before.pending,
    "Saving one condition cannot consume the full source ladder.",
  );
  await h.page.reload();
  await disclosure.locator("summary").first().click();
  await disclosure.getByText("synthetic-equity", { exact: true }).click();
  for (const [width, height, colorScheme] of [
    [1180, 820, "light"],
    [820, 1180, "dark"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await disclosure.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await disclosure.screenshot({
      path: await h.outputPath(`imported-investment-conditions-${width}-${colorScheme}.png`),
    });
  }
  await h.page.setViewportSize({ width: 1180, height: 820 });
  await chooseSelect(h.page, "Holding", /RULE-FUND/);
  const ladder = h.page.locator("[data-price-ladder]");
  assert.equal(await ladder.count(), 1);
  {
    await ladder.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(
      () =>
        Number(
          document.querySelector("[data-price-ladder] canvas")?.getAttribute("data-draw-count"),
        ) > 0,
    );
    assert.equal(await ladder.getAttribute("data-renderer"), "typegpu-slug");
    await disclosure.locator("summary").first().click();
    for (const [width, height, colorScheme] of [
      [1180, 820, "light"],
      [390, 844, "dark"],
    ]) {
      await h.page.setViewportSize({ width, height });
      await h.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
      await ladder.scrollIntoViewIfNeeded();
      await h.settleVisuals();
      await h.page.screenshot({
        path: await h.outputPath(`imported-investment-saved-${width}-${colorScheme}.png`),
      });
    }
  }
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Investment decisions", exact: true }).waitFor();
  assert.equal(await h.page.getByText("Imported review conditions", { exact: true }).count(), 0);
  const denied = await h.page.evaluate(
    async ({ candidates, stageId }) => {
      const m = await import("/packages/data/src/investment-client.ts");
      const c = m.createInvestmentClient();
      try {
        const result = await c.mutations.investment.stageRuleReview({
          input: {
            householdId: "synthetic-household",
            requestId: "synthetic-denied-rule-review",
            expectedStageId: stageId,
            candidates,
          },
          view: m.investmentRuleReviewView,
        });
        return result.error?.code;
      } catch (error) {
        return error.code;
      }
    },
    { candidates: syntheticRuleCandidates, stageId: after.pending.id },
  );
  assert.equal(denied, "FORBIDDEN");
  assert.deepEqual(read(), after);
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.page.reload();
  await disclosure.locator("summary").first().click();
  await disclosure
    .getByRole("button", { name: "Discard imported conditions", exact: true })
    .click();
  await disclosure.waitFor({ state: "detached" });
  after = read();
  assert.equal(after.pending, null);
  assert.equal(after.book.rules.length, 1, "Discard preserves the independently saved condition.");
  await h.page.reload();
  assert.equal(await h.page.getByText("Imported review conditions", { exact: true }).count(), 0);
  console.log(
    "PASS Setup -> persisted investment conditions -> explicit holding/scope -> exact rule save/reload; unsupported events retained, whole-review discard preserves saved rules, readonly denied.",
  );
}

async function verifyReserveHandoff(h, fixture) {
  const read = () => {
    const storage = openStorage({ path: `${fixture}/household.sqlite` });
    try {
      return {
        snapshot: storage.goalPolicies().latestSnapshot("synthetic-household"),
        pending: storage.goalPolicies().pendingReserveReview("synthetic-household"),
        budget: storage.householdStrategy().latestSnapshot("synthetic-household"),
      };
    } finally {
      storage.close();
    }
  };
  const before = read();
  assert.equal(before.pending.draft.months, 3);
  assert.equal(before.pending.draft.monthlySpending, null);
  assert.equal(before.snapshot, null, "Prepared review cannot activate policy.");
  // A separate existing goal must survive a reserve-only review.
  const baseline = await h.page.evaluate(async () => {
    const m = await import("/packages/data/src/goal-policy-client.ts");
    const client = m.createGoalPolicyClient();
    const result = await client.mutations.goalPolicy.save({
      input: {
        householdId: "synthetic-household",
        policy: {
          asOfOn: "2026-10-03",
          expectedRevision: 0,
          requestId: "synthetic-preexisting-goal",
          goals: [
            {
              id: "synthetic-mortgage-goal",
              label: "Mortgage freedom",
              target: { currency: "USD", minor: "400000" },
              targetOn: null,
              priority: 1,
              source: "Independent synthetic goal",
            },
          ],
          reserves: [],
          coverageInputs: [
            {
              goalId: "synthetic-mortgage-goal",
              alreadyAllocatedToGoal: null,
              protectedReserveShortfall: null,
              allocationSource: "Unknown",
              reserveSource: "Unknown",
            },
          ],
        },
      },
      view: m.goalPolicyView,
    });
    if (result.error) throw result.error;
    return result.result.snapshot;
  });
  await h.page.reload();
  const panel = h.page.getByRole("region", { name: "Household reserves", exact: true });
  await panel.getByRole("button", { name: "Review reserve", exact: true }).click();
  const editor = panel.getByRole("form", { name: "Reserve policy editor", exact: true });
  assert.equal(await editor.getByLabel("Months of essentials", { exact: false }).inputValue(), "3");
  assert.equal(
    await editor.getByLabel("Months of essentials", { exact: false }).isEnabled(),
    false,
  );
  await editor.getByRole("button", { name: "Cancel", exact: true }).click();
  await h.page.reload();
  await panel.getByRole("button", { name: "Review reserve", exact: true }).waitFor();
  assert.equal(read().pending.id, before.pending.id, "Reload/cancel retain source review.");
  await panel.getByRole("button", { name: "Review reserve", exact: true }).click();
  await editor.getByLabel("Protected minimum", { exact: false }).fill("250");
  await editor.getByRole("button", { name: "Save reserve", exact: true }).click();
  await panel.getByText("Reserve saved.", { exact: true }).waitFor();
  let state = read();
  assert.equal(state.pending, null, "Save consumes exact staged review.");
  assert.deepEqual(state.snapshot.goals, baseline.goals);
  assert.deepEqual(state.snapshot.coverageInputs, baseline.coverageInputs);
  assert.equal(state.snapshot.reserves[0].targetBasis.months, 3);
  assert.equal(state.snapshot.reserves[0].targetBasis.monthlySpending, null);
  assert.equal(state.snapshot.reserves[0].target, null);
  await panel.locator('[data-reserve-state="unknown"]').waitFor();
  assert.equal(await panel.locator("[data-budget-ring]").getAttribute("tabindex"), "-1");
  await h.page.reload();
  await panel.getByRole("button", { name: "Edit emergency reserve", exact: true }).click();
  await editor.getByLabel("Monthly essential expenses", { exact: false }).fill("1000");
  await editor.getByLabel("Months of essentials", { exact: false }).fill("2.5");
  assert.equal(
    await editor
      .getByLabel("Months of essentials", { exact: false })
      .evaluate((input) => input.validity.valid),
    false,
  );
  await editor.getByLabel("Months of essentials", { exact: false }).fill("3");
  assert.equal(
    await editor
      .getByLabel("Months of essentials", { exact: false })
      .evaluate((input) => input.validity.valid),
    true,
    "Correcting a fractional month clears native validation and allows saving",
  );
  await editor.getByLabel("Reported reserve balance", { exact: false }).fill("1500");
  await fillCalendarDate(editor, "Balance as of", "2026-10-03");
  await editor.getByRole("button", { name: "Save reserve", exact: true }).click();
  await panel.getByText("Reserve saved.", { exact: true }).waitFor();
  state = read();
  assert.equal(state.snapshot.reserves[0].target.minor, "300000");
  assert.equal(state.snapshot.reserves[0].balanceEvidence.amount.minor, "150000");
  assert.equal(state.snapshot.reserves[0].balanceEvidence.asOfOn, "2026-10-03");
  assert.deepEqual(state.snapshot.goals, baseline.goals);
  assert.deepEqual(state.snapshot.coverageInputs, baseline.coverageInputs);
  assert.deepEqual(state.budget, before.budget);
  await h.page.reload();
  await panel.locator('[data-reserve-state="ready"]').waitFor();
  const ring = panel.getByRole("group", { name: "Emergency reserve coverage", exact: true });
  await ring.focus();
  await ring.press("ArrowRight");
  assert.match(await panel.locator("[data-reserve-id]").innerText(), /Target remaining/);
  await ring.press("Escape");
  await panel.getByRole("heading", { name: "Reserves", exact: true }).click();
  for (const [width, height, colorScheme] of [
    [1180, 820, "light"],
    [820, 1180, "dark"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await panel.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    await h.page.waitForFunction(
      () =>
        Number(
          document.querySelector("#household-reserves canvas")?.getAttribute("data-draw-count"),
        ) > 0,
    );
    assert.equal(await ring.getAttribute("data-renderer"), "typegpu-slug");
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await panel.screenshot({
      path: await h.outputPath(`reserve-plan-${width}-${colorScheme}.png`),
    });
    await h.page.screenshot({
      path: await h.outputPath(`reserve-plan-context-${width}-${colorScheme}.png`),
    });
  }
  // Reopening an older source draft cannot erase subsequently recorded evidence.
  await h.visit("/setup");
  await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
  const stored = openStorage({ path: `${fixture}/household.sqlite` });
  let draft;
  try {
    draft = stored.getSetupDraft("synthetic-household").draft;
  } finally {
    stored.close();
  }
  await h.page.locator('input[type="file"]').setInputFiles({
    name: "prepared-reserve-synthetic.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        version: 1,
        setupDraft: draft,
        reserveDraft: { ...before.pending.draft, months: null },
      }),
    ),
  });
  await h.page.getByRole("button", { name: "Apply changes to plan", exact: true }).click();
  await h.page.waitForURL("**/plan");
  await panel.getByRole("button", { name: "Review reserve", exact: true }).click();
  assert.equal(
    await editor.getByLabel("Months of essentials", { exact: false }).inputValue(),
    "3",
    "Missing source months preserve the existing reserve basis",
  );
  assert.equal(
    await editor.getByLabel("Monthly essential expenses", { exact: false }).inputValue(),
    "1000.00",
  );
  assert.equal(
    await editor.getByLabel("Reported reserve balance", { exact: false }).inputValue(),
    "1500.00",
  );
  assert.equal(
    await editor.getByLabel("Balance source", { exact: false }).inputValue(),
    state.snapshot.reserves[0].balanceEvidence.source,
  );
  await editor.getByRole("button", { name: "Discard import", exact: true }).click();
  await panel.locator('[data-reserve-state="ready"]').waitFor();
  assert.equal(read().pending, null);
  assert.deepEqual(
    read().snapshot,
    state.snapshot,
    "Discard preserves the active policy and dated balance.",
  );
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await panel.locator('[data-reserve-state="ready"]').waitFor();
  assert.equal(await panel.getByRole("button", { name: "Add reserve", exact: true }).count(), 0);
  assert.equal(
    await panel.getByRole("button", { name: "Edit emergency reserve", exact: true }).count(),
    0,
  );
  assert.deepEqual(read().snapshot, state.snapshot);
  console.log(
    "PASS persisted reserve: one Setup file, unknown basis, owner save, exact target/balance, preserved goals/budget, reload, Koota inspection/GPU and readonly UI.",
  );
}
