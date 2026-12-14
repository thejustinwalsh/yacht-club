import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStorage } from "../storage/index.ts";
import { createSpendingService } from "./spending-service.ts";

const issuer = "https://synthetic.example";
const owner = { issuer, subject: "owner" };

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yc-spending-validation-"));
  const path = join(directory, "household.sqlite");
  const storage = openStorage({ path });
  const database = (storage as unknown as { database: import("node:sqlite").DatabaseSync })
    .database;
  storage.createHousehold({ id: "home", name: "Synthetic household" });
  storage.bootstrapMembership({ householdId: "home", ...owner, role: "owner", actor: owner });
  storage.bootstrapMembership({
    householdId: "home",
    issuer,
    subject: "reader",
    role: "read-only",
    actor: owner,
  });
  const setup = storage.saveSetupDraft({
    householdId: "home",
    expectedRevision: 0,
    actor: owner,
    draft: {
      baseCurrency: { status: "known", value: "USD" },
      householdTimeZone: { status: "known", value: "America/Detroit" },
      asOfOn: { status: "known", value: "2026-10-01" },
      availableFunds: { status: "known", value: { currency: "USD", minor: "10000" } },
      incomeSources: {
        status: "known",
        value: [
          {
            id: "salary",
            label: "Synthetic salary",
            schedule: { kind: "fortnightly", anchorOn: "2026-10-01" },
            pay: {
              mode: "net",
              takeHome: { status: "known", value: { currency: "USD", minor: "10000" } },
            },
          },
        ],
      },
      obligations: { status: "known", value: [] },
      emptyObligationsAcknowledged: true,
    },
  });
  storage.completeSetup({ householdId: "home", expectedRevision: setup.revision, actor: owner });
  storage.forHousehold("home").createAccount({
    id: "card-usd",
    name: "Synthetic card",
    kind: "credit",
    currency: "USD",
    actor: owner,
  });
  storage.forHousehold("home").createAccount({
    id: "card-eur",
    name: "Synthetic euro card",
    kind: "credit",
    currency: "EUR",
    actor: owner,
  });
  storage.householdStrategy().saveSnapshot({
    householdId: "home",
    currency: "USD",
    allocations: [],
    categories: [
      { id: "food", label: "Food" },
      { id: "home", label: "Home" },
    ],
    expectedRevision: 0,
    requestId: "strategy-1",
    actor: { ...owner, role: "owner" },
  });
  const verify = {
    authenticate: async (token: string) => {
      if (token === "owner") return owner;
      if (token === "reader") return { issuer, subject: "reader" };
      throw new Error("invalid synthetic access token");
    },
  };
  const spending = createSpendingService({
    storage,
    verifier: verify,
    now: () => new Date("2026-10-14T12:00:00.000Z"),
  });
  return {
    path,
    directory,
    storage,
    database,
    spending,
    close() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("spending snapshot counts only current posted purchases/refunds in household currency and dates", async () => {
  const f = fixture();
  try {
    f.storage.importLedger({
      householdId: "home",
      actor: owner,
      pairs: [],
      transactions: [
        // Detroit is still on September 30 at 03:59Z; it must not enter October.
        {
          sourceId: "before-local-month",
          accountId: "card-usd",
          postedAt: "2026-10-01T03:59:00Z",
          amount: { currency: "USD", minor: "-999" },
          status: "posted",
          classification: "purchase",
        },
        {
          sourceId: "inside-local-month",
          accountId: "card-usd",
          postedAt: "2026-10-01T04:30:00Z",
          amount: { currency: "USD", minor: "-1200" },
          status: "posted",
          classification: "purchase",
        },
        {
          sourceId: "month-end-local-day",
          accountId: "card-usd",
          postedAt: "2026-11-01T03:59:00Z",
          amount: { currency: "USD", minor: "-200" },
          status: "posted",
          classification: "purchase",
        },
        // At 04:00Z Detroit has moved to November 1, outside the selected month.
        {
          sourceId: "after-local-month",
          accountId: "card-usd",
          postedAt: "2026-11-01T04:00:00Z",
          amount: { currency: "USD", minor: "-888" },
          status: "posted",
          classification: "purchase",
        },
        {
          sourceId: "included-refund",
          accountId: "card-usd",
          postedAt: "2026-10-10T12:00:00Z",
          amount: { currency: "USD", minor: "150" },
          status: "posted",
          classification: "refund",
        },
        {
          sourceId: "pending-purchase",
          accountId: "card-usd",
          postedAt: "2026-10-11T12:00:00Z",
          amount: { currency: "USD", minor: "-500" },
          status: "pending",
          classification: "purchase",
        },
        {
          sourceId: "transfer",
          accountId: "card-usd",
          postedAt: "2026-10-12T12:00:00Z",
          amount: { currency: "USD", minor: "-700" },
          status: "posted",
          classification: "transfer",
        },
        {
          sourceId: "card-repayment",
          accountId: "card-usd",
          postedAt: "2026-10-12T13:00:00Z",
          amount: { currency: "USD", minor: "-800" },
          status: "posted",
          classification: "card-repayment",
        },
        {
          sourceId: "old-revision",
          accountId: "card-usd",
          postedAt: "2026-10-13T12:00:00Z",
          amount: { currency: "USD", minor: "-10000" },
          status: "posted",
          classification: "purchase",
        },
        {
          sourceId: "replacement",
          accountId: "card-usd",
          postedAt: "2026-10-13T12:00:00Z",
          amount: { currency: "USD", minor: "-10000" },
          status: "posted",
          classification: "purchase",
          supersedesSourceId: "old-revision",
        },
        {
          sourceId: "foreign-currency",
          accountId: "card-eur",
          postedAt: "2026-10-13T12:00:00Z",
          amount: { currency: "EUR", minor: "-5000" },
          status: "posted",
          classification: "purchase",
        },
      ],
    });

    const assigned = await f.spending.assign("owner", "home", {
      action: "assign",
      sourceId: "inside-local-month",
      sourceRevision: 1,
      expectedRevision: null,
      categoryId: "food",
      requestId: "assign-food",
      learnMerchantRule: false,
    });
    assert.equal(assigned.summary.purchaseMinor, "11400");
    assert.equal(assigned.summary.refundMinor, "150");
    assert.equal(assigned.summary.netMinor, "11250");
    assert.equal(assigned.timeZone, "America/Detroit");
    assert.deepEqual(
      [assigned.period.start, assigned.period.end, assigned.period.currency, assigned.period.kind],
      ["2026-10-01", "2026-10-31", "USD", "month"],
    );
    assert.equal(
      assigned.accounts.find((account) => account.id === "card-usd")?.periodPurchaseMinor,
      "11400",
    );
    assert.equal(
      assigned.accounts.find((account) => account.id === "card-eur")?.periodPurchaseMinor,
      "5000",
      "the foreign account remains visible in its own currency",
    );
    assert.equal(
      assigned.categories.find((category) => category.id === "food")?.attributedPurchaseMinor,
      "1200",
    );
    assert.equal(
      assigned.categories.find((category) => category.id === "food")?.attributedRefundMinor,
      "0",
    );
    assert.equal(
      assigned.recentCharges.some((charge) => charge.id === "old-revision"),
      false,
    );
    assert.equal(
      assigned.recentCharges.some(
        (charge) =>
          charge.id === "transfer" ||
          charge.id === "card-repayment" ||
          charge.id === "pending-purchase",
      ),
      false,
    );
    assert.equal(
      assigned.recentCharges.some((charge) => charge.id === "foreign-currency"),
      true,
      "other-currency rows remain visible without entering household totals",
    );
  } finally {
    f.close();
  }
});

test("human assignment receipts replay atomically, while read-only identities cannot assign", async () => {
  const f = fixture();
  try {
    f.storage.importLedger({
      householdId: "home",
      actor: owner,
      pairs: [],
      transactions: [
        {
          sourceId: "purchase",
          accountId: "card-usd",
          postedAt: "2026-10-05T12:00:00Z",
          amount: { currency: "USD", minor: "-125" },
          status: "posted",
          classification: "purchase",
        },
      ],
    });
    await assert.rejects(() =>
      f.spending.assign("reader", "home", {
        action: "assign",
        sourceId: "purchase",
        sourceRevision: 1,
        expectedRevision: null,
        categoryId: "food",
        requestId: "reader-attempt",
        learnMerchantRule: false,
      }),
    );
    const request = {
      action: "assign" as const,
      sourceId: "purchase",
      sourceRevision: 1,
      expectedRevision: null,
      categoryId: "food",
      requestId: "owner-assignment",
      learnMerchantRule: false,
    };
    await f.spending.assign("owner", "home", request);
    await f.spending.assign("owner", "home", request);
    const rows = f.database
      .prepare(
        "SELECT count(*) AS count FROM charge_category_assignment_revisions WHERE household_id=? AND source_id=?",
      )
      .get("home", "purchase");
    const receipts = f.database
      .prepare(
        "SELECT count(*) AS count FROM charge_category_assignment_requests WHERE household_id=? AND source_id=?",
      )
      .get("home", "purchase");
    assert.equal(rows?.count, 1);
    assert.equal(receipts?.count, 1);
  } finally {
    f.close();
  }
});
