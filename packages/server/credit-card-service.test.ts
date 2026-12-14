import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStorage } from "../storage/index.ts";
import { createCreditCardService } from "./credit-card-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-credit-card-service-"));
  const path = join(directory, "facts.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "home", name: "Synthetic household" });
  storage.createHousehold({ id: "other", name: "Other synthetic household" });
  storage.bootstrapMembership({ householdId: "home", ...owner, role: "owner", actor: owner });
  storage.bootstrapMembership({
    householdId: "home",
    issuer,
    subject: "reader",
    role: "read-only",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "other",
    issuer,
    subject: "outsider",
    role: "owner",
    actor: { issuer, subject: "outsider" },
  });
  for (const [id, householdId, kind] of [
    ["card", "home", "credit"],
    ["mortgage-card", "home", "credit"],
    ["other-card", "other", "credit"],
  ] as const)
    storage.forHousehold(householdId).createAccount({
      id,
      name: id,
      kind,
      currency: "USD",
      actor: householdId === "home" ? owner : { issuer, subject: "outsider" },
    });
  const statement = {
    accountId: "card",
    asOfOn: "2028-03-01",
    balance: { currency: "USD", minor: "123456" },
    annualAprPercent: "19.99",
    minimumPayment: { currency: "USD", minor: "2500" },
    nextPaymentOn: "2028-03-15",
    source: "synthetic statement",
  };
  const service = createCreditCardService({
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        if (token === "outsider") return { issuer, subject: "outsider" };
        throw new Error("Invalid token");
      },
    },
    store: storage,
  });
  return { directory, path, storage, service, statement };
}

test("credit card service scopes books and saves actor-bound revisioned statements with replay", async () => {
  const f = fixture();
  try {
    const initial = await f.service.getBook({ accessToken: "owner", householdId: "home" });
    assert.deepEqual(
      initial.cards.map((card) => card.account.id),
      ["card", "mortgage-card"],
    );
    assert.equal(initial.strategyRevision, 0);
    const saved = await f.service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        expectedRevision: 0,
        requestId: "save-one",
        statement: f.statement,
      },
    });
    assert.equal(saved.cards[0]?.statement?.revision, 1);
    assert.deepEqual(saved.saved.createdBy, owner);
    assert.equal(saved.replayed, false);
    const replay = await f.service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        expectedRevision: 0,
        requestId: "save-one",
        statement: f.statement,
      },
    });
    assert.equal(replay.replayed, true);
    assert.equal(f.storage.listCreditCardStatements("other").length, 0);
    const reopened = openStorage({ path: f.path });
    try {
      assert.equal(reopened.listCreditCardStatements("home")[0]?.revision, 1);
    } finally {
      reopened.close();
    }
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("credit card service denies read-only, foreign-household and mortgage-linked writes and rejects stale revisions", async () => {
  const f = fixture();
  try {
    await assert.rejects(
      () => f.service.getBook({ accessToken: "outsider", householdId: "home" }),
      /cannot access/,
    );
    await assert.rejects(
      () =>
        f.service.saveStatement({
          accessToken: "reader",
          householdId: "home",
          input: {
            householdId: "home",
            expectedRevision: 0,
            requestId: "denied",
            statement: f.statement,
          },
        }),
      /Read-only/,
    );
    await assert.rejects(
      () =>
        f.service.saveStatement({
          accessToken: "outsider",
          householdId: "home",
          input: {
            householdId: "home",
            expectedRevision: 0,
            requestId: "foreign",
            statement: f.statement,
          },
        }),
      /cannot access/,
    );
    const linkedService = createCreditCardService({
      verifier: {
        async authenticate() {
          return owner;
        },
      },
      store: {
        getMembership: (input) => f.storage.getMembership(input),
        listAccounts: (householdId) => f.storage.listAccounts(householdId),
        listCreditCardStatements: (householdId) => f.storage.listCreditCardStatements(householdId),
        listMortgageStatements: async (householdId) =>
          householdId === "home" ? [{ statement: { accountId: "mortgage-card" } } as never] : [],
        getHouseholdPlan: (householdId) => f.storage.getHouseholdPlan(householdId),
        householdStrategy: () => f.storage.householdStrategy(),
        saveCreditCardStatement: (input) => f.storage.saveCreditCardStatement(input),
      },
    });
    assert.deepEqual(
      (await linkedService.getBook({ accessToken: "owner", householdId: "home" })).cards.map(
        (card) => card.account.id,
      ),
      ["card"],
    );
    await assert.rejects(
      () =>
        linkedService.saveStatement({
          accessToken: "owner",
          householdId: "home",
          input: {
            householdId: "home",
            expectedRevision: 0,
            requestId: "linked",
            statement: { ...f.statement, accountId: "mortgage-card" },
          },
        }),
      /Mortgage-linked/,
    );
    await f.service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        expectedRevision: 0,
        requestId: "save",
        statement: f.statement,
      },
    });
    await assert.rejects(
      () =>
        f.service.saveStatement({
          accessToken: "owner",
          householdId: "home",
          input: {
            householdId: "home",
            expectedRevision: 0,
            requestId: "stale",
            statement: { ...f.statement, balance: { currency: "USD", minor: "100000" } },
          },
        }),
      /revision conflict/i,
    );
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("credit card save snapshots household and statement before awaiting identity verification", async () => {
  const f = fixture();
  try {
    let resume!: () => void;
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const service = createCreditCardService({
      store: f.storage,
      verifier: {
        async authenticate() {
          await gate;
          return owner;
        },
      },
    });
    const request = {
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        expectedRevision: 0,
        requestId: "snapshot",
        statement: f.statement,
      },
    };
    const pending = service.saveStatement(request);
    request.householdId = "other";
    request.input = {
      householdId: "other",
      expectedRevision: 0,
      requestId: "tampered",
      statement: { ...f.statement, accountId: "other-card" },
    };
    resume();
    const saved = await pending;
    assert.equal(saved.householdId, "home");
    assert.equal(saved.saved.statement.accountId, "card");
    assert.equal(f.storage.listCreditCardStatements("other").length, 0);
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});

