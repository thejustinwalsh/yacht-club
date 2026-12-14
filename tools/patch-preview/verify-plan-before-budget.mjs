import assert from "node:assert/strict";
import { openStorage } from "../../packages/storage/index.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
assert.match(process.env.YACHT_TEST_FIXTURE_DIR ?? "", /yacht-club-auth-test\.[A-Za-z0-9]+$/);
const h = await openHarness({
  gpu: true,
  viewport: { width: 1456, height: 900 },
  colorScheme: "dark",
});
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/setup");
  const st = openStorage({ path: `${process.env.YACHT_TEST_FIXTURE_DIR}/household.sqlite` });
  const revision = st.getSetupDraft("synthetic-household")?.revision ?? 0;
  st.close();
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((r) => r.householdId),
    ),
    "synthetic-household",
  );
  await h.page.evaluate(async (revision) => {
    const ledger = await import("/packages/data/src/ledger-client.ts");
    const lc = ledger.createLedgerClient();
    const account = await lc.mutations.account.create({
      input: {
        householdId: "synthetic-household",
        requestId: crypto.randomUUID(),
        name: "Synthetic checking",
        kind: "checking",
        currency: "USD",
      },
      view: ledger.ledgerAccountCreatedView,
    });
    if (account.error) throw account.error;
    const m = await import("/packages/data/src/setup-client.ts");
    const c = m.createSetupFateClient();
    const known = (value) => ({ status: "known", value });
    const money = (minor) => ({ currency: "USD", minor });
    const draft = {
      baseCurrency: known("USD"),
      householdTimeZone: known("America/Detroit"),
      asOfOn: known("2026-10-03"),
      availableFunds: known(money("200000")),
      incomeSources: known([
        {
          id: "synthetic-pay",
          label: "Synthetic pay",
          schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
          pay: { mode: "net", takeHome: known(money("200000")) },
        },
      ]),
      obligations: known([
        {
          id: "synthetic-bill",
          label: "Synthetic bill",
          amount: known(money("65000")),
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 5 } },
          nextDueOn: "2026-10-05",
          essential: true,
        },
      ]),
      emptyObligationsAcknowledged: false,
    };
    const saved = await c.mutations.setup.save({
      input: {
        householdId: "synthetic-household",
        expectedRevision: revision,
        draft,
        requestId: crypto.randomUUID(),
      },
      view: m.setupView,
    });
    if (saved.error) throw saved.error;
    const complete = await c.mutations.setup.complete({
      input: { householdId: "synthetic-household", expectedRevision: saved.result.revision },
      view: m.setupView,
    });
    if (complete.error) throw complete.error;
  }, revision);
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  const budget = h.page.locator("[data-budget-breakdown]");
  await budget.waitFor();
  assert.equal(await budget.getAttribute("data-budget-revision"), null);
  assert.equal(await budget.getAttribute("data-budget-cash-minor"), "65000");
  assert.equal(await h.page.locator("[data-household-budget]").count(), 0);
  for (const [width, height, theme] of [
    [1456, 900, "dark"],
    [820, 1180, "light"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme: theme });
    await budget.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    await h.page.waitForFunction(
      () => Number(document.querySelector("[data-budget-ring] canvas")?.dataset.drawCount) > 0,
    );
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await h.page.getByRole("link", { name: "Open budget", exact: false }).click();
  await h.page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
  assert.equal(
    await h.page.locator("[data-budget-breakdown]").getAttribute("data-budget-cash-minor"),
    "65000",
  );
  h.assertNoErrors();
  console.log(
    "PASS no saved budget: household currency, known commitments, actual GPU draw, responsive overview and Budget navigation.",
  );
} finally {
  await h.close();
}
