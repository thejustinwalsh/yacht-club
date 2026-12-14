#!/usr/bin/env node
import { chmod, mkdir, writeFile } from "node:fs/promises";
import { generateKeyPair } from "node:crypto";
import { exportJWK, SignJWT } from "jose";
import { join } from "node:path";

const [directory, issuer, audience] = process.argv.slice(2);
if (!directory || !issuer?.startsWith("https://") || !audience) {
  throw new Error("Usage: prepare-access-fixtures.mjs <private-directory> <https-issuer> <audience>");
}

await mkdir(directory, { recursive: true, mode: 0o700 });
await chmod(directory, 0o700);

const { privateKey, publicKey } = await new Promise((resolve, reject) => {
  generateKeyPair("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { format: "jwk" },
    privateKeyEncoding: { format: "jwk" },
  }, (error, publicJwk, privateJwk) => error ? reject(error) : resolve({ privateKey: privateJwk, publicKey: publicJwk }));
});

const kid = "yacht-club-ephemeral-test-key";
const publicJwk = { ...publicKey, alg: "RS256", kid, use: "sig" };
const privateJwk = { ...privateKey, alg: "RS256", kid, use: "sig" };
const jwksPath = join(directory, "jwks.json");
const keyPath = join(directory, "private.jwk.json");
await writeFile(jwksPath, JSON.stringify({ keys: [publicJwk] }), { mode: 0o600 });
await writeFile(keyPath, JSON.stringify(privateJwk), { mode: 0o600 });

const sign = async (subject) => new SignJWT({})
  .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
  .setIssuer(issuer)
  .setAudience(audience)
  .setSubject(subject)
  .setIssuedAt()
  .setExpirationTime("5m")
  .sign(await cryptoKey(privateJwk));

async function cryptoKey(jwk) {
  const { importJWK } = await import("jose");
  return importJWK(jwk, "RS256");
}

const ownerToken = await sign("synthetic-owner");
const readOnlyToken = await sign("synthetic-read-only");
const shell = (value) => `'${value.replaceAll("'", "'\\''")}'`;
const environment = [
  `export YACHT_TEST_ACCESS_ISSUER=${shell(issuer)}`,
  `export YACHT_TEST_ACCESS_AUDIENCE=${shell(audience)}`,
  `export YACHT_TEST_OWNER_SUBJECT='synthetic-owner'`,
  `export YACHT_TEST_READ_ONLY_SUBJECT='synthetic-read-only'`,
  `export YACHT_TEST_OWNER_COOKIE=${shell(`CF_Authorization=${ownerToken}`)}`,
  `export YACHT_TEST_READ_ONLY_COOKIE=${shell(`CF_Authorization=${readOnlyToken}`)}`,
].join("\n") + "\n";
await writeFile(join(directory, "browser.env"), environment, { mode: 0o600 });
