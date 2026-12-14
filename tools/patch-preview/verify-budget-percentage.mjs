import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect, chooseBudgetAllocation } from "./form-controls.mjs";
import { openStorage } from "../../packages/storage/index.ts";
const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture);
const h = await openHarness({ viewport: { width: 1180, height: 900 } });
h.page.setDefaultTimeout(25000);
const label = `Synthetic percentage ${crypto.randomUUID().slice(0, 8)}`;
const savedRow = h.page
  .getByLabel("Saved budget allocations", { exact: true })
  .getByRole("listitem")
  .filter({ hasText: label });
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    "synthetic-household",
  );
  await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
  await h.page.getByRole("button", { name: "Add allocation", exact: true }).click();
  const row = h.page.locator("[data-budget-row]").last();
  await row.getByLabel("Allocation name", { exact: true }).fill(label);
  await chooseSelect(row, "Amount type", "Percent of pay");
  await chooseSelect(row, "Pay basis", "Gross pay");
  await chooseSelect(row, "Percentage income source", /.+/);
  await chooseSelect(row, "Schedule", "Per paycheck");
  await row.getByLabel("Rate", { exact: true }).fill("101");
  await row.getByLabel("Allocation name", { exact: true }).fill(label);
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText(/Check each (amount|rate)/).waitFor();
  await row.getByLabel("Rate", { exact: true }).fill("3.25");
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText("Budget saved.", { exact: true }).waitFor();
  await h.page.reload();
  await savedRow.getByText(label, { exact: true }).waitFor();
  const store = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    const rule = store
      .householdStrategy()
      .latestSnapshot("synthetic-household")
      .allocations.find((r) => r.label === label);
    assert.equal(rule.amount.kind, "percentage");
    assert.equal(rule.amount.basisPoints, 325);
    assert.equal(rule.amount.basis, "gross-pay");
    assert.ok(rule.amount.incomeSourceId);
    assert.equal(rule.schedule.kind, "per-paycheck");
  } finally {
    store.close();
  }
  await h.page.getByRole("button", { name: "Edit budget", exact: true }).click();
  await chooseBudgetAllocation(h.page, label);
  const saved = h.page
    .locator("[data-budget-row]")
    .filter({ has: h.page.locator(`input[value="${label}"]`) });
  assert.equal(await saved.getByLabel("Rate", { exact: true }).inputValue(), "3.25");
  await h.page.setViewportSize({ width: 390, height: 844 });
  await saved.scrollIntoViewIfNeeded();
  assert.equal(
    await saved.evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length),
    1,
  );
  assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await h.page.screenshot({ path: await h.outputPath("budget-percentage-phone.png") });
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await savedRow.getByText(label, { exact: true }).waitFor();
  assert.equal(await h.page.getByRole("button", { name: "Edit budget", exact: true }).count(), 0);
  h.assertNoErrors();
  console.log(
    "PASS: percent rule creation, invalid rate held through unrelated edits, persistence/reload, phone and read-only",
  );
} finally {
  await h.close();
}
