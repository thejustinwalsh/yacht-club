import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { openStorage } from "../storage/index.ts";
import { createLedgerService, LedgerAuthorizationError } from "./ledger-service.ts";

const issuer = "https://access.example.test";

function temporaryPath(): { path: string; dispose(): void } {
  const directory = mkdtempSync(join(tmpdir(), "yacht-club-ledger-service-"));
  return {
    path: join(directory, "ledger.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

test("ledger service scopes reads, idempotent account creation, and immutable imports", async () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  try {
    storage.createHousehold({ id: "household-a", name: "A" });
    storage.createHousehold({ id: "household-b", name: "B" });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "owner-a",
      role: "owner",
      actor: { issuer, subject: "owner-a" },
    });
    storage.bootstrapMembership({
      householdId: "household-a",
      issuer,
      subject: "reader-a",
      role: "read-only",
      actor: { issuer, subject: "owner-a" },
    });
    storage.bootstrapMembership({
      householdId: "household-b",
      issuer,
      subject: "owner-b",
      role: "owner",
      actor: { issuer, subject: "owner-b" },
    });
    const service = createLedgerService({
      verifier: {
        async authenticate(token) {
          if (token === "owner-a") return { issuer, subject: "owner-a" };
          if (token === "reader-a") return { issuer, subject: "reader-a" };
          if (token === "owner-b") return { issuer, subject: "owner-b" };
          throw new Error("unverified");
        },
      },
      store: {
        transaction: (work) => storage.transaction(work),
        getMembership: (input) => storage.getMembership(input),
        listAccounts: (householdId) => storage.listAccounts(householdId),
        createAccount: (input) => storage.forHousehold(input.householdId).createAccount(input),
        listLedgerSources: (householdId) => storage.listLedgerSources(householdId),
        listLedgerPairs: (householdId) => storage.listLedgerPairs(householdId),
        importLedger: (input) => storage.importLedger(input),
      },
    });

    const created = await service.createAccount({
      accessToken: "owner-a",
      householdId: "household-a",
      requestId: "account-1",
      name: "Daily",
      kind: "checking",
      currency: "USD",
    });
    assert.equal(created.accounts.length, 1);
    assert.equal(
      created.account.id,
      (
        await service.createAccount({
          accessToken: "owner-a",
          householdId: "household-a",
          requestId: "account-1",
          name: "Daily",
          kind: "checking",
          currency: "USD",
        })
      ).account.id,
    );
    assert.equal(
      storage
        .forHousehold("household-a")
        .listAuditEvents()
        .filter((event) => event.action === "account.created").length,
      1,
    );

    const imported = await service.importLedger({
      accessToken: "owner-a",
      householdId: "household-a",
      requestId: "import-1",
      pairs: [],
      transactions: [
        {
          sourceId: "manual:opening",
          accountId: created.account.id,
          postedAt: "2028-01-01T00:00:00Z",
          amount: { currency: "USD", minor: "2500" },
          status: "posted",
          classification: "opening-balance",
        },
      ],
    });
    assert.equal(imported.sources.length, 1);
    assert.equal(imported.importResult.replayed, false);
    assert.equal(
      (
        await service.importLedger({
          accessToken: "owner-a",
          householdId: "household-a",
          requestId: "import-1",
          pairs: [],
          transactions: [
            {
              sourceId: "manual:opening",
              accountId: created.account.id,
              postedAt: "2028-01-01T00:00:00Z",
              amount: { currency: "USD", minor: "2500" },
              status: "posted",
              classification: "opening-balance",
            },
          ],
        })
      ).importResult.replayed,
      true,
    );

    await assert.rejects(
      service.createAccount({
        accessToken: "reader-a",
        householdId: "household-a",
        requestId: "reader",
        name: "No",
        kind: "checking",
        currency: "USD",
      }),
      LedgerAuthorizationError,
    );
    await assert.rejects(
      service.getLedger({ accessToken: "owner-a", householdId: "household-b" }),
      LedgerAuthorizationError,
    );
  } finally {
    storage.close();
    temporary.dispose();
  }
});

