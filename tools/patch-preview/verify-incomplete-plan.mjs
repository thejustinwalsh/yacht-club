import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { openStorage } from "../../packages/storage/index.ts";

const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "Use a dedicated empty authenticated synthetic fixture.");
const h = await openHarness({ viewport: { width: 1180, height: 820 }, colorScheme: "light" });
h.page.setDefaultTimeout(25000);
h.page.setDefaultNavigationTimeout(90000);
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
  const store = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    assert.equal(store.getHouseholdPlan("synthetic-household"), null);
    assert.equal(store.getSetupDraft("synthetic-household"), null, "requires a new fixture");
  } finally {
    store.close();
  }
  await h.page.getByRole("link", { name: "Continue setup", exact: true }).click();
  await h.page.getByLabel("Base currency", { exact: false }).fill("USD");
  await h.page.getByLabel("Household time zone", { exact: false }).fill("America/Detroit");
  await h.page.getByRole("button", { name: "Continue", exact: true }).click();
  await h.page.getByRole("heading", { name: "Pay", exact: true }).waitFor();
  await h.visit("/plan");
  await h.page.getByRole("button", { name: "Add an allocation", exact: true }).click();
  await h.page.getByLabel("Allocation name", { exact: true }).fill("Synthetic flexible target");
  await h.page.getByRole("textbox", { name: /^Amount/ }).fill("125");
  await h.page.getByRole("button", { name: "Save budget", exact: true }).click();
  await h.page.getByText("Budget saved.", { exact: true }).waitFor();
  await h.page.reload();
  await h.page
    .getByRole("listitem")
    .getByText("Synthetic flexible target", { exact: true })
    .waitFor();
  assert.equal(await h.page.getByText("Household available spending", { exact: true }).count(), 0);
  const persisted = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    assert.equal(persisted.getHouseholdPlan("synthetic-household"), null);
    assert.equal(
      persisted.getSetupDraft("synthetic-household").draft.availableFunds.status,
      "not-entered",
    );
    const strategy = persisted.householdStrategy().latestSnapshot("synthetic-household");
    assert.equal(strategy.allocations[0].amount.amount.minor, "12500");
  } finally {
    persisted.close();
  }
  const summary = await h.page.evaluate(async () => {
    const response = await fetch("/api/assistant/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intent: "summary" }),
    });
    return {
      status: response.status,
      cache: response.headers.get("cache-control"),
      body: await response.json(),
    };
  });
  assert.equal(summary.status, 200);
  assert.equal(summary.cache, "no-store");
  assert.equal(summary.body.source.kind, "household-strategy");
  assert.equal(summary.body.source.strategyRevision, 1);
  assert.ok(summary.body.text.includes("Synthetic flexible target"));
  assert.ok(summary.body.text.includes("125"));
  let hostedCalls = 0;
  h.page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/assistant/chat") hostedCalls++;
  });
  await h.page.evaluate(() => localStorage.setItem("yacht-club.patch.muted", "true"));
  await h.page.reload();
  await h.page
    .getByRole("listitem")
    .getByText("Synthetic flexible target", { exact: true })
    .waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.getByRole("button", { name: "Explain my plan", exact: true }).click();
  await h.page.getByText(summary.body.text, { exact: true }).waitFor();
  assert.equal(hostedCalls, 0);
  await h.page.screenshot({ path: await h.outputPath("patch-incomplete-plan.png") });
  await h.page.keyboard.press("Escape");
  for (const width of [1180, 820, 390]) {
    await h.page.setViewportSize({ width, height: 844 });
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await h.page.screenshot({
      path: await h.outputPath(`incomplete-plan-${width}.png`),
      fullPage: true,
    });
  }
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.page.reload();
  await h.page
    .getByRole("listitem")
    .getByText("Synthetic flexible target", { exact: true })
    .waitFor();
  assert.equal(await h.page.getByRole("button", { name: "Edit budget", exact: true }).count(), 0);
  await h.page.getByRole("link", { name: "Review setup", exact: true }).waitFor();
  h.assertNoErrors();
  console.log(
    "PASS: incomplete setup -> budget save -> reload; persisted strategy without plan completion or invented funds; read-only and responsive views",
  );
} finally {
  await h.close();
}
