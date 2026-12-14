import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import {
  ProviderConnectionsStore,
  PROVIDER_CONNECTIONS_MIGRATION_SQL,
} from "../storage/provider-connections.ts";
import { createProviderConnectionService } from "./provider-connection-service.ts";
import { SimpleFinTransport } from "./simplefin.ts";
import { openProviderSecret } from "./provider-secrets.ts";
const token = Buffer.from("https://bridge.simplefin.org/simplefin/claim/synthetic").toString(
  "base64",
);
const request = { accessToken: "owner", householdId: "h", setupToken: token };
function fixture(
  response: () => Promise<Response>,
  key = randomBytes(32),
  loadKey: () => Uint8Array = () => key,
  claimsEnabled = true,
) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "PRAGMA foreign_keys=ON; CREATE TABLE households (id TEXT PRIMARY KEY); INSERT INTO households VALUES ('h');",
  );
  db.exec(PROVIDER_CONNECTIONS_MIGRATION_SQL);
  const connections = new ProviderConnectionsStore(db);
  let calls = 0;
  const service = createProviderConnectionService({
    verifier: {
      async authenticate(subject) {
        return { issuer: "test", subject };
      },
    },
    memberships: {
      getMembership({ subject, householdId }) {
        return householdId === "h"
          ? { householdId, role: subject === "owner" ? "owner" : "read-only" }
          : null;
      },
    },
    connections: () => connections,
    loadKey,
    claimsEnabled,
    transport: new SimpleFinTransport({
      fetchImpl: async () => {
        calls++;
        assert.equal(connections.listConnections("h")[0].state, "claiming");
        return response();
      },
    }),
  });
  return { db, connections, service, key, calls: () => calls };
}
test("owner readiness preflights encryption without claiming or storing a connection", async () => {
  const f = fixture(async () => new Response("unused"));
  try {
    assert.deepEqual(await f.service.linkingReadiness(request), { ready: true });
    assert.equal(f.calls(), 0);
    assert.deepEqual(f.connections.listConnections("h"), []);
  } finally {
    f.db.close();
  }
});

test("synthetic mode reports why linking is unavailable and blocks claim before side effects", async () => {
  let keyLoads = 0;
  const f = fixture(
    async () => new Response("unused"),
    randomBytes(32),
    () => {
      keyLoads++;
      return randomBytes(32);
    },
    false,
  );
  try {
    assert.deepEqual(await f.service.linkingReadiness(request), {
      ready: false,
      reason: "synthetic-environment",
    });
    await assert.rejects(
      () => f.service.connect({ ...request, setupToken: "not-even-a-valid-token" }),
      /disabled in this synthetic environment/,
    );
    assert.equal(keyLoads, 0);
    assert.equal(f.calls(), 0);
    assert.deepEqual(f.connections.listConnections("h"), []);
  } finally {
    f.db.close();
  }
});

test("readiness redacts missing-key failures and propagates authorization denial", async () => {
  const missing = fixture(
    async () => new Response("unused"),
    randomBytes(32),
    () => {
      throw new Error("private mounted key path");
    },
  );
  try {
    assert.deepEqual(await missing.service.linkingReadiness(request), {
      ready: false,
      reason: "encryption-unavailable",
    });
    assert.equal(missing.calls(), 0);
    assert.deepEqual(missing.connections.listConnections("h"), []);
  } finally {
    missing.db.close();
  }

  const denied = fixture(async () => new Response("unused"));
  try {
    await assert.rejects(
      () => denied.service.linkingReadiness({ ...request, accessToken: "reader" }),
      /owner/,
    );
    assert.equal(denied.calls(), 0);
    assert.deepEqual(denied.connections.listConnections("h"), []);
  } finally {
    denied.db.close();
  }
});

test("list snapshots household scope before asynchronous authorization", async () => {
  const f = fixture(async () => new Response("unused"));
  try {
    const mutableRequest = { accessToken: "owner", householdId: "h" };
    const result = f.service.list(mutableRequest);
    mutableRequest.householdId = "other";
    assert.deepEqual(await result, []);
  } finally {
    f.db.close();
  }
});

