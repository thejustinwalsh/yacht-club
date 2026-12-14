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
  const statement = store
    .listMortgageStatements(householdId)
    .find(
      (s) =>
        s.statement.asOfOn < "2026-10-01" &&
        original.allocations.some(
          (rule) =>
            rule.target.kind === "mortgage-principal" && rule.target.id === s.statement.accountId,
        ),
    );
  assert.ok(statement, "Synthetic mortgage statement predates confirmed paycheck");
  const base = store
    .listEffectiveCompletedPaycheckBases(householdId)
    .find((b) => b.on === "2026-10-01" && b.basis === "confirmed-net-pay");
  assert.ok(base, "Synthetic completed paycheck evidence exists");
  const rule = {
    id: `mortgage-evidence-${crypto.randomUUID()}`,
    label: "Synthetic confirmed paycheck principal",
    target: { kind: "mortgage-principal", id: statement.statement.accountId },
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
  const save = store.householdStrategy().saveSnapshot({
    ...original,
    allocations: [
      ...original.allocations.filter(
        (item) => !(item.target.kind === "mortgage-principal" && item.target.id === rule.target.id),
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
  for (let load = 0; load < 2; load++) {
    await h.visit("/plan");
    const schedule = h.page.getByText("Payment schedule", { exact: true }).first();
    await schedule.waitFor();
    await schedule.click();
    await h.page
      .getByRole("cell", {
        name: new RegExp(`${base.on}: ${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
      })
      .first()
      .waitFor();
  }
  await h.page.getByText("Payment schedule", { exact: true }).first().scrollIntoViewIfNeeded();
  await h.page.screenshot({ path: await h.outputPath("mortgage-confirmed-paycheck.png") });
  h.assertNoErrors();
  console.log(
    "PASS: saved percentage mortgage contribution uses completed paycheck evidence across reload",
  );
} catch (error) {
  await h.page.screenshot({ path: await h.outputPath("mortgage-confirmed-paycheck-failure.png") });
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
