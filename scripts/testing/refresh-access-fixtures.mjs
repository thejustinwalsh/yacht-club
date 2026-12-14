#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { importJWK, SignJWT } from "jose";
import { join } from "node:path";

const [directory, issuer, audience] = process.argv.slice(2);
if (!directory || !issuer?.startsWith("https://") || !audience) {
  throw new Error(
    "Usage: refresh-access-fixtures.mjs <private-directory> <https-issuer> <audience>",
  );
}

const privateJwk = JSON.parse(await readFile(join(directory, "private.jwk.json"), "utf8"));
const key = await importJWK(privateJwk, "RS256");
const kid = typeof privateJwk.kid === "string" ? privateJwk.kid : "yacht-club-ephemeral-test-key";
const sign = (subject) =>
  new SignJWT({})
    .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject(subject)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);

const ownerToken = await sign("synthetic-owner");
const readOnlyToken = await sign("synthetic-read-only");
const shell = (value) => `'${value.replaceAll("'", "'\\''")}'`;
// Refresh assertions without dropping the launcher's CA or enrollment metadata.
const preserved = (await readFile(join(directory, "browser.env"), "utf8"))
  .split("\n")
  .filter((line) => /^export (NODE_EXTRA_CA_CERTS|YACHT_TEST_ENROLLMENT_CODE_FILE)=/.test(line));
await writeFile(
  join(directory, "browser.env"),
  [
    ...preserved,
    `export YACHT_TEST_ACCESS_ISSUER=${shell(issuer)}`,
    `export YACHT_TEST_ACCESS_AUDIENCE=${shell(audience)}`,
    "export YACHT_TEST_OWNER_SUBJECT='synthetic-owner'",
    "export YACHT_TEST_READ_ONLY_SUBJECT='synthetic-read-only'",
    `export YACHT_TEST_OWNER_COOKIE=${shell(`CF_Authorization=${ownerToken}`)}`,
    `export YACHT_TEST_READ_ONLY_COOKIE=${shell(`CF_Authorization=${readOnlyToken}`)}`,
  ].join("\n") + "\n",
  { mode: 0o600 },
);
