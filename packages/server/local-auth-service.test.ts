import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { importJWK, jwtVerify, type JWK } from "jose";
import { test } from "node:test";
import { createLocalAuthService } from "./local-auth-service.ts";

test("local passkey sessions use the configured Access issuer, audience, and owner subject", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-local-auth-jwt-"));
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const signingJwk = { ...pair.privateKey.export({ format: "jwk" }), kid: "test-local-key" } as JWK;
  const service = createLocalAuthService({
    databasePath: join(directory, "auth.sqlite"),
    origin: "https://yacht-club.localhost",
    audience: "yacht-club-local-test-audience",
    subject: "explicit-owner-uuid",
    bootstrapCapability: randomBytes(32).toString("base64url"),
    signingJwk,
  });
  try {
    const jwks = service.publicJwks();
    assert.equal(jwks.keys.length, 1);
    assert.equal("d" in jwks.keys[0]!, false);
    const publicKey = await importJWK(jwks.keys[0]!, "RS256");
    const token = await service.issueAccessToken();
    const verified = await jwtVerify(token, publicKey, {
      issuer: "https://yacht-club.localhost",
      audience: "yacht-club-local-test-audience",
      subject: "explicit-owner-uuid",
    });
    assert.equal(verified.payload.sub, "explicit-owner-uuid");
    await assert.rejects(jwtVerify(token, publicKey, { audience: "another-audience" }));
    await assert.rejects(service.issueAccessToken("unregistered-subject"), /not registered/);
    const credentials = new DatabaseSync(join(directory, "auth.sqlite"));
    try {
      credentials
        .prepare(
          `INSERT INTO local_passkey_credentials
            (credential_id, public_key, counter, transports, created_at, principal_subject)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(
          "member-credential",
          Buffer.from("public-key"),
          0,
          "[]",
          Date.now(),
          "verified-member-subject",
        );
    } finally {
      credentials.close();
    }
    const memberToken = await service.issueAccessToken("verified-member-subject");
    const memberAssertion = await jwtVerify(memberToken, publicKey, {
      issuer: "https://yacht-club.localhost",
      audience: "yacht-club-local-test-audience",
    });
    assert.equal(memberAssertion.payload.sub, "verified-member-subject");
  } finally {
    service.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("local auth refuses non-local origins and incomplete signing keys", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-local-auth-reject-"));
  const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const signingJwk = { ...pair.privateKey.export({ format: "jwk" }), kid: "test-local-key" } as JWK;
  const base = {
    databasePath: join(directory, "auth.sqlite"),
    audience: "test-audience",
    subject: "explicit-owner-uuid",
    bootstrapCapability: randomBytes(32).toString("base64url"),
    signingJwk,
  };
  try {
    assert.throws(
      () => createLocalAuthService({ ...base, origin: "https://example.test" }),
      /localhost origin/,
    );
    const { d: _privatePart, ...publicOnly } = signingJwk;
    assert.throws(
      () =>
        createLocalAuthService({
          ...base,
          origin: "https://yacht-club.localhost",
          signingJwk: publicOnly,
        }),
      /incomplete/,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
