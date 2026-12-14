import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createAlpacaCredentialHandler } from "./investment-market-credentials.ts";
import { createAlpacaCredentialService } from "../server/alpaca-credential-service.ts";

const origin = "https://yacht.example.test";
const identities = {
  owner: { issuer: "https://access.example.test", subject: "owner" },
  reader: { issuer: "https://access.example.test", subject: "reader" },
};

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yc-alpaca-http-"));
  const service = createAlpacaCredentialService({
    verifier: {
      async authenticate(token: string) {
        const identity = identities[token as keyof typeof identities];
        if (!identity) throw new Error("Invalid token");
        return identity;
      },
    },
    storage: {
      getMembership(input) {
        const base = {
          householdId: input.householdId,
          issuer: input.issuer,
          subject: input.subject,
          createdAt: "2026-01-01T00:00:00.000Z",
          createdBy: identities.owner,
        };
        if (input.subject === "owner") return { ...base, role: "owner" as const };
        if (input.subject === "reader") return { ...base, role: "read-only" as const };
        return null;
      },
    },
    filePath: join(directory, "private", "alpaca.json"),
    environment: { YACHT_ENVIRONMENT: "synthetic" },
  });
  const handler = createAlpacaCredentialHandler({
    applicationOrigin: origin,
    householdId: "household-a",
    service,
  });
  return { directory, handler, dispose: () => rmSync(directory, { recursive: true, force: true }) };
}

async function request(
  handler: ReturnType<typeof createAlpacaCredentialHandler>,
  token: string,
  method: "GET" | "POST",
  body?: unknown,
) {
  return handler(
    new Request(`${origin}/api/investments/market-source-credentials`, {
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
      },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    }),
  );
}

test("credential status reveals only configured state and remains owner-only", async () => {
  const f = fixture();
  try {
    const response = await request(f.handler, "owner", "GET");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { configured: false });
    assert.equal((await request(f.handler, "reader", "GET")).status, 403);
  } finally {
    f.dispose();
  }
});

test("credential POST is bounded, same-origin, owner-only, and never echoes values", async () => {
  const f = fixture();
  try {
    const pair = { keyId: "synthetic-key", secretKey: "synthetic-secret" };
    const response = await request(f.handler, "owner", "POST", { credentials: pair });
    assert.equal(response.status, 503);
    const body = await response.text();
    assert.equal(body.includes(pair.keyId), false);
    assert.equal(body.includes(pair.secretKey), false);
    assert.equal((await request(f.handler, "reader", "POST", { credentials: pair })).status, 403);
    const csrf = await f.handler(
      new Request(`${origin}/api/investments/market-source-credentials`, {
        method: "POST",
        headers: {
          "cf-access-jwt-assertion": "owner",
          origin: "https://attacker.example.test",
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
        },
        body: JSON.stringify({ credentials: pair }),
      }),
    );
    assert.equal(csrf.status, 403);
  } finally {
    f.dispose();
  }
});
