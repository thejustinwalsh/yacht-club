import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createDevPasskeyService, DevPasskeyError } from "./dev-passkeys.ts";

function workspace() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-dev-passkey-"));
  return {
    path: join(directory, "passkeys.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}
function clientData(challenge: string) {
  return Buffer.from(
    JSON.stringify({
      type: "webauthn.create",
      challenge,
      origin: "https://yacht-club.localhost",
    }),
  ).toString("base64url");
}

test("challenge binding is single-use and browser-bound before WebAuthn verification", async () => {
  const fixture = workspace();
  const service = createDevPasskeyService({
    databasePath: fixture.path,
    origin: "https://yacht-club.localhost",
    rpID: "yacht-club.localhost",
  });
  try {
    const options = (await service.beginRegistration({
      browserBinding: "binding-a",
    })) as { challenge: string };
    const response = {
      response: { clientDataJSON: clientData(options.challenge) },
    } as never;
    await assert.rejects(
      () =>
        service.finishRegistration({ browserBinding: "binding-b", response }),
      DevPasskeyError,
    );
    await assert.rejects(
      () =>
        service.finishRegistration({ browserBinding: "binding-a", response }),
      DevPasskeyError,
    );
  } finally {
    service.close();
    fixture.dispose();
  }
});

test("expired challenges and missing authentication credentials fail closed", async () => {
  const fixture = workspace();
  const service = createDevPasskeyService({
    databasePath: fixture.path,
    origin: "https://yacht-club.localhost",
    rpID: "yacht-club.localhost",
  });
  try {
    const options = (await service.beginRegistration({
      browserBinding: "binding-a",
    })) as { challenge: string };
    const database = new DatabaseSync(fixture.path);
    database.prepare("UPDATE dev_passkey_challenges SET expires_at = 0").run();
    database.close();
    const response = {
      response: { clientDataJSON: clientData(options.challenge) },
    } as never;
    await assert.rejects(
      () =>
        service.finishRegistration({ browserBinding: "binding-a", response }),
      /invalid or expired/,
    );
    await assert.rejects(
      () => service.beginAuthentication({ browserBinding: "binding-a" }),
      /Register a local passkey first/,
    );
  } finally {
    service.close();
    fixture.dispose();
  }
});
