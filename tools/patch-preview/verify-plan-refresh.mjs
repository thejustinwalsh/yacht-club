import assert from "node:assert/strict";
import { chooseBudgetAllocation } from "./form-controls.mjs";
import { openStorage } from "../../packages/storage/index.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "Requires the disposable synthetic fixture.");
const h = await openHarness({
  viewport: { width: 1180, height: 900 },
  colorScheme: "light",
  sharedContext: true,
});
h.page.setDefaultTimeout(25000);
const label = `Synthetic refresh ${crypto.randomUUID().slice(0, 8)}`;
let other;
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
  const budget = h.page.locator("#household-budget");
  await budget.getByRole("button", { name: "Edit budget", exact: true }).click();
  await budget.getByRole("button", { name: "Add allocation", exact: true }).click();
  await budget.getByLabel("Allocation name", { exact: true }).last().fill(label);
  await budget
    .getByRole("textbox", { name: /^Amount/ })
    .last()
    .fill("125");
  await budget.getByRole("button", { name: "Save budget", exact: true }).click();
  await budget.getByText("Budget saved.", { exact: true }).waitFor();
  await budget.getByRole("button", { name: "Edit budget", exact: true }).click();
  await chooseBudgetAllocation(h.page, label);
  await budget
    .getByRole("textbox", { name: /^Amount/ })
    .last()
    .fill("999");
  other = await h.page.context().newPage();
  await other.goto(new URL("/plan", h.url).href);
  const second = other.locator("#household-budget");
  await second.getByRole("button", { name: "Edit budget", exact: true }).click();
  await chooseBudgetAllocation(other, label);
  await second
    .getByRole("textbox", { name: /^Amount/ })
    .last()
    .fill("130");
  await second.getByRole("button", { name: "Save budget", exact: true }).click();
  await second.getByText("Budget saved.", { exact: true }).waitFor();
  await h.page.bringToFront();
  await h.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await budget.getByText(/A newer budget is available/).waitFor();
  assert.equal(
    Number(
      await budget
        .getByRole("textbox", { name: /^Amount/ })
        .last()
        .inputValue(),
    ),
    999,
  );
  await budget.getByRole("button", { name: "Save budget", exact: true }).click();
  await budget.getByRole("alert").waitFor();
  assert.equal(
    Number(
      await budget
        .getByRole("textbox", { name: /^Amount/ })
        .last()
        .inputValue(),
    ),
    999,
  );
  const store = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    const rule = store
      .householdStrategy()
      .latestSnapshot("synthetic-household")
      .allocations.find((r) => r.label === label);
    assert.equal(
      rule.amount.amount.minor,
      "13000",
      "stale draft did not overwrite persisted update",
    );
  } finally {
    store.close();
  }
  await h.page.screenshot({ path: await h.outputPath("budget-refresh-conflict.png") });
  await budget.getByRole("button", { name: "Cancel", exact: true }).click();
  await budget.getByRole("button", { name: "Edit budget", exact: true }).click();
  await chooseBudgetAllocation(h.page, label);
  assert.equal(
    Number(
      await budget
        .getByRole("textbox", { name: /^Amount/ })
        .last()
        .inputValue(),
    ),
    130,
  );
  await budget.getByRole("button", { name: "Cancel", exact: true }).click();
  await second.getByRole("button", { name: "Edit budget", exact: true }).click();
  await chooseBudgetAllocation(other, label);
  await second
    .getByRole("textbox", { name: /^Amount/ })
    .last()
    .fill("135");
  await second.getByRole("button", { name: "Save budget", exact: true }).click();
  await second.getByText("Budget saved.", { exact: true }).waitFor();
  await h.page.bringToFront();
  await budget
    .getByRole("listitem")
    .filter({ hasText: label })
    .getByText("USD 135.00", { exact: true })
    .waitFor({ timeout: 75000 });
  h.assertNoErrors();
  console.log(
    "PASS: refreshed remote revision preserves draft, stale save rejected without overwrite, cancel rebases, visible plan refreshes without reload",
  );
} finally {
  await other?.close();
  await h.close();
}