test("credit card service uses only this household's completed paycheck bases", async () => {
  const f = fixture();
  try {
    f.storage.forHousehold("home").createAccount({
      id: "checking",
      name: "Checking",
      kind: "checking",
      currency: "USD",
      actor: owner,
    });
    const known = <T>(value: T) => ({ status: "known" as const, value });
    const setup = f.storage.saveSetupDraft({
      householdId: "home",
      expectedRevision: 0,
      actor: owner,
      draft: {
        baseCurrency: known("USD"),
        householdTimeZone: known("America/Detroit"),
        asOfOn: known("2028-02-28"),
        availableFunds: known({ currency: "USD", minor: "100000" }),
        incomeSources: known([
          {
            id: "salary",
            label: "Salary",
            schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
            pay: { mode: "net", takeHome: known({ currency: "USD", minor: "250000" }) },
          },
        ]),
        obligations: known([]),
        emptyObligationsAcknowledged: true,
      },
    });
    const plan = f.storage.completeSetup({
      householdId: "home",
      expectedRevision: setup.revision,
      actor: owner,
    });
    f.storage.importLedger({
      householdId: "home",
      actor: owner,
      requestId: "card-paycheck",
      pairs: [],
      transactions: [
        {
          sourceId: "salary-deposit",
          accountId: "checking",
          postedAt: "2028-03-01T16:00:00Z",
          amount: { currency: "USD", minor: "250000" },
          status: "posted",
          classification: "paycheck",
        },
      ],
    });
    const review = f.storage.configurePaycheckReview({
      householdId: "home",
      sourceId: "salary-deposit",
      sourceIncomeId: "salary",
      savingsAllocation: known({ currency: "USD", minor: "0" }),
      confirmedGrossPay: { currency: "USD", minor: "300000" },
      expectedPlanRevision: plan.setupRevision,
      expectedInboxRevision: 1,
      expectedReviewRevision: null,
      actor: owner,
    });
    f.storage.completePaycheckReview({
      householdId: "home",
      reviewId: review.review.id,
      expectedPlanRevision: plan.setupRevision,
      expectedReviewRevision: review.review.revision,
      proposalId: "card-paycheck-proposal",
      proposalVersion: 1,
      actor: owner,
    });
    f.storage.householdStrategy().saveSnapshot({
      householdId: "home",
      currency: "USD",
      expectedRevision: 0,
      requestId: "card-percentage-rule",
      actor: { ...owner, role: "owner" },
      allocations: [
        {
          id: "card-payoff",
          label: "Card payoff",
          target: { kind: "debt", id: "card" },
          funding: "available-cash",
          amount: {
            kind: "percentage",
            basis: "gross-pay",
            incomeSourceId: "salary",
            basisPoints: 1000,
          },
          schedule: { kind: "per-paycheck", incomeSourceId: "salary" },
          startsOn: "2028-03-01",
          endsOn: "2028-03-01",
        },
      ],
    });
    const statement = { ...f.statement, asOfOn: "2028-02-28" };
    await f.service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        expectedRevision: 0,
        requestId: "card-with-observed-paycheck",
        statement,
      },
    });
    const book = await f.service.getBook({ accessToken: "owner", householdId: "home" });
    const payoff = book.cards.find((card) => card.account.id === "card")?.payoff;
    assert.equal(payoff?.status, "available");
    if (payoff?.status === "available")
      assert.deepEqual(payoff.projection.rows[0]?.appliedPayments, [
        {
          allocationId: "card-payoff",
          on: "2028-03-01",
          amount: { currency: "USD", minor: "30000" },
        },
      ]);
    await assert.rejects(
      () => f.service.getBook({ accessToken: "owner", householdId: "other" }),
      /cannot access/i,
    );
  } finally {
    f.storage.close();
    rmSync(f.directory, { recursive: true, force: true });
  }
});
