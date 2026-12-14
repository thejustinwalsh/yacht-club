import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JWK } from "jose";
import { test } from "node:test";
import { createLocalAuthService } from "../server/local-auth-service.ts";
import { createLocalAuthHandler } from "./local-auth.ts";

const origin = "https://yacht-club.localhost";

function post(path: string, body: unknown, requestOrigin = origin, cookie = "") {
  return new Request(`${origin}/__local/auth/${path}`, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
}

test("bootstrap handler enforces same-origin and the one-use initial credential path", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-local-auth-http-"));
  const bootstrap = randomBytes(32).toString("base64url");
  const signingJwk = {
    ...generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ format: "jwk" }),
    kid: "http-local-test",
  } as JWK;
  const service = createLocalAuthService({
    databasePath: join(directory, "auth.sqlite"),
    origin,
    audience: "synthetic-local-test",
    subject: "explicit-test-owner",
    bootstrapCapability: bootstrap,
    signingJwk,
  });
  const handler = createLocalAuthHandler({
    origin,
    service,
    verifier: {
      async authenticate() {
        throw new Error("No session expected.");
      },
    },
  });
  try {
    const status = await handler.handle(new Request(`${origin}/__local/auth/status`));
    assert.equal(status.status, 200);
    assert.equal((await status.json()).bootstrapAvailable, true);
    assert.match(status.headers.get("cache-control") ?? "", /no-store/);

    const blocked = await handler.handle(
      post("bootstrap/unlock", { capability: bootstrap }, "https://attacker.localhost"),
    );
    assert.equal(blocked.status, 403);
    assert.equal(service.passkeys.hasBootstrapCapability(), true);

    const unlocked = await handler.handle(post("bootstrap/unlock", { capability: bootstrap }));
    assert.equal(unlocked.status, 200);
    const enrollmentCookie = unlocked.headers.get("set-cookie")?.split(";")[0];
    assert.match(enrollmentCookie ?? "", /^__Host-yc-local-enrollment=/);
    assert.match(unlocked.headers.get("set-cookie") ?? "", /HttpOnly/);

    const retry = await handler.handle(post("bootstrap/unlock", { capability: bootstrap }));
    assert.equal(retry.status, 200);
    assert.equal(service.passkeys.hasBootstrapCapability(), true);
    const options = await handler.handle(post("register/options", {}, origin, enrollmentCookie));
    assert.equal(options.status, 200);
    assert.equal(typeof (await options.json()).options.challenge, "string");
  } finally {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
