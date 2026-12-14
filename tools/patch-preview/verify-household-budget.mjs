import assert from "node:assert/strict";
import { basename } from "node:path";
import { realpathSync } from "node:fs";
import { chooseSelect, chooseBudgetAllocation, fillCalendarDate } from "./form-controls.mjs";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { openStorage } from "../../packages/storage/index.ts";

const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "Budget persistence verification requires an isolated fixture.");
assert.match(
  basename(realpathSync(fixture)),
  /^(?:yacht-club-auth-test\.[A-Za-z0-9]+|yacht-club-staging-fixture-resume-[A-Za-z0-9]+)$/,
);
function savedRule(label) {
  const storage = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    return storage
      .householdStrategy()
      .latestSnapshot("synthetic-household")
      .allocations.find((rule) => rule.label === label);
  } finally {
    storage.close();
  }
}
function savedBudget() {
  const storage = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    return storage.householdStrategy().latestSnapshot("synthetic-household");
  } finally {
    storage.close();
  }
}

const h = await openHarness({ viewport: { width: 1180, height: 820 }, gpu: false });
const label = `Synthetic category ${Date.now()}`;
const savedRow = h.page
  .getByLabel("Saved budget allocations", { exact: true })
  .getByRole("listitem")
  .filter({ hasText: label });
