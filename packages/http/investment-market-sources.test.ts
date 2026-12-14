import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createInvestmentMarketHandler } from "./investment-market-sources.ts";
import { createInvestmentMarketService } from "../server/investment-market-service.ts";
import { openStorage } from "../storage/index.ts";

const origin = "https://yacht.example.test";
const householdId = "market-http-household";
const asOf = "2026-01-02T12:00:00.000Z";
const identities = {
  owner: { issuer: "https://access.example.test", subject: "owner" },
  reader: { issuer: "https://access.example.test", subject: "reader" },
  editor: { issuer: "https://access.example.test", subject: "editor" },
  outsider: { issuer: "https://access.example.test", subject: "outsider" },
};

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yc-market-http-"));
  const storage = openStorage({ path: join(directory, "app.sqlite") });
  storage.createHousehold({ id: householdId, name: "Synthetic market HTTP" });
  storage.createHousehold({ id: "other-market-household", name: "Synthetic other market" });
  for (const [key, identity] of Object.entries(identities)) {
    if (key === "outsider") continue;
    storage.bootstrapMembership({
      householdId,
      ...identity,
      role: key === "owner" ? "owner" : key === "reader" ? "read-only" : "editor",
      actor: identities.owner,
    });
  }
  storage.saveInvestmentLot({
    householdId,
    actor: identities.owner,
    requestId: "btc-lot-request",
    lot: {
      id: "btc-lot",
      assetId: "BTC",
      acquiredOn: "2025-01-01",
      quantity: { atoms: "1000", scale: 3 },
      costBasis: { currency: "USD", minor: "5000000" },
    },
  });
  storage.saveInvestmentLot({
    householdId: "other-market-household",
    actor: identities.owner,
    requestId: "other-btc-lot-request",
    lot: {
      id: "other-btc-lot",
      assetId: "BTC",
      acquiredOn: "2025-01-01",
      quantity: { atoms: "1000", scale: 3 },
      costBasis: { currency: "USD", minor: "5000000" },
    },
  });
  storage.investmentMarketMappings().save({
    householdId: "other-market-household",
    assetId: "BTC",
    sourceId: "btc-usd-public-v1",
    currency: "USD",
    enabled: true,
    expectedRevision: 0,
    requestId: "other-btc-map-request",
    actor: identities.owner,
  });
  const verifier = {
    async authenticate(token: string) {
      const identity = identities[token as keyof typeof identities];
      if (!identity) throw new Error("Invalid token");
      return identity;
    },
  };
  const handler = createInvestmentMarketHandler({
    applicationOrigin: origin,
    householdId,
    service: createInvestmentMarketService({ verifier, storage, now: () => Date.parse(asOf) }),
  });
  return {
    storage,
    directory,
    handler,
    dispose() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

async function request(
  handler: ReturnType<typeof createInvestmentMarketHandler>,
  token: string,
  method: "GET" | "POST",
  body?: unknown,
  headers: Record<string, string> = {},
  query = "",
) {
  return handler(
    new Request(`https://yacht.example.test/api/investment-market-sources${query}`, {
      method,
      headers: {
        "cf-access-jwt-assertion": token,
        ...(method === "POST"
          ? {
              origin,
              "sec-fetch-site": "same-origin",
              "content-type": "application/json",
            }
          : {}),
        ...headers,
      },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    }),
  );
}

const validMapping = {
  assetId: "BTC",
  sourceId: "btc-usd-public-v1",
  currency: "USD",
  enabled: true,
  expectedRevision: 0,
  requestId: "btc-map-request",
};

test("market source GET is household-scoped and owner POST persists through SQLite", async () => {
  const f = fixture();
  try {
    const ownerRead = await request(f.handler, "owner", "GET");
    assert.equal(ownerRead.status, 200);
    assert.equal(ownerRead.headers.get("cache-control"), "no-store");
    const ownerPayload = (await ownerRead.json()) as {
      role: string;
      mappings: unknown[];
      sources: unknown[];
    };
    assert.equal(ownerPayload.role, "owner");
    assert.deepEqual(ownerPayload.mappings, []);
    assert.equal("history" in ownerPayload, false);
    assert.equal("collectionStatus" in ownerPayload, false);
    assert.equal(ownerPayload.sources.length, 2);

    const readerRead = await request(f.handler, "reader", "GET");
    assert.equal(readerRead.status, 200);
    const readerPayload = (await readerRead.json()) as { role: string; mappings: unknown[] };
    assert.equal(readerPayload.role, "read-only");
    assert.deepEqual(readerPayload.mappings, []);
    assert.equal((await request(f.handler, "outsider", "GET")).status, 403);

    const saved = await request(f.handler, "owner", "POST", validMapping);
    assert.equal(saved.status, 200);
    const savedBody = (await saved.json()) as {
      mapping: { assetId: string; revision: number; enabled: boolean };
      replayed: boolean;
    };
    assert.equal(savedBody.mapping.assetId, "BTC");
    assert.equal(savedBody.mapping.revision, 1);
    assert.equal(savedBody.mapping.enabled, true);
    assert.equal(savedBody.replayed, false);
    assert.equal(f.storage.investmentMarketMappings().get(householdId, "BTC")?.revision, 1);
    const refreshed = await request(f.handler, "owner", "GET");
    const refreshedBody = (await refreshed.json()) as { mappings: { assetId: string }[] };
    assert.deepEqual(
      refreshedBody.mappings.map(({ assetId }) => assetId),
      ["BTC"],
    );
    const pending = await request(f.handler, "owner", "GET", undefined, {}, "?assetId=BTC");
    const pendingPayload: unknown = await pending.json();
    assert.ok(
      typeof pendingPayload === "object" &&
        pendingPayload !== null &&
        "collectionStatus" in pendingPayload,
    );
    assert.equal(pendingPayload.collectionStatus, null);

    const replay = await request(f.handler, "owner", "POST", validMapping);
    assert.equal(replay.status, 200);
    assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
    assert.equal(f.storage.investmentMarketMappings().list(householdId).length, 1);
  } finally {
    f.dispose();
  }
});

test("reader/editor, CSRF, outsider and caller authority fields cannot mutate mappings", async () => {
  const f = fixture();
  try {
    for (const token of ["reader", "editor", "outsider"]) {
      const denied = await request(f.handler, token, "POST", validMapping);
      assert.equal(denied.status, 403, token);
    }
    const csrf = await request(f.handler, "owner", "POST", validMapping, {
      origin: "https://attacker.example.test",
    });
    assert.equal(csrf.status, 403);

    for (const extra of [
      { actor: identities.owner },
      { householdId: "another-household" },
      { role: "owner" },
    ]) {
      const rejected = await request(f.handler, "owner", "POST", {
        ...validMapping,
        ...extra,
        requestId: `invalid-${Object.keys(extra)[0]}`,
      });
      assert.equal(rejected.status, 400);
    }
    assert.deepEqual(f.storage.investmentMarketMappings().list(householdId), []);
    assert.equal(
      f.storage
        .forHousehold(householdId)
        .listAuditEvents()
        .filter((event) => event.action === "investment-market-mapping.saved").length,
      0,
    );
  } finally {
    f.dispose();
  }
});

test("bounded history is household-authorized and contains only saved Alpaca observations", async () => {
  const f = fixture();
  try {
    f.storage.saveInvestmentLot({
      householdId,
      actor: identities.owner,
      requestId: "vti-lot-request",
      lot: {
        id: "vti-lot",
        assetId: "VTI",
        acquiredOn: "2025-01-01",
        quantity: { atoms: "1000", scale: 3 },
        costBasis: { currency: "USD", minor: "5000000" },
      },
    });
    f.storage.investmentMarketMappings().save({
      householdId,
      assetId: "VTI",
      sourceId: "alpaca-iex-v1",
      symbol: "VTI",
      currency: "USD",
      enabled: true,
      expectedRevision: 0,
      requestId: "vti-history-map",
      actor: identities.owner,
    });
    const observedAt = "2026-01-02T11:59:00.000Z";
    const quote = {
      assetId: "VTI",
      unitPrice: { currency: "USD", minorAtoms: "32145", scale: 2 },
      observedAt,
      source: "Alpaca IEX",
      delayed: true,
    };
    const stored = f.storage.commitInvestmentMarketQuote({
      householdId,
      assetId: "VTI",
      mappingRevision: 1,
      sourceId: "alpaca-iex-v1",
      quote,
      receivedAt: asOf,
    });
    assert.ok(stored);
    assert.equal(
      f.storage.investmentMarketMappings().recordCollectionOutcome({
        householdId,
        assetId: "VTI",
        mappingRevision: 1,
        outcome: "succeeded",
        attemptedAt: asOf,
      }),
      true,
    );

    const ordinary = await request(f.handler, "owner", "GET");
    assert.equal(ordinary.status, 200);
    assert.equal("history" in ((await ordinary.json()) as Record<string, unknown>), false);

    const response = await request(f.handler, "reader", "GET", undefined, {}, "?assetId=VTI");
    assert.equal(response.status, 200);
    const payload = (await response.json()) as {
      history: {
        assetId: string;
        sourceId: string;
        symbol: string;
        currency: string;
        mappingRevision: number;
        enabled: boolean;
        asOf: string;
        maxAgeSeconds: number;
        observations: { id: string; quote: typeof quote; receivedAt: string }[];
      };
      collectionStatus: {
        assetId: string;
        mappingRevision: number;
        outcome: string;
        attemptedAt: string;
        lastSucceededAt: string | null;
      };
    };
    assert.equal(payload.history.assetId, "VTI");
    assert.equal(payload.history.sourceId, "alpaca-iex-v1");
    assert.equal(payload.history.symbol, "VTI");
    assert.equal(payload.history.currency, "USD");
    assert.equal(payload.history.mappingRevision, 1);
    assert.equal(payload.history.enabled, true);
    assert.equal(payload.history.asOf, asOf);
    assert.equal(payload.history.maxAgeSeconds, 3600);
    assert.deepEqual(payload.history.observations, [{ id: stored.id, quote, receivedAt: asOf }]);
    assert.deepEqual(payload.collectionStatus, {
      assetId: "VTI",
      mappingRevision: 1,
      outcome: "succeeded",
      attemptedAt: asOf,
      lastSucceededAt: asOf,
    });
    assert.equal(JSON.stringify(payload).includes("secret"), false);
    assert.equal(
      (await request(f.handler, "outsider", "GET", undefined, {}, "?assetId=VTI")).status,
      403,
    );
    assert.equal(
      (await request(f.handler, "owner", "GET", undefined, {}, "?assetId=bad%20id")).status,
      400,
    );
    assert.equal(
      (await request(f.handler, "owner", "GET", undefined, {}, "?assetId=VTI&assetId=BTC")).status,
      400,
    );
    const absent = await request(
      f.handler,
      "owner",
      "GET",
      undefined,
      {},
      "?assetId=DOES-NOT-EXIST",
    );
    const absentPayload = (await absent.json()) as {
      history: unknown;
      collectionStatus: unknown;
    };
    assert.equal(absentPayload.history, null);
    assert.equal(absentPayload.collectionStatus, null);
  } finally {
    f.dispose();
  }
});