test("connect snapshots household and setup token before asynchronous authorization", async () => {
  const f = fixture(
    async () => new Response("https://user:private@bridge.simplefin.org/simplefin"),
  );
  try {
    const mutableRequest = { ...request };
    const result = f.service.connect(mutableRequest);
    mutableRequest.householdId = "other";
    mutableRequest.setupToken = "invalid after request start";
    const connected = await result;
    assert.equal(connected.householdId, "h");
    assert.equal(connected.state, "connected");
    assert.equal(f.calls(), 1);
  } finally {
    f.db.close();
  }
});

test("disconnect snapshots connection id before asynchronous authorization", async () => {
  const f = fixture(
    async () => new Response("https://user:private@bridge.simplefin.org/simplefin"),
  );
  try {
    const connected = await f.service.connect(request);
    const mutableRequest = { ...request, connectionId: connected.connectionId };
    const result = f.service.disconnect(mutableRequest);
    mutableRequest.connectionId = "changed-after-start";
    const disconnected = await result;
    assert.equal(disconnected.connectionId, connected.connectionId);
    assert.equal(disconnected.state, "disconnected");
  } finally {
    f.db.close();
  }
});

test("readiness snapshots household scope before asynchronous authorization", async () => {
  const f = fixture(async () => new Response("unused"));
  try {
    const mutableRequest = { accessToken: "owner", householdId: "h" };
    const result = f.service.linkingReadiness(mutableRequest);
    mutableRequest.householdId = "other";
    assert.deepEqual(await result, { ready: true });
  } finally {
    f.db.close();
  }
});

test("owner claim encrypts before storage and replays never POST twice", async () => {
  const f = fixture(
    async () => new Response("https://user:private@bridge.simplefin.org/simplefin"),
  );
  try {
    const connected = await f.service.connect(request);
    assert.equal(connected.state, "connected");
    const encrypted = f.connections.getCredential("h", connected.connectionId)!;
    assert.ok(!encrypted.includes("private"));
    const decoded = JSON.parse(
      openProviderSecret(
        encrypted,
        {
          householdId: "h",
          connectionId: connected.connectionId,
          provider: "simplefin",
        },
        f.key,
      ),
    );
    assert.equal(decoded.password, "private");
    await assert.rejects(() => f.service.connect(request), /already exists/);
    assert.equal(f.calls(), 1);
    await f.service.disconnect({
      ...request,
      connectionId: connected.connectionId,
    });
    assert.equal(f.connections.getCredential("h", connected.connectionId), null);
    assert.ok(!JSON.stringify(await f.service.list(request)).includes("encrypted"));
  } finally {
    f.db.close();
  }
});
test("denied identities and invalid keys cannot consume setup tokens", async () => {
  const f = fixture(async () => new Response("unused"), Buffer.alloc(31));
  try {
    await assert.rejects(() => f.service.connect({ ...request, accessToken: "reader" }), /owner/);
    await assert.rejects(() => f.service.connect({ ...request, householdId: "other" }), /owner/);
    await assert.rejects(() => f.service.connect(request), /32-byte/);
    assert.equal(f.calls(), 0);
    assert.deepEqual(f.connections.listConnections("h"), []);
  } finally {
    f.db.close();
  }
});
test("uncertain network result requires relink and does not retry the token", async () => {
  const f = fixture(async () => {
    throw new Error("secret provider response");
  });
  try {
    await assert.rejects(() => f.service.connect(request), {
      message:
        "The connection could not be completed. Create a new SimpleFIN setup token to reconnect.",
    });
    assert.equal(f.connections.listConnections("h")[0].state, "relink-required");
    await assert.rejects(() => f.service.connect(request), /already exists/);
    assert.equal(f.calls(), 1);
  } finally {
    f.db.close();
  }
});
