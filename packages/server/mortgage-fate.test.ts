import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import type { SetupDraftDto } from "../domain/src/setup.ts";
import { openStorage } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import { createMortgageFateApi } from "./mortgage-fate.ts";
import { createMortgageService } from "./mortgage-service.ts";

const owner = { issuer: "https://access.example.test", subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });

function draft(): SetupDraftDto {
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

test("mortgage Fate boundary saves scoped evidence and returns authorization, validation, and conflict errors", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-mortgage-fate-"));
  const storage = openStorage({ path: join(directory, "facts.sqlite") });
  try {
    storage.createHousehold({ id: "home", name: "Synthetic" });
    for (const [subject, role] of [
      ["owner", "owner"],
      ["reader", "read-only"],
    ] as const) {
      storage.bootstrapMembership({
        householdId: "home",
        issuer: owner.issuer,
        subject,
        role,
        actor: owner,
      });
    }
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
      draft: draft(),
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
          if (!["owner", "reader", "outsider"].includes(token))
            throw new AccessTokenVerificationError("Invalid");
          return { ...owner, subject: token };
        },
      },
    });
    const { handler } = createMortgageFateApi({
      service,
      accessTokenFromRequest: (request) => request.headers.get("x-test") ?? "",
    });
    async function call(name: string, input: unknown, token = "owner", query = false) {
      const response = await handler(
        new Request("https://yacht.test/api/mortgages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-test": token },
          body: JSON.stringify({
            version: 1,
            operations: [
              {
                id: "op",
                kind: query ? "query" : "mutation",
                name,
                select: [],
                ...(query ? { args: input } : { input }),
              },
            ],
          }),
        }),
      );
      return (
        (await response.json()) as {
          results: Array<{ ok: boolean; error?: { code: string }; data?: any }>;
        }
      ).results[0]!;
    }
    const input = {
      householdId: "home",
      requestId: "statement-1",
      expectedRevision: 0,
      statement: {
        id: "mortgage-1",
        accountId: "mortgage-account",
        obligationId: "mortgage-obligation",
        planSetupRevision: plan.setupRevision,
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
      },
    };
    const termsInput = {
      householdId: "home",
      requestId: "terms-1",
      expectedRevision: 0,
      terms: {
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
      },
    };
    assert.equal((await call("mortgage.saveStatement", input, "reader")).error?.code, "FORBIDDEN");
    assert.equal(
      (await call("mortgage.saveStatement", { ...input, actor: owner })).error?.code,
      "VALIDATION_ERROR",
    );
    const savedStatement = await call("mortgage.saveStatement", input);
    assert.equal(savedStatement.ok, true);
    assert.equal(savedStatement.data.statements[0].revision, 1);
    assert.equal((await call("mortgage.saveTerms", termsInput, "reader")).error?.code, "FORBIDDEN");
    const savedTerms = await call("mortgage.saveTerms", termsInput);
    const scenarioArgs = {
      householdId: "home",
      mortgageId: "mortgage-1",
      statementRevision: 1,
      termsRevision: 1,
      extraMonthlyPrincipal: { currency: "USD", minor: "10000" },
    };
    const scenario = await call("mortgagePayoff", scenarioArgs, "reader", true);
    assert.equal(scenario.ok, true);
    assert.equal(scenario.data.__typename, "MortgagePayoffScenario");
    assert.equal(scenario.data.status, "unavailable");
    assert.equal(
      (await call("mortgagePayoff", { ...scenarioArgs, statementRevision: 2 }, "reader", true))
        .error?.code,
      "BAD_REQUEST",
    );
    assert.equal(
      (await call("mortgagePayoff", { ...scenarioArgs, actor: owner }, "reader", true)).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      (await call("mortgagePayoff", scenarioArgs, "outsider", true)).error?.code,
      "FORBIDDEN",
    );
    assert.equal(savedTerms.ok, true);
    assert.equal(savedTerms.data.terms[0].revision, 1);
    assert.equal("projection" in savedTerms.data, false);
    assert.equal(
      (await call("mortgage.saveTerms", { ...termsInput, actor: owner })).error?.code,
      "VALIDATION_ERROR",
    );
    assert.equal(
      (
        await call("mortgage.saveTerms", {
          ...termsInput,
          terms: { ...termsInput.terms, source: "different evidence" },
        })
      ).error?.code,
      "BAD_REQUEST",
    );
    assert.equal((await call("mortgage.saveStatement", input)).data.statements.length, 1);
    assert.equal(
      (
        await call("mortgage.saveStatement", {
          ...input,
          statement: {
            ...input.statement,
            source: "different statement payload",
          },
        })
      ).error?.code,
      "BAD_REQUEST",
    );
    assert.equal(
      (
        await call("mortgage.saveStatement", {
          ...input,
          requestId: "stale",
          expectedRevision: 0,
        })
      ).error?.code,
      "BAD_REQUEST",
    );
    const readerBook = await call("mortgages", { householdId: "home" }, "reader", true);
    assert.equal(readerBook.data.role, "read-only");
    assert.deepEqual(readerBook.data.terms[0].createdBy, owner);
    assert.equal(
      (await call("mortgages", { householdId: "home" }, "outsider", true)).error?.code,
      "FORBIDDEN",
    );
    assert.equal(
      (await call("mortgages", { householdId: "home" }, "expired", true)).error?.code,
      "UNAUTHORIZED",
    );

    const unreadableService = createMortgageService({
      store: {
        getMembership: (membership) => storage.getMembership(membership),
        listMortgageStatements: () => {
          throw new TypeError("synthetic persisted evidence detail");
        },
        listMortgageTerms: (householdId) => storage.listMortgageTerms(householdId),
        getHouseholdPlan: (householdId) => storage.getHouseholdPlan(householdId),
        householdStrategy: () => storage.householdStrategy(),
        saveMortgageStatement: (save) => storage.saveMortgageStatement(save),
        saveMortgageTerms: (save) => storage.saveMortgageTerms(save),
      },
      verifier: {
        async authenticate(token) {
          if (token !== "owner") throw new AccessTokenVerificationError("Invalid");
          return owner;
        },
      },
    });
    const unreadableHandler = createMortgageFateApi({
      service: unreadableService,
      accessTokenFromRequest: (request) => request.headers.get("x-test") ?? "",
    }).handler;
    const unreadableResponse = await unreadableHandler(
      new Request("https://yacht.test/api/mortgages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test": "owner" },
        body: JSON.stringify({
          version: 1,
          operations: [
            {
              id: "op",
              kind: "query",
              name: "mortgages",
              args: { householdId: "home" },
              select: [],
            },
          ],
        }),
      }),
    );
    const unreadableResult = (
      (await unreadableResponse.json()) as {
        results: Array<{ error?: { code: string; message: string } }>;
      }
    ).results[0]!;
    assert.equal(unreadableResult.error?.code, "INTERNAL_ERROR");
    assert.match(
      unreadableResult.error?.message ?? "",
      /Saved mortgage evidence could not be read/,
    );
    assert.doesNotMatch(
      unreadableResult.error?.message ?? "",
      /synthetic persisted evidence detail/,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