test("ledger service fails closed for an unknown persisted role", async () => {
  const service = createLedgerService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: {
      transaction: (work) => work(),
      getMembership: () => ({ householdId: "household-a", role: "administrator" as never }),
      listAccounts: () => [],
      createAccount: () => {
        throw new Error("must not create");
      },
      listLedgerSources: () => [],
      listLedgerPairs: () => [],
      importLedger: () => {
        throw new Error("must not import");
      },
    },
  });
  await assert.rejects(
    service.getLedger({ accessToken: "unused", householdId: "household-a" }),
    LedgerAuthorizationError,
  );
});

test("ledger writes snapshot mutable inputs and recheck membership inside the write transaction", async () => {
  let role: "owner" | "read-only" = "owner";
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  const created: unknown[] = [];
  const imported: unknown[] = [];
  const store = {
    transaction<T>(work: () => T): T {
      if (role === "read-only") throw new LedgerAuthorizationError("downgraded");
      return work();
    },
    getMembership: () => ({ householdId: "household-a", role }),
    listAccounts: () => [],
    createAccount: (input: unknown) => {
      created.push(input);
      return {
        id: "account-1",
        householdId: "household-a",
        name: "Checking",
        kind: "checking",
        currency: "USD",
      } as never;
    },
    listLedgerSources: () => [],
    listLedgerPairs: () => [],
    importLedger: (input: unknown) => {
      imported.push(input);
      return { created: [], updated: [], duplicates: [], pairs: [], replayed: false } as never;
    },
  };
  const service = createLedgerService({
    verifier: {
      async authenticate() {
        await waiting;
        return { issuer, subject: "owner-a" };
      },
    },
    store,
  });
  const mutable = {
    accessToken: "owner-token",
    householdId: "household-a",
    requestId: "request-1",
    name: "Checking",
    kind: "checking",
    currency: "USD",
  };
  const pending = service.createAccount(mutable);
  mutable.householdId = "household-b";
  mutable.name = "Forged";
  release();
  const result = await pending;
  assert.equal(result.account.name, "Checking");
  assert.equal((created[0] as { householdId: string }).householdId, "household-a");

  role = "owner";
  let revokeDuringTransaction = false;
  const guardedStore = {
    ...store,
    transaction<T>(work: () => T): T {
      if (revokeDuringTransaction) role = "read-only";
      return work();
    },
  };
  const guardedService = createLedgerService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "owner-a" };
      },
    },
    store: guardedStore,
  });
  revokeDuringTransaction = true;
  await assert.rejects(
    guardedService.importLedger({
      accessToken: "owner-token",
      householdId: "household-a",
      requestId: "import-1",
      transactions: [],
      pairs: [],
    }),
    LedgerAuthorizationError,
  );
  assert.equal(imported.length, 0);
});

test("observed balance reads retain request scope and recheck access after asynchronous ledger reads", async () => {
  let revoked = false;
  let revokeDuringRead = false;
  const readScopes: string[] = [];
  const service = createLedgerService({
    verifier: {
      async authenticate() {
        return { issuer, subject: "reader" };
      },
    },
    store: {
      transaction: (work) => work(),
      getMembership: () => (revoked ? null : { householdId: "household-a", role: "read-only" }),
      async listAccounts(householdId) {
        readScopes.push(householdId);
        if (revokeDuringRead) revoked = true;
        return [];
      },
      listLedgerSources: () => [],
      listLedgerPairs: () => [],
      getProviderAccountBalances(householdId) {
        readScopes.push(householdId);
        return { evaluatedAt: "2026-10-01T00:00:00.000Z", accounts: [] };
      },
      createAccount() {
        throw new Error("Unexpected write");
      },
      importLedger() {
        throw new Error("Unexpected write");
      },
    },
  });
  const request = { accessToken: "reader", householdId: "household-a" };
  const pending = service.getLedger(request);
  request.householdId = "household-b";
  const result = await pending;
  assert.equal(result.householdId, "household-a");
  assert.equal(result.role, "read-only");
  assert.ok(result.balances);
  assert.deepEqual(readScopes, ["household-a", "household-a"]);
  revokeDuringRead = true;
  await assert.rejects(
    service.getLedger({ accessToken: "reader", householdId: "household-a" }),
    LedgerAuthorizationError,
  );
  assert.equal(readScopes.length, 3, "balance projection must not run after revocation");
});
