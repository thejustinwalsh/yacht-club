import assert from "node:assert/strict";
import { formatMoneyValue } from "../../packages/ui/money-input.ts";
import { openStorage } from "../../packages/storage/index.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect } from "./form-controls.mjs";
const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "Dedicated synthetic fixture required");
const householdId = "synthetic-household";
const run = crypto.randomUUID().slice(0, 8),
  sourceId = `synthetic:gross:${run}`;
const h = await openHarness({ viewport: { width: 1180, height: 900 } });
h.page.setDefaultTimeout(25000);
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
  const store = openStorage({ path: `${fixture}/household.sqlite` });
  let source, rule;
  try {
    const plan = store.getHouseholdPlan(householdId);
    assert.ok(plan);
    const strategy = store.householdStrategy().latestSnapshot(householdId);
    source = plan.sourceDraft.incomeSources.value[0];
    assert.ok(source);
    rule = {
      id: `gross-rule-${run}`,
      label: `Synthetic gross target ${run}`,
      target: { kind: "budget-category", id: `gross-category-${run}` },
      funding: "available-cash",
      amount: {
        kind: "percentage",
        basis: "gross-pay",
        incomeSourceId: source.id,
        basisPoints: 325,
      },
      schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
      startsOn: "2026-10-01",
      endsOn: "2026-10-01",
    };
    store.householdStrategy().saveSnapshot({
      householdId,
      currency: strategy.currency,
      allocations: [
        ...strategy.allocations.filter((item) => !item.id.startsWith("gross-rule-")),
        rule,
      ],
      categories: [...(strategy.categories ?? []), { id: rule.target.id, label: rule.label }],
      expectedRevision: strategy.revision,
      requestId: `gross-rule-seed-${run}`,
      actor: {
        issuer: process.env.YACHT_TEST_ACCESS_ISSUER,
        subject: process.env.YACHT_TEST_OWNER_SUBJECT,
        role: "owner",
      },
    });
    const account = store
      .listAccounts(householdId)
      .find((a) => a.kind === "checking" && a.currency === "USD");
    assert.ok(account);
    store.importLedger({
      householdId,
      actor: {
        issuer: process.env.YACHT_TEST_ACCESS_ISSUER,
        subject: process.env.YACHT_TEST_OWNER_SUBJECT,
      },
      requestId: `gross-fixture-${run}`,
      pairs: [],
      transactions: [
        {
          sourceId,
          accountId: account.id,
          postedAt: "2026-10-01T16:00:00Z",
          amount: { currency: "USD", minor: "900000" },
          status: "posted",
          classification: "paycheck",
        },
      ],
    });
  } finally {
    store.close();
  }
  await h.visit(`/paycheck-reviews?source=${encodeURIComponent(sourceId)}`);
  await chooseSelect(h.page, "Income source", source.label);
  await h.page.getByRole("radio", { name: "Known", exact: true }).check();
  await h.page.getByLabel("Savings to set aside").fill("0");
  await h.page.getByRole("button", { name: "Save review settings", exact: true }).click();
  await h.page.getByRole("button", { name: "Save plan", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Apply budget to this paycheck", exact: true })
    .waitFor();
  assert.equal(
    await h.page
      .getByRole("button", { name: "Apply budget to this paycheck", exact: true })
      .isDisabled(),
    true,
  );
  await h.page.getByRole("button", { name: "Add gross pay", exact: true }).click();
  await h.page.getByLabel("Gross pay from pay stub", { exact: false }).fill("12000.01");
  await h.page.getByRole("button", { name: "Save gross pay", exact: true }).click();
  await h.page.getByRole("button", { name: "Apply budget to this paycheck", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Apply budget to this paycheck", exact: true })
    .waitFor({ state: "detached" });
  await h.page.reload();
  const persisted = openStorage({ path: `${fixture}/household.sqlite` });
  try {
    const review = persisted.listPaycheckReviews(householdId).find((r) => r.sourceId === sourceId);
    assert.ok(review);
    assert.equal(review.review.status, "completed");
    assert.equal(review.review.actualIncome.minor, "900000");
    assert.equal(review.review.confirmedGrossPay.minor, "1200001");
    const proposal = persisted
      .listPaycheckReviewProposals(householdId)
      .find((p) => p.proposal.sourceReviewId === review.review.id && p.proposal.strategyRevision);
    assert.ok(proposal);
    const remainder = proposal.proposal.allocations.find(
      (item) => item.id === "flexible-remainder",
    ).amount;
    await h.page
      .getByRole("region", { name: "Flexible remainder", exact: true })
      .getByLabel(formatMoneyValue(remainder), { exact: true })
      .first()
      .waitFor();
    const entry = proposal.proposal.strategyAllocations.find((a) => a.allocationId === rule.id);
    assert.equal(
      entry.amount.minor,
      String((1200001n * BigInt(rule.amount.basisPoints) + 5000n) / 10000n),
    );
  } finally {
    persisted.close();
  }
  await h.page.getByText("Saved allocation", { exact: true }).click();
  await h.page.getByRole("heading", { name: "Budget proposal saved", exact: true }).waitFor();
  await h.page.screenshot({ path: await h.outputPath("paycheck-gross-evidence.png") });
  h.assertNoErrors();
  console.log(
    "PASS: missing gross blocks strategy; actual pay-stub evidence fills completed review; exact gross allocation persists without changing net deposit",
  );
} finally {
  await h.close();
}
