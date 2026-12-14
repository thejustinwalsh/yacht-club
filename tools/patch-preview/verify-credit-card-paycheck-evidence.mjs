import assert from "node:assert/strict";
import { openStorage } from "../../packages/storage/index.ts";
import { formatMoneyValue } from "../../packages/ui/money-input.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "Dedicated synthetic fixture required");
const householdId = "synthetic-household";
const h = await openHarness({ viewport: { width: 1456, height: 1000 } });
h.page.setDefaultTimeout(25000);
const actor = {
  issuer: process.env.YACHT_TEST_ACCESS_ISSUER,
  subject: process.env.YACHT_TEST_OWNER_SUBJECT,
  role: "owner",
};
let savedRevision, original, store;
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    householdId,
  );
  store = openStorage({ path: `${fixture}/household.sqlite` });
  original = store.householdStrategy().latestSnapshot(householdId);
  assert.ok(original);
  const accountId = "synthetic-card-paycheck-evidence";
  if (!store.listAccounts(householdId).some((account) => account.id === accountId)) {
    store.forHousehold(householdId).createAccount({
      id: accountId,
      name: "Synthetic evidence card",
      kind: "credit",
      currency: "USD",
      actor,
    });
  }
  const previous = store
    .listCreditCardStatements(householdId)
    .find((item) => item.statement.accountId === accountId);
  store.saveCreditCardStatement({
    householdId,
    actor,
    requestId: `card-evidence-${crypto.randomUUID()}`,
    expectedRevision: previous?.revision ?? 0,
    statement: {
      accountId,
      asOfOn: "2026-09-29",
      nextPaymentOn: "2026-10-15",
      balance: { currency: "USD", minor: "100000" },
      minimumPayment: { currency: "USD", minor: "2500" },
      annualAprPercent: "12",
      source: "Synthetic browser fixture",
    },
  });
  const base = store
    .listEffectiveCompletedPaycheckBases(householdId)
    .find((b) => b.on === "2026-10-01" && b.basis === "confirmed-net-pay");
  assert.ok(base, "Synthetic completed paycheck evidence exists");
  const rule = {
    id: `card-evidence-${crypto.randomUUID()}`,
    label: "Synthetic confirmed paycheck card payment",
    target: { kind: "debt", id: accountId },
    funding: "available-cash",
    amount: {
      kind: "percentage",
      basis: "confirmed-net-pay",
      incomeSourceId: base.incomeSourceId,
      basisPoints: 100,
    },
    schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
    startsOn: base.on,
    endsOn: base.on,
  };
  store.householdStrategy().saveSnapshot({
    ...original,
    allocations: [
      ...original.allocations.filter(
        (item) => !(item.target.kind === "debt" && item.target.id === rule.target.id),
      ),
      rule,
    ],
    expectedRevision: original.revision,
    requestId: rule.id,
    actor,
  });
  savedRevision = store.householdStrategy().latestSnapshot(householdId).revision;
  const expected = formatMoneyValue({
    currency: base.amount.currency,
    minor: String((BigInt(base.amount.minor) * 100n + 5000n) / 10000n),
  });
  const card = h.page.getByRole("region", { name: "Synthetic evidence card", exact: true });
  for (let load = 0; load < 2; load++) {
    await h.visit("/plan");
    await card.getByText("More payment dates needed", { exact: true }).waitFor();
    await card.getByText("Payoff schedule", { exact: true }).click();
    await card.getByRole("cell", { name: expected, exact: true }).first().waitFor();
    await card.getByRole("rowheader", { name: "2026-10-15", exact: true }).waitFor();
  }
  await card.scrollIntoViewIfNeeded();
  await h.page.screenshot({ path: await h.outputPath("credit-card-confirmed-paycheck.png") });
  h.assertNoErrors();
  console.log(
    "PASS: saved percentage credit-card contribution uses completed paycheck evidence across reload",
  );
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("credit-card-confirmed-paycheck-failure.png"),
  });
  throw error;
} finally {
  if (store && savedRevision) {
    assert.equal(
      store.householdStrategy().latestSnapshot(householdId).revision,
      savedRevision,
      "Do not overwrite concurrent strategy changes",
    );
    store.householdStrategy().saveSnapshot({
      ...original,
      expectedRevision: savedRevision,
      requestId: `restore-${crypto.randomUUID()}`,
      actor,
    });
  }
  store?.close();
  await h.browser.close();
}
