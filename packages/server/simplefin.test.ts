import assert from "node:assert/strict";
import test from "node:test";
import {
  SimpleFinError,
  SimpleFinTransport,
  validateSetupToken,
} from "./simplefin.ts";

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json" },
  });
const token = Buffer.from(
  "https://bridge.simplefin.org/simplefin/claim/abc",
).toString("base64");
const access = "https://user:pass@bridge.simplefin.org/simplefin";

test("validates setup token origins and never sends credentials in claim", async () => {
  assert.throws(
    () => validateSetupToken("http://bridge.simplefin.org/x"),
    SimpleFinError,
  );
  assert.throws(
    () => validateSetupToken("https://evil.example/x"),
    SimpleFinError,
  );
  let request: RequestInfo | URL | undefined;
  const transport = new SimpleFinTransport({
    fetchImpl: async (input, init) => {
      request = input;
      assert.equal(init?.method, "POST");
      assert.equal(init?.redirect, "error");
      return new Response(access);
    },
  });
  const credential = await transport.claimSetupToken(token);
  assert.equal(
    String(request),
    "https://bridge.simplefin.org/simplefin/claim/abc",
  );
  assert.deepEqual(credential, {
    origin: "https://bridge.simplefin.org",
    user: "user",
    password: "pass",
    accessPath: "/simplefin",
  });
});

test("fetches and normalizes accounts with exact amounts and retained errors", async () => {
  let init: RequestInit | undefined;
  const transport = new SimpleFinTransport({
    fetchImpl: async (_url, options) => {
      assert.equal(
        String(_url),
        "https://bridge.simplefin.org/simplefin/accounts?version=2&start-date=1700000000&end-date=1700001000",
      );
      init = options;
      return json({
        errlist: [{ code: "partial", msg: "one institution unavailable" }],
        accounts: [
          {
            id: "a1",
            conn_id: "c1",
            name: "Checking",
            currency: "USD",
            balance: "100.0100",
            "balance-date": 1700000000,
            "available-balance": "99.99",
            transactions: [
              {
                id: "t1",
                amount: "-0.0100",
                description: "coffee",
                posted: 1700000000,
              },
            ],
          },
        ],
      });
    },
  });
  const result = await transport.fetchAccounts(
    {
      origin: "https://bridge.simplefin.org",
      user: "u",
      password: "p",
      accessPath: "/simplefin",
    },
    { startDate: 1700000000, endDate: 1700001000 },
  );
  assert.equal(result.accounts[0]?.connectionId, "c1");
  assert.equal(result.accounts[0]?.balance, "100.0100");
  assert.equal(result.accounts[0]?.transactions[0]?.amount, "-0.0100");
  assert.equal(result.errors.length, 1);
  assert.match(
    String(new Headers(init?.headers).get("authorization")),
    /^Basic /,
  );
});

test("rejects embedded credential URLs, redirects, malformed payloads, and oversized responses", async () => {
  const transport = new SimpleFinTransport({
    fetchImpl: async () =>
      new Response("{}", {
        status: 302,
        headers: { location: "https://evil.example" },
      }),
  });
  await assert.rejects(() => transport.claimSetupToken(token), SimpleFinError);
  await assert.rejects(
    () =>
      transport.fetchAccounts(
        {
          origin: "https://bridge.simplefin.org",
          user: "u",
          password: "p",
          accessPath: "https://user:p@evil.example/x",
        },
        { startDate: 1700000000, endDate: 1700001000 },
      ),
    SimpleFinError,
  );
  const bad = new SimpleFinTransport({
    fetchImpl: async () =>
      json({
        accounts: [
          { id: "x", conn_id: "c1", name: "x", currency: "USD", balance: 1 },
        ],
      }),
  });
  await assert.rejects(
    () =>
      bad.fetchAccounts(
        {
          origin: "https://bridge.simplefin.org",
          user: "u",
          password: "p",
          accessPath: "/simplefin",
        },
        { startDate: 1700000000, endDate: 1700001000 },
      ),
    /balance/,
  );
});

test("invalid stored credentials and windows never reach the network", async () => {
  let requests = 0;
  const transport = new SimpleFinTransport({
    fetchImpl: async () => {
      requests++;
      return json({ accounts: [] });
    },
  });
  const good = {
    origin: "https://bridge.simplefin.org",
    user: "u",
    password: "p",
    accessPath: "/simplefin",
  };
  const window = { startDate: 1700000000, endDate: 1700001000 };
  for (const patch of [
    { origin: "https://bridge.simplefin.org:8443" },
    { origin: "https://bridge.simplefin.org/path" },
    { origin: "garbage" },
    { accessPath: "/other" },
    { user: "u:attacker" },
    { password: "p\n" },
  ]) {
    await assert.rejects(
      () => transport.fetchAccounts({ ...good, ...patch }, window),
      SimpleFinError,
    );
  }
  await assert.rejects(
    () =>
      transport.fetchAccounts(good, { startDate: 0, endDate: 90 * 86400 + 1 }),
    SimpleFinError,
  );
  assert.equal(requests, 0);
});

test("bounds chunked claim responses and rejects ambiguous Basic-auth usernames", async () => {
  let cancelled = false;
  const transport = new SimpleFinTransport({
    fetchImpl: async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(4097));
          },
          cancel() {
            cancelled = true;
          },
        }),
      ),
  });
  await assert.rejects(() => transport.claimSetupToken(token), /too large/);
  assert.equal(cancelled, true);
  const malformed = new SimpleFinTransport({
    fetchImpl: async () =>
      new Response("https://u%3Aevil:p@bridge.simplefin.org/simplefin"),
  });
  await assert.rejects(() => malformed.claimSetupToken(token), SimpleFinError);
});

test("malformed or legacy error status cannot appear to be a complete v2 snapshot", async () => {
  for (const status of [
    { errlist: {} },
    { connections: "invalid" },
    { errors: ["synthetic provider error"] },
  ]) {
    const transport = new SimpleFinTransport({
      fetchImpl: async () => Response.json({ accounts: [], ...status }),
    });
    await assert.rejects(
      () =>
        transport.fetchAccounts(
          {
            origin: "https://bridge.simplefin.org",
            user: "u",
            password: "p",
            accessPath: "/simplefin",
          },
          { startDate: 0, endDate: 1 },
        ),
      SimpleFinError,
    );
  }
});