try {
  h.page.setDefaultTimeout(15000);
  h.page.setDefaultNavigationTimeout(60000);
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
  assert.equal(new URL(h.url).protocol, "https:");
  assert.ok(new URL(h.url).hostname.endsWith(".localhost"));
  const session = await h.page.evaluate(() =>
    fetch("/api/session", { cache: "no-store" }).then((r) => r.json()),
  );
  assert.equal(
    session.householdId,
    "synthetic-household",
    "Budget verifier requires the isolated synthetic household.",
  );
  const budget = h.page
    .getByRole("heading", { name: "Budget", exact: true })
    .locator("xpath=ancestor::div[@aria-busy][1]");
  await budget.scrollIntoViewIfNeeded();
  await h.settleVisuals();
  await budget.screenshot({ path: await h.outputPath("budget-saved-before-1180.png") });
  assert.equal(await budget.getByRole("button", { name: "Import budget", exact: true }).count(), 0);
  const add = h.page.getByRole("button", { name: "Add an allocation", exact: true });
  if (await add.count()) await add.click();
  else {
    await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
    await h.page.getByRole("button", { name: "Add allocation", exact: true }).click();
  }
  await h.page.getByLabel("Allocation name", { exact: true }).last().fill(label);
  const row = h.page.locator("[data-budget-row]").last();
  await row.getByRole("textbox", { name: /^Amount/ }).fill("125");
  await chooseSelect(row, "Schedule", "Per paycheck");
  await chooseSelect(row, "Income source", /.+/);
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText("Budget saved.", { exact: true }).waitFor();
  await savedRow.getByText(label, { exact: true }).waitFor();
  assert.equal(savedRule(label).amount.amount.minor, "12500");
  assert.equal(
    Number(await budget.locator("[data-budget-breakdown]").getAttribute("data-budget-revision")),
    savedBudget().revision,
    "Graph uses the newly saved policy revision",
  );
  assert.equal(savedRule(label).schedule.kind, "per-paycheck");

  await savedRow.getByText("USD 125.00", { exact: true }).waitFor();
  await h.page.screenshot({ path: await h.outputPath("budget-owner-desktop.png"), fullPage: true });
  await h.page.reload();
  await savedRow.getByText(label, { exact: true }).waitFor();
  assert.equal(
    Number(await budget.locator("[data-budget-breakdown]").getAttribute("data-budget-revision")),
    savedBudget().revision,
    "Graph restores the persisted policy revision",
  );

  await savedRow.getByText("USD 125.00", { exact: true }).waitFor();
  await savedRow.getByRole("button", { name: `Edit ${label}`, exact: true }).click();
  assert.equal(await row.getByLabel("Allocation name", { exact: true }).inputValue(), label);
  await budget.getByRole("button", { name: "Import budget", exact: true }).waitFor();
  await row.getByRole("textbox", { name: /^Amount/ }).fill("130");
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText("Budget saved.", { exact: true }).waitFor();
  await h.page.reload();
  await savedRow.getByText(label, { exact: true }).waitFor();
  assert.equal(savedRule(label).amount.amount.minor, "13000");
  await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
  await chooseBudgetAllocation(h.page, label);
  await row.getByRole("textbox", { name: /^Amount/ }).fill("999");
  await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
  await h.page.reload();
  await savedRow.getByText(label, { exact: true }).waitFor();
  assert.equal(savedRule(label).amount.amount.minor, "13000", "Cancel preserves the saved amount");
  const beforeImport = savedBudget();
  const importedLabel = `Imported synthetic category ${Date.now()}`;
  const preparedFile = {
    version: 1,
    budgetCandidates: [
      {
        sourceKey: "monthly-category:0",
        label: importedLabel,
        targetKind: "budget-category",
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "4275" } },
        cadenceHint: "monthly",
      },
      {
        sourceKey: "extra-principal",
        label: "Unresolved synthetic principal",
        targetKind: "mortgage-principal",
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "25000" } },
        cadenceHint: null,
      },
    ],
  };
  const loadPreparedBudget = () =>
    h.page.locator('input[type="file"][aria-label="Load saved budget"]').setInputFiles({
      name: "synthetic-budget.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(preparedFile)),
    });
  await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
  await h.page.locator('input[type="file"][aria-label="Load saved budget"]').setInputFiles({
    name: "invalid-synthetic-budget.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        ...preparedFile,
        budgetCandidates: [
          {
            ...preparedFile.budgetCandidates[0],
            amount: { kind: "fixed", amount: { currency: "USD", minor: "-1" } },
          },
        ],
      }),
    ),
  });
  await h.page
    .getByText("That budget file is invalid. No budget changes were made.", { exact: true })
    .waitFor();
  assert.equal(savedBudget().revision, beforeImport.revision);
  assert.equal(await h.page.getByLabel("Imported budget allocations", { exact: true }).count(), 0);
  await loadPreparedBudget();
  const imports = h.page.getByLabel("Imported budget allocations", { exact: true });
  await imports.waitFor();
  assert.equal(savedBudget().revision, beforeImport.revision, "File load does not save");
  await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await imports.count(), 0);
  assert.equal(savedBudget().revision, beforeImport.revision, "Cancel preserves all saved rules");
  await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
  await loadPreparedBudget();
  await imports.waitFor();
  assert.equal(
    await imports.getByRole("button", { name: "Add to budget", exact: true }).isEnabled(),
    false,
  );
  await chooseSelect(imports, "Destination", "New category");
  await fillCalendarDate(imports, "Starts", "2026-10-02");
  await imports.getByLabel("Monthly day", { exact: true }).fill("3");
  await imports.screenshot({ path: await h.outputPath("budget-import-1180-light.png") });
  await h.page.setViewportSize({ width: 390, height: 844 });
  await h.page.emulateMedia({ colorScheme: "dark" });
  await imports.screenshot({ path: await h.outputPath("budget-import-390-dark.png") });
  await h.page.setViewportSize({ width: 820, height: 1180 });
  await h.page.emulateMedia({ colorScheme: "light" });
  await imports.screenshot({ path: await h.outputPath("budget-import-820-light.png") });
  await h.page.setViewportSize({ width: 390, height: 844 });
  await imports.getByRole("button", { name: "Add to budget", exact: true }).click();
  await h.page.setViewportSize({ width: 1180, height: 820 });
  assert.equal(savedBudget().revision, beforeImport.revision, "Resolved rows remain unsaved");
  assert.equal(
    await h.page.getByRole("button", { name: "Save budget", exact: true }).isEnabled(),
    false,
  );
  await imports.getByRole("button", { name: "Discard remaining", exact: true }).click();
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText("Budget saved.", { exact: true }).waitFor();
  assert.equal(savedRule(importedLabel).amount.amount.minor, "4275");
  assert.deepEqual(savedRule(importedLabel).schedule, {
    kind: "monthly",
    day: { policy: "exact-day", day: 3 },
  });
  assert.equal(savedRule(label).amount.amount.minor, "13000", "Import appends to existing budget");
  assert.equal(savedRule("Unresolved synthetic principal"), undefined);
  await h.page.reload();
  await h.page
    .getByLabel("Saved budget allocations", { exact: true })
    .getByRole("listitem")
    .filter({ hasText: importedLabel })
    .getByText(importedLabel, { exact: true })
    .waitFor();
  assert.equal(savedBudget().revision, beforeImport.revision + 1);
  await h.page.setViewportSize({ width: 390, height: 844 });
  await h.page.screenshot({ path: await h.outputPath("budget-owner-phone.png"), fullPage: true });
  await h.page.setViewportSize({ width: 820, height: 1180 });
  await h.page.screenshot({ path: await h.outputPath("budget-owner-tablet.png"), fullPage: true });
  for (const [width, height, colorScheme] of [
    [390, 844, "dark"],
    [820, 1180, "light"],
    [1180, 820, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme });
    await budget.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    assert.ok(
      await budget.evaluate((element) =>
        [...element.querySelectorAll("button")].every((button) => {
          const bounds = button.getBoundingClientRect();
          const parent = element.getBoundingClientRect();
          return bounds.left >= parent.left - 1 && bounds.right <= parent.right + 1;
        }),
      ),
      "Saved budget row actions fit their own component.",
    );
    await budget.screenshot({
      path: await h.outputPath(`budget-saved-${width}-${colorScheme}.png`),
    });
    await savedRow.getByRole("button", { name: `Edit ${label}`, exact: true }).click();
    assert.equal(await row.getByLabel("Allocation name", { exact: true }).inputValue(), label);
    await budget.screenshot({
      path: await h.outputPath(`budget-editor-${width}-${colorScheme}.png`),
    });
    await budget.getByRole("button", { name: "Cancel", exact: true }).click();
  }
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await savedRow.getByText(label, { exact: true }).waitFor();
  assert.equal(await h.page.getByRole("button", { name: "Edit budget", exact: true }).count(), 0);
  assert.equal(await h.page.getByLabel("Load saved budget", { exact: true }).count(), 0);
  assert.equal(await savedRow.getByRole("button", { name: /^Edit / }).count(), 0);
  h.assertNoErrors();
  console.log(`PASS: owner budget add/save/reload and read-only rendering verified for ${label}`);
} finally {
  await h.close();
}
