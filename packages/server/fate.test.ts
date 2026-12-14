import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openStorage } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import { createSetupFateApi } from "./fate.ts";
import { createSetupService } from "./setup-service.ts";

const issuer = "https://access.example.test";
const draft = {
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "not-entered" },
  asOfOn: { status: "not-entered" },
  availableFunds: { status: "not-entered" },
  incomeSources: { status: "not-entered" },
  obligations: { status: "not-entered" },
  emptyObligationsAcknowledged: false,
};

const completableDraft = {
  baseCurrency: { status: "known", value: "USD" },
  householdTimeZone: { status: "known", value: "America/Detroit" },
  asOfOn: { status: "known", value: "2028-02-28" },
  availableFunds: { status: "known", value: { currency: "USD", minor: "10000" } },
  incomeSources: {
    status: "known",
    value: [
      {
        id: "income",
        label: "Paycheck",
        schedule: { kind: "fortnightly", anchorOn: "2028-03-01" },
        pay: {
          mode: "net",
          takeHome: { status: "known", value: { currency: "USD", minor: "5000" } },
        },
      },
    ],
  },
  obligations: { status: "known", value: [] },
  emptyObligationsAcknowledged: true,
};

async function call(
  handler: (request: Request) => Promise<Response>,
  operation: unknown,
  accessToken = "owner-token",
) {
  const response = await handler(
    new Request("https://yacht-club.test/api/fate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-access": accessToken },
      body: JSON.stringify({ version: 1, operations: [operation] }),
    }),
  );
  return {
    response,
    body: (await response.json()) as {
      results: Array<{ ok: boolean; data?: unknown; error?: { code: string } }>;
    },
  };
}

test("native Fate setup handler validates input and maps scoped service outcomes", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-fate-"));
  const storage = openStorage({ path: join(directory, "ledger.sqlite") });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "owner",
      role: "owner",
      actor: { issuer, subject: "owner" },
    });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "reader",
      role: "read-only",
      actor: { issuer, subject: "owner" },
    });
    const service = createSetupService({
      store: storage,
      verifier: {
        async authenticate(token) {
          if (token === "owner-token") return { issuer, subject: "owner" };
          if (token === "reader-token") return { issuer, subject: "reader" };
          throw new AccessTokenVerificationError("invalid assertion");
        },
      },
    });
    const { handler } = createSetupFateApi({
      service,
      accessTokenFromRequest: (request) => request.headers.get("x-access") ?? "",
    });

    const saved = await call(handler, {
      id: "save-1",
      kind: "mutation",
      name: "setup.save",
      select: ["id", "revision"],
      input: { householdId: "household-a", expectedRevision: 0, draft },
    });
    assert.equal(saved.body.results[0]?.ok, true);
    assert.deepEqual(saved.body.results[0]?.data, {
      __typename: "SetupDraft",
      id: "setup:household-a",
      householdId: "household-a",
      role: "owner",
      revision: 1,
      draft,
      completion: null,
      observedBalanceCandidates: [],
      preparedBudgetReview: null,
      replayed: false,
    });

    const fetched = await call(handler, {
      id: "get-1",
      kind: "query",
      name: "setup",
      select: ["id", "revision"],
      args: { householdId: "household-a" },
    });
    assert.equal(fetched.body.results[0]?.ok, true);
    assert.equal((fetched.body.results[0]?.data as { revision: number }).revision, 1);

    const invalid = await call(handler, {
      id: "save-invalid",
      kind: "mutation",
      name: "setup.save",
      select: [],
      input: { householdId: "household-a", expectedRevision: 1, draft: { ...draft, extra: true } },
    });
    assert.equal(invalid.body.results[0]?.error?.code, "VALIDATION_ERROR");

    const stale = await call(handler, {
      id: "save-stale",
      kind: "mutation",
      name: "setup.save",
      select: [],
      input: { householdId: "household-a", expectedRevision: 0, draft },
    });
    assert.equal(stale.body.results[0]?.error?.code, "BAD_REQUEST");

    const savedComplete = await call(handler, {
      id: "save-complete",
      kind: "mutation",
      name: "setup.save",
      select: [],
      input: { householdId: "household-a", expectedRevision: 1, draft: completableDraft },
    });
    assert.equal((savedComplete.body.results[0]?.data as { revision: number }).revision, 2);
    const withoutAccounts = await call(handler, {
      id: "complete-without-account",
      kind: "mutation",
      name: "setup.complete",
      select: [],
      input: { householdId: "household-a", expectedRevision: 2 },
    });
    assert.equal(withoutAccounts.body.results[0]?.error?.code, "VALIDATION_ERROR");
    assert.equal(storage.getHouseholdPlan("household-a"), null);
    storage.forHousehold("household-a").createAccount({
      id: "checking",
      name: "Synthetic checking",
      kind: "checking",
      currency: "USD",
    });
    const completed = await call(handler, {
      id: "complete",
      kind: "mutation",
      name: "setup.complete",
      select: [],
      input: { householdId: "household-a", expectedRevision: 2 },
    });
    assert.equal(
      (completed.body.results[0]?.data as { completion: { setupRevision: number } }).completion
        .setupRevision,
      2,
    );
    const plan = await call(handler, {
      id: "plan",
      kind: "query",
      name: "householdPlan",
      select: ["providerDataHealth"],
      args: { householdId: "household-a" },
    });
    const planRecord = plan.body.results[0]?.data as {
      __typename: string;
      id: string;
      role: string;
      plan: { payPeriodPreview: { status: string } };
      providerDataHealth: {
        unmappedAccountCount: number;
        unreviewedTransactionCount: number;
      } | null;
    };
    assert.equal(planRecord.__typename, "HouseholdPlan");
    assert.equal(planRecord.id, "plan:household-a");
    assert.equal(planRecord.role, "owner");
    assert.equal(planRecord.plan.payPeriodPreview.status, "ready");
    assert.equal(planRecord.providerDataHealth?.unmappedAccountCount, 0);
    assert.equal(planRecord.providerDataHealth?.unreviewedTransactionCount, 0);

    const readerRequest = new Request("https://yacht-club.test/api/fate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-access": "reader-token" },
      body: JSON.stringify({
        version: 1,
        operations: [
          {
            id: "reader-save",
            kind: "mutation",
            name: "setup.save",
            select: [],
            input: { householdId: "household-a", expectedRevision: 1, draft },
          },
        ],
      }),
    });
    const readerBody = (await (await handler(readerRequest)).json()) as {
      results: Array<{ error?: { code: string } }>;
    };
    assert.equal(readerBody.results[0]?.error?.code, "FORBIDDEN");

    const unauthenticated = await call(
      handler,
      {
        id: "expired",
        kind: "query",
        name: "setup",
        select: [],
        args: { householdId: "household-a" },
      },
      "expired-token",
    );
    assert.equal(unauthenticated.body.results[0]?.error?.code, "UNAUTHORIZED");
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
