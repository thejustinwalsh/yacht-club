import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { openStorage } from "../../packages/storage/index.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
const root = realpathSync(process.env.YACHT_TEST_FIXTURE_DIR);
assert.match(root, /\/yacht-club-auth-test\.[^/]+$/);
const path = resolve(root, "household.sqlite");
const householdId = "synthetic-household";
const actor = { issuer: "synthetic-correction-test", subject: "synthetic-owner" };
const storage = openStorage({ path });
let review, sourceId;
try {
  assert.ok(storage.getHousehold(householdId));
  const plan = storage.getHouseholdPlan(householdId);
  const sources = storage.listLedgerSources(householdId);
  const replaced = new Set(sources.map((s) => s.supersedesSourceId));
  review = storage
    .listPaycheckReviews(householdId)
    .find(
      (r) =>
        r.planSetupRevision === plan.setupRevision &&
        r.review.status === "completed" &&
        r.review.reservations.length &&
        !replaced.has(r.sourceId),
    );
  assert.ok(review, "Synthetic completed review with reservations required");
  const deposit = sources.find((s) => s.sourceId === review.sourceId);
  sourceId = `synthetic-correction-${crypto.randomUUID()}`;
  const purchase = {
    sourceId,
    accountId: deposit.accountId,
    postedAt: `${review.review.period.startsOn}T16:00:00Z`,
    amount: { currency: deposit.amount.currency, minor: "-100" },
    status: "posted",
    classification: "purchase",
  };
  storage.importLedger({ householdId, actor, transactions: [purchase], pairs: [] });
  const bill = review.review.reservations[0];
  storage.savePaycheckAttribution({
    householdId,
    actor,
    reviewId: review.review.id,
    sourceId,
    expectedRevision: 0,
    requestId: `${sourceId}-assign`,
    splits: [{ obligationId: bill.obligationId, dueOn: bill.dueOn, amount: purchase.amount }],
  });
  storage.importLedger({
    householdId,
    actor,
    transactions: [
      {
        ...purchase,
        sourceId: `${sourceId}-new`,
        supersedesSourceId: sourceId,
        amount: { ...purchase.amount, minor: "-80" },
      },
    ],
    pairs: [],
  });
} finally {
  storage.close();
}
const h = await openHarness({ viewport: { width: 390, height: 844 } });
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit(`/paycheck-reviews?source=${encodeURIComponent(review.sourceId)}`);
  const title = h.page.getByRole("heading", { name: "Review corrected payments", exact: true });
  await title.waitFor();
  await title.scrollIntoViewIfNeeded();
  await h.page.screenshot({ path: await h.outputPath("corrected-attribution-390.png") });
  await h.page.getByRole("button", { name: "Clear previous assignment", exact: true }).click();
  await title.waitFor({ state: "hidden" });
  await h.page.getByRole("heading", { name: "Spending this period", exact: true }).waitFor();
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Spending this period", exact: true }).waitFor();
  const verify = openStorage({ path });
  try {
    assert.deepEqual(
      verify
        .listPaycheckAttributions(householdId, review.review.id)
        .find((a) => a.sourceId === sourceId).splits,
      [],
    );
  } finally {
    verify.close();
  }
  h.assertNoErrors();
  console.log(
    "Corrected bill assignment: real review-required UI, explicit clearing, reload and SQLite persistence passed.",
  );
} finally {
  await h.close();
}
