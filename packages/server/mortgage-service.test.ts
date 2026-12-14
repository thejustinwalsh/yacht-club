import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import { openStorage } from "../storage/index.ts";
import {
  createMortgageService,
  MortgageAuthorizationError,
  MortgageScenarioRevisionConflictError,
} from "./mortgage-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });

function planDraft(): SetupDraftDto {
  return {
    baseCurrency: known("USD"),
    householdTimeZone: known("America/Detroit"),
    asOfOn: known("2028-03-01"),
    availableFunds: known({ currency: "USD", minor: "400000" }),
    incomeSources: known([
      {
        id: "income",
        label: "Paycheck",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-02" },
        pay: {
          mode: "net",
          takeHome: known({ currency: "USD", minor: "500000" }),
        },
      },
    ]),
    obligations: known([
      {
        id: "mortgage-obligation",
        label: "Mortgage payment",
        amount: known({ currency: "USD", minor: "150000" }),
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
        nextDueOn: "2028-03-15",
        essential: true,
      },
    ]),
    emptyObligationsAcknowledged: false,
  };
}

function statement(planSetupRevision: number) {
  return {
    id: "mortgage-1",
    accountId: "mortgage-account",
    obligationId: "mortgage-obligation",
    planSetupRevision,
    principal: { currency: "USD", minor: "20000000" },
    asOfOn: "2028-03-01",
    nextPaymentOn: "2028-03-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
    monthlyEscrow: { currency: "USD", minor: "30000" },
    monthlyMortgageInsurance: { currency: "USD", minor: "0" },
    monthlyOtherCharges: { currency: "USD", minor: "20000" },
    totalMonthlyPayment: { currency: "USD", minor: "150000" },
    source: "synthetic servicer statement",
  } as const;
}

function terms() {
  return {
    mortgageId: "mortgage-1",
    statementRevision: 1,
    accountId: "mortgage-account",
    currency: "USD",
    rateType: "fixed",
    amortization: "fully-amortizing",
    paymentFrequency: "monthly",
    interestConvention: "monthly-note-rate",
    servicingStatus: "current",
    originalPrincipal: { currency: "USD", minor: "24000000" },
    originalTermMonths: 360,
    firstContractualPaymentOn: "2024-04-15",
    annualInterestRatePercent: "6.125",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
    extraPrincipalApplication: "principal-only",
    prepaymentPenalty: "none",
    effectiveOn: "2028-03-01",
    source: "synthetic note and servicer statement",
  } as const;
}

function zeroRateStatement(planSetupRevision: number) {
  return {
    ...statement(planSetupRevision),
    principal: { currency: "USD", minor: "19300000" },
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
  } as const;
}

function zeroRateTerms() {
  return {
    ...terms(),
    currency: "USD",
    originalPrincipal: { currency: "USD", minor: "24000000" },
    originalTermMonths: 240,
    annualInterestRatePercent: "0",
    monthlyPrincipalAndInterest: { currency: "USD", minor: "100000" },
  } as const;
}

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mortgage-service-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  storage.createHousehold({ id: "home", name: "Synthetic" });
  storage.createHousehold({ id: "other-home", name: "Other synthetic" });
  storage.bootstrapMembership({
    householdId: "home",
    ...owner,
    role: "owner",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "home",
    issuer,
    subject: "reader",
    role: "read-only",
    actor: owner,
  });
  storage.bootstrapMembership({
    householdId: "other-home",
    issuer,
    subject: "other",
    role: "owner",
    actor: { issuer, subject: "other" },
  });
  storage.forHousehold("home").createAccount({
    id: "mortgage-account",
    name: "Mortgage",
    kind: "liability",
    currency: "USD",
    actor: owner,
  });
  const saved = storage.saveSetupDraft({
    householdId: "home",
    expectedRevision: 0,
    draft: planDraft(),
    actor: owner,
  });
  const plan = storage.completeSetup({
    householdId: "home",
    expectedRevision: saved.revision,
    actor: owner,
  });
  const service = createMortgageService({
    store: storage,
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        if (token === "other") return { issuer, subject: "other" };
        throw new Error("unverified");
      },
    },
  });
  return { directory, storage, service, plan };
}

