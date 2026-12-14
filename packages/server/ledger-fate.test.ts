import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openStorage } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import { createLedgerFateApi } from "./ledger-fate.ts";
import { createLedgerService } from "./ledger-service.ts";

const issuer = "https://access.example.test";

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

test("native Fate ledger procedures only return normalized household-scoped DTOs", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-ledger-fate-"));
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
    const service = createLedgerService({
      store: {
        transaction: (work) => storage.transaction(work),
        getMembership: (input) => storage.getMembership(input),
        listAccounts: (householdId) => storage.listAccounts(householdId),
        createAccount: (input) => storage.forHousehold(input.householdId).createAccount(input),
        listLedgerSources: (householdId) => storage.listLedgerSources(householdId),
        listLedgerPairs: (householdId) => storage.listLedgerPairs(householdId),
        importLedger: (input) => storage.importLedger(input),
      },
      verifier: {
        async authenticate(token) {
          if (token === "owner-token") return { issuer, subject: "owner" };
          if (token === "reader-token") return { issuer, subject: "reader" };
          throw new AccessTokenVerificationError("invalid assertion");
        },
      },
    });
    const { handler } = createLedgerFateApi({
      service,
      accessTokenFromRequest: (request) => request.headers.get("x-access") ?? "",
    });

    const account = await call(handler, {
      id: "account",
      kind: "mutation",
      name: "account.create",
      select: [],
      input: {
        householdId: "household-a",
        requestId: "account-1",
        name: "Daily",
        kind: "checking",
        currency: "USD",
      },
    });
    const accountRecord = account.body.results[0]?.data as {
      __typename: string;
      id: string;
      accounts: Array<{ id: string }>;
    };
    assert.equal(account.body.results[0]?.ok, true);
    assert.equal(accountRecord.__typename, "HouseholdLedger");
    assert.equal(accountRecord.id, "ledger:household-a");
    assert.equal(accountRecord.accounts.length, 1);

    const imported = await call(handler, {
      id: "import",
      kind: "mutation",
      name: "ledger.import",
      select: [],
      input: {
        householdId: "household-a",
        requestId: "import-1",
        pairs: [],
        transactions: [
          {
            sourceId: "manual:opening",
            accountId: accountRecord.accounts[0]?.id,
            postedAt: "2028-01-01T00:00:00Z",
            amount: { currency: "USD", minor: "2500" },
            status: "posted",
            classification: "opening-balance",
          },
        ],
      },
    });
    assert.equal((imported.body.results[0]?.data as { sources: unknown[] }).sources.length, 1);

    const statusQuery = {
      id: "account-status",
      kind: "query",
      name: "ledgerAccountStatus",
      select: [],
      args: { householdId: "household-a" },
    };
    const accountStatus = await call(handler, statusQuery);
    assert.deepEqual(accountStatus.body.results[0]?.data, {
      __typename: "HouseholdLedgerAccountStatus",
      id: "ledger-account-status:household-a",
      householdId: "household-a",
      role: "owner",
      accountCount: 1,
    });
    const deniedStatus = await call(handler, statusQuery, "expired-token");
    assert.equal(deniedStatus.body.results[0]?.error?.code, "UNAUTHORIZED");
    const foreignStatus = await call(handler, {
      ...statusQuery,
      args: { householdId: "household-b" },
    });
    assert.equal(foreignStatus.body.results[0]?.error?.code, "FORBIDDEN");

    const reader = await call(
      handler,
      {
        id: "reader",
        kind: "mutation",
        name: "account.create",
        select: [],
        input: {
          householdId: "household-a",
          requestId: "reader",
          name: "No",
          kind: "checking",
          currency: "USD",
        },
      },
      "reader-token",
    );
    assert.equal(reader.body.results[0]?.error?.code, "FORBIDDEN");

    const malformed = await call(handler, {
      id: "malformed",
      kind: "mutation",
      name: "ledger.import",
      select: [],
      input: {
        householdId: "household-a",
        requestId: "bad",
        transactions: [],
        pairs: [],
        actor: { role: "owner" },
      },
    });
    assert.equal(malformed.body.results[0]?.error?.code, "VALIDATION_ERROR");

    const unauthenticated = await call(
      handler,
      {
        id: "expired",
        kind: "query",
        name: "ledger",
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