test("authorized mortgage statements persist revisioned evidence and actor-bound replays", async () => {
  const { directory, storage, service, plan } = fixture();
  try {
    const input = {
      householdId: "home",
      requestId: "statement-1",
      expectedRevision: 0,
      statement: {
        ...statement(plan.setupRevision),
        monthlyOtherCharges: { currency: "USD", minor: "21000" },
        totalMonthlyPayment: { currency: "USD", minor: "151000" },
      },
    };
    const first = await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input,
    });
    assert.equal(first.statements.length, 1);
    assert.equal(first.statements[0]?.revision, 1);
    assert.deepEqual(first.statements[0]?.createdBy, owner);
    assert.deepEqual(first.budgetLinks[0], {
      mortgageId: "mortgage-1",
      status: "amount-mismatch",
      plannedAmount: { currency: "USD", minor: "150000" },
      statementAmount: { currency: "USD", minor: "151000" },
    });
    const termsInput = {
      householdId: "home",
      requestId: "terms-1",
      expectedRevision: 0,
      terms: terms(),
    };
    const termsSaved = await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: termsInput,
    });
    assert.equal(termsSaved.terms.length, 1);
    assert.equal(termsSaved.terms[0]?.revision, 1);
    assert.deepEqual(termsSaved.terms[0]?.createdBy, owner);
    assert.equal("projection" in termsSaved, false);
    const replay = await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input,
    });
    assert.equal(replay.statements.length, 1);
    assert.equal(
      storage
        .forHousehold("home")
        .listAuditEvents()
        .filter((event) => event.action === "mortgage-statement.saved").length,
      1,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("mortgage service scopes every read/write and rejects untrusted authority fields", async () => {
  const { directory, storage, service, plan } = fixture();
  try {
    const input = {
      householdId: "home",
      requestId: "statement-1",
      expectedRevision: 0,
      statement: statement(plan.setupRevision),
    };
    assert.equal(
      (await service.getBook({ accessToken: "reader", householdId: "home" })).role,
      "read-only",
    );
    await assert.rejects(
      service.saveStatement({
        accessToken: "reader",
        householdId: "home",
        input,
      }),
      MortgageAuthorizationError,
    );
    await assert.rejects(
      service.saveTerms({
        accessToken: "reader",
        householdId: "home",
        input: {
          householdId: "home",
          requestId: "terms-1",
          expectedRevision: 0,
          terms: terms(),
        },
      }),
      MortgageAuthorizationError,
    );
    await assert.rejects(
      service.saveTerms({
        accessToken: "owner",
        householdId: "home",
        input: {
          householdId: "other-home",
          requestId: "terms-wrong-home",
          expectedRevision: 0,
          terms: terms(),
        },
      }),
      MortgageAuthorizationError,
    );
    await assert.rejects(
      service.saveStatement({
        accessToken: "owner",
        householdId: "home",
        input: { ...input, householdId: "other-home", requestId: "wrong-home" },
      }),
      MortgageAuthorizationError,
    );
    await assert.rejects(
      service.saveStatement({
        accessToken: "owner",
        householdId: "home",
        input: { ...input, actor: owner },
      }),
      /mortgage statement request\.actor is not allowed/,
    );
    await assert.rejects(
      service.saveTerms({
        accessToken: "owner",
        householdId: "home",
        input: {
          householdId: "home",
          requestId: "terms-authority",
          expectedRevision: 0,
          terms: terms(),
          actor: owner,
        },
      }),
      /mortgage terms request\.actor is not allowed/,
    );
    await assert.rejects(
      service.getBook({ accessToken: "owner", householdId: "other-home" }),
      MortgageAuthorizationError,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("unsupported legacy household timezone leaves mortgage setup and evidence readable but eligibility unknown", async () => {
  const { directory, storage, service, plan } = fixture();
  try {
    const legacyPlan = {
      ...plan,
      sourceDraft: {
        ...plan.sourceDraft,
        householdTimeZone: known("Legacy/Removed_Time_Zone"),
      },
    };
    const legacyService = createMortgageService({
      store: {
        getMembership: (input) => storage.getMembership(input),
        listMortgageStatements: (householdId) => storage.listMortgageStatements(householdId),
        listMortgageTerms: (householdId) => storage.listMortgageTerms(householdId),
        getHouseholdPlan: () => legacyPlan,
        householdStrategy: () => storage.householdStrategy(),
        listEffectiveCompletedPaycheckBases: (householdId) =>
          storage.listEffectiveCompletedPaycheckBases(householdId),
        saveMortgageStatement: (input) => storage.saveMortgageStatement(input),
        saveMortgageTerms: (input) => storage.saveMortgageTerms(input),
      },
      verifier: {
        async authenticate(token) {
          if (token === "owner") return owner;
          if (token === "reader") return { issuer, subject: "reader" };
          throw new Error("unverified");
        },
      },
    });

    const unconfigured = await legacyService.getBook({ accessToken: "owner", householdId: "home" });
    assert.deepEqual(unconfigured.statements, []);
    assert.deepEqual(unconfigured.terms, []);
    assert.deepEqual(unconfigured.eligibility, []);

    await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "legacy-zone-statement",
        expectedRevision: 0,
        statement: statement(plan.setupRevision),
      },
    });
    await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "legacy-zone-terms",
        expectedRevision: 0,
        terms: terms(),
      },
    });

    const preserved = await legacyService.getBook({ accessToken: "owner", householdId: "home" });
    assert.equal(preserved.statements.length, 1);
    assert.equal(preserved.terms.length, 1);
    assert.deepEqual(preserved.eligibility[0], {
      mortgageId: "mortgage-1",
      asOfOn: null,
      assessment: null,
      balanceComparison: null,
    });
    const withSupportedTimezone = await createMortgageService({
      store: storage,
      clock: () => new Date("2028-03-02T05:00:00.000Z"),
      verifier: {
        async authenticate(token) {
          if (token === "owner") return owner;
          if (token === "reader") return { issuer, subject: "reader" };
          throw new Error("unverified");
        },
      },
    }).getBook({
      accessToken: "owner",
      householdId: "home",
    });
    assert.deepEqual(withSupportedTimezone.eligibility[0]?.assessment, {
      status: "requires-reconciliation",
      blockers: [],
    });
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("mortgage eligibility uses the trusted Detroit date, preserves reconciliation state, and pins later statements", async () => {
  const { directory, storage, service, plan } = fixture();
  let now = new Date("2028-03-02T04:59:59.999Z");
  const clockedService = createMortgageService({
    store: storage,
    clock: () => now,
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        throw new Error("unverified");
      },
    },
  });
  try {
    const firstStatement = await clockedService.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "eligibility-statement-1",
        expectedRevision: 0,
        statement: statement(plan.setupRevision),
      },
    });
    const savedTerms = await clockedService.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "eligibility-terms-1",
        expectedRevision: 0,
        terms: terms(),
      },
    });
    assert.equal(savedTerms.eligibility[0]?.asOfOn, "2028-03-01");
    assert.deepEqual(savedTerms.eligibility[0]?.assessment, {
      status: "requires-reconciliation",
      blockers: [],
    });
    assert.equal("projection" in savedTerms, false);

    now = new Date("2028-03-02T05:00:00.000Z");
    const laterStatement = await clockedService.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "eligibility-statement-2",
        expectedRevision: firstStatement.statements[0]?.revision ?? 1,
        statement: { ...statement(plan.setupRevision), asOfOn: "2028-03-02" },
      },
    });
    assert.equal(laterStatement.eligibility[0]?.asOfOn, "2028-03-02");
    assert.deepEqual(laterStatement.eligibility[0]?.assessment, {
      status: "unavailable",
      blockers: ["terms-statement-revision-stale"],
    });
    assert.equal("projection" in laterStatement, false);

    const readerBook = await clockedService.getBook({
      accessToken: "reader",
      householdId: "home",
    });
    assert.equal(readerBook.role, "read-only");
    assert.deepEqual(readerBook.eligibility[0]?.assessment, {
      status: "unavailable",
      blockers: ["terms-statement-revision-stale"],
    });
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("comparePayoff returns an exact read-only zero-rate comparison and preserves storage", async () => {
  const { directory, storage, plan } = fixture();
  const service = createMortgageService({
    store: storage,
    clock: () => new Date("2028-03-02T05:00:00.000Z"),
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        throw new Error("unverified");
      },
    },
  });
  try {
    await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "payoff-statement",
        expectedRevision: 0,
        statement: zeroRateStatement(plan.setupRevision),
      },
    });
    await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "payoff-terms",
        expectedRevision: 0,
        terms: zeroRateTerms(),
      },
    });
    const before = storage.forHousehold("home").listAuditEvents();
    const beforeBudget = (await service.getBook({ accessToken: "reader", householdId: "home" }))
      .budgetLinks;
    const result = await service.comparePayoff({
      accessToken: "reader",
      householdId: "home",
      input: {
        householdId: "home",
        mortgageId: "mortgage-1",
        statementRevision: 1,
        termsRevision: 1,
        extraMonthlyPrincipal: { currency: "USD", minor: "10000" },
      },
    });
    assert.equal(result.status, "available");
    assert.deepEqual(result.unavailableReasons, []);
    assert.equal(result.asOfOn, "2028-03-02");
    assert.equal(result.comparison?.baseline.status, "paid-off");
    assert.equal(result.comparison?.accelerated.status, "paid-off");
    assert.deepEqual(result.comparison?.comparison, {
      paymentsSaved: 17,
      interestSaved: { currency: "USD", minor: "0" },
    });
    assert.deepEqual(result.separateKnownCharges?.statementTotalMonthlyPayment, {
      currency: "USD",
      minor: "150000",
    });
    assert.deepEqual(
      (await service.getBook({ accessToken: "reader", householdId: "home" })).budgetLinks,
      beforeBudget,
    );
    assert.deepEqual(storage.forHousehold("home").listAuditEvents(), before);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("comparePayoff resolves the saved mortgage strategy from statement evidence", async () => {
  const { directory, storage, plan } = fixture();
  const service = createMortgageService({
    store: storage,
    clock: () => new Date("2028-03-02T05:00:00.000Z"),
    verifier: {
      async authenticate(token) {
        return token === "reader" ? { issuer, subject: "reader" } : owner;
      },
    },
  });
  try {
    await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "saved-statement",
        expectedRevision: 0,
        statement: zeroRateStatement(plan.setupRevision),
      },
    });
    await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "saved-terms",
        expectedRevision: 0,
        terms: zeroRateTerms(),
      },
    });
    storage.householdStrategy().saveSnapshot({
      householdId: "home",
      currency: "USD",
      expectedRevision: 0,
      requestId: "saved-strategy",
      actor: { ...owner, role: "owner" },
      allocations: [
        {
          id: "mortgage-extra",
          label: "Extra principal",
          target: { kind: "mortgage-principal", id: "mortgage-account" },
          funding: "available-cash",
          amount: { kind: "fixed", amount: { currency: "USD", minor: "10000" } },
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
          startsOn: "2028-03-02",
          endsOn: null,
        },
      ],
    });
    const result = await service.comparePayoff({
      accessToken: "reader",
      householdId: "home",
      input: {
        householdId: "home",
        mortgageId: "mortgage-1",
        statementRevision: 1,
        termsRevision: 1,
        mode: "saved-strategy",
        strategyRevision: 1,
      },
    });
    assert.equal(result.status, "available");
    assert.equal(result.projectionMode, "saved-strategy");
    assert.equal(result.strategyRevision, 1);
    assert.deepEqual(result.extraMonthlyPrincipal, { currency: "USD", minor: "0" });
    assert.deepEqual(result.comparison?.accelerated.rows[0]?.appliedExtraPrincipalEvents, [
      {
        allocationId: "mortgage-extra",
        on: "2028-03-15",
        amount: { currency: "USD", minor: "10000" },
      },
    ]);
    for (const strategyRevision of [0, 2]) {
      const stale = await service.comparePayoff({
        accessToken: "reader",
        householdId: "home",
        input: {
          householdId: "home",
          mortgageId: "mortgage-1",
          statementRevision: 1,
          termsRevision: 1,
          mode: "saved-strategy",
          strategyRevision,
        },
      });
      assert.equal(stale.status, "unavailable");
      assert.deepEqual(stale.unavailableReasons, ["strategy-revision-conflict"]);
      assert.equal(stale.projectionMode, "saved-strategy");
    }
    assert.equal(
      (await service.getBook({ accessToken: "reader", householdId: "home" })).strategyRevision,
      1,
    );
    const saved = storage.householdStrategy().latestSnapshot("home");
    assert.ok(saved);
    const audit = storage.forHousehold("home").listAuditEvents();
    await service.comparePayoff({
      accessToken: "reader",
      householdId: "home",
      input: {
        householdId: "home",
        mortgageId: "mortgage-1",
        statementRevision: 1,
        termsRevision: 1,
        extraMonthlyPrincipal: { currency: "USD", minor: "25000" },
      },
    });
    assert.deepEqual(storage.householdStrategy().latestSnapshot("home"), saved);
    assert.deepEqual(storage.forHousehold("home").listAuditEvents(), audit);
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("comparePayoff isolates households, rejects stale revisions, and reports unavailable evidence", async () => {
  const { directory, storage, plan } = fixture();
  const service = createMortgageService({
    store: storage,
    clock: () => new Date("2028-03-02T05:00:00.000Z"),
    verifier: {
      async authenticate(token) {
        if (token === "owner") return owner;
        if (token === "reader") return { issuer, subject: "reader" };
        if (token === "other") return { issuer, subject: "other" };
        throw new Error("unverified");
      },
    },
  });
  try {
    await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "isolation-statement",
        expectedRevision: 0,
        statement: zeroRateStatement(plan.setupRevision),
      },
    });
    await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "isolation-terms",
        expectedRevision: 0,
        terms: zeroRateTerms(),
      },
    });
    const input = {
      householdId: "home",
      mortgageId: "mortgage-1",
      statementRevision: 1,
      termsRevision: 1,
      extraMonthlyPrincipal: { currency: "USD", minor: "0" },
    };
    await assert.rejects(
      service.comparePayoff({
        accessToken: "reader",
        householdId: "other-home",
        input: { ...input, householdId: "other-home" },
      }),
      MortgageAuthorizationError,
    );
    await assert.rejects(
      service.comparePayoff({
        accessToken: "reader",
        householdId: "home",
        input: { ...input, statementRevision: 2 },
      }),
      MortgageScenarioRevisionConflictError,
    );
    const mismatched = await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "mismatch-statement",
        expectedRevision: 1,
        statement: {
          ...zeroRateStatement(plan.setupRevision),
          principal: { currency: "USD", minor: "19300001" },
        },
      },
    });
    await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "mismatch-terms",
        expectedRevision: 1,
        terms: { ...zeroRateTerms(), statementRevision: mismatched.statements[0]!.revision },
      },
    });
    const mismatchResult = await service.comparePayoff({
      accessToken: "reader",
      householdId: "home",
      input: { ...input, statementRevision: mismatched.statements[0]!.revision, termsRevision: 2 },
    });
    assert.equal(mismatchResult.status, "unavailable");
    assert.ok(mismatchResult.unavailableReasons.includes("mismatched-balance"));
    const unknown = await service.saveStatement({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "unknown-statement",
        expectedRevision: mismatched.statements[0]!.revision,
        statement: {
          ...zeroRateStatement(plan.setupRevision),
          principal: { currency: "USD", minor: "19300000" },
          monthlyOtherCharges: null,
        },
      },
    });
    const updatedTerms = await service.saveTerms({
      accessToken: "owner",
      householdId: "home",
      input: {
        householdId: "home",
        requestId: "unknown-terms",
        expectedRevision: 2,
        terms: { ...zeroRateTerms(), statementRevision: unknown.statements[0]!.revision },
      },
    });
    const unknownResult = await service.comparePayoff({
      accessToken: "reader",
      householdId: "home",
      input: {
        ...input,
        statementRevision: unknown.statements[0]!.revision,
        termsRevision: updatedTerms.terms[0]!.revision,
      },
    });
    assert.equal(unknownResult.status, "unavailable");
    assert.ok(unknownResult.unavailableReasons.includes("unknown-components"));
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
