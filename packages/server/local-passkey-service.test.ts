import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createLocalPasskeyService, LocalPasskeyError } from "./local-passkey-service.ts";

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-local-auth-"));
  return {
    databasePath: join(directory, "auth.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

test("first registration requires one-use bootstrap unlock and survives restart", async () => {
  const files = fixture();
  const bootstrap = randomBytes(32).toString("base64url");
  const options = {
    databasePath: files.databasePath,
    origin: "https://yacht-club.localhost",
    rpID: "yacht-club.localhost",
    subject: "owner-7ca1b20f",
    rpName: "Yacht Club",
    bootstrapCapability: bootstrap,
  } as const;
  let service = createLocalPasskeyService(options);
  try {
    assert.equal(service.hasCredentials(), false);
    assert.equal(service.hasBootstrapCapability(), true);
    await assert.rejects(
      service.beginRegistration({ browserBinding: "browser-a" }),
      LocalPasskeyError,
    );

    const enrollment = service.unlockBootstrap(bootstrap);
    assert.equal(service.hasBootstrapCapability(), true);
    assert.equal(service.hasEnrollmentCapability(enrollment), true);
    service.close();

    service = createLocalPasskeyService(options);
    assert.equal(service.hasBootstrapCapability(), true);
    const database = new DatabaseSync(files.databasePath);
    database.prepare("UPDATE local_passkey_enrollments SET expires_at=0").run();
    database.close();
    assert.equal(service.hasEnrollmentCapability(enrollment), false);
    const retryEnrollment = service.unlockBootstrap(bootstrap);
    assert.equal(service.hasBootstrapCapability(), true);
    assert.equal(service.hasEnrollmentCapability(retryEnrollment), true);
    const registration = (await service.beginRegistration({
      browserBinding: "browser-a",
      enrollmentCapability: retryEnrollment,
    })) as { challenge: string };
    assert.equal(typeof registration.challenge, "string");
    assert.ok(registration.challenge.length > 20);
    await assert.rejects(
      service.beginRegistration({
        browserBinding: "browser-b",
        enrollmentCapability: enrollment,
      }),
      LocalPasskeyError,
    );

    const winner = new DatabaseSync(files.databasePath);
    winner
      .prepare(
        `INSERT INTO local_passkey_credentials
          (credential_id, public_key, counter, transports, created_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run("winning-credential", Buffer.from("public-key"), 0, "[]", Date.now());
    winner.close();
    assert.equal(service.hasCredentials(), true);
    assert.equal(service.hasBootstrapCapability(), false);
    assert.equal(service.hasEnrollmentCapability(retryEnrollment), false);
    await assert.rejects(
      service.beginRegistration({
        browserBinding: "browser-c",
        enrollmentCapability: retryEnrollment,
      }),
      LocalPasskeyError,
    );
    assert.throws(() => service.unlockBootstrap(bootstrap), LocalPasskeyError);
  } finally {
    service.close();
    files.dispose();
  }
});

test("legacy credentials are assigned the existing bootstrap subject on upgrade", () => {
  const files = fixture();
  const database = new DatabaseSync(files.databasePath);
  database.exec(`CREATE TABLE local_passkey_credentials (
    credential_id TEXT PRIMARY KEY, public_key BLOB NOT NULL, counter INTEGER NOT NULL,
    transports TEXT NOT NULL, created_at INTEGER NOT NULL
  )`);
  database
    .prepare("INSERT INTO local_passkey_credentials VALUES (?, ?, ?, ?, ?)")
    .run("legacy-credential", Buffer.from("public-key"), 0, "[]", Date.now());
  database.close();
  const service = createLocalPasskeyService({
    databasePath: files.databasePath,
    origin: "https://yacht-club.localhost",
    rpID: "yacht-club.localhost",
    subject: "existing-owner-subject",
    rpName: "Yacht Club",
  });
  try {
    assert.equal(service.hasSubject("existing-owner-subject"), true);
    const upgraded = new DatabaseSync(files.databasePath);
    try {
      assert.equal(
        upgraded
          .prepare("SELECT principal_subject FROM local_passkey_credentials WHERE credential_id=?")
          .get("legacy-credential")?.principal_subject,
        "existing-owner-subject",
      );
    } finally {
      upgraded.close();
    }
  } finally {
    service.close();
    files.dispose();
  }
});

test("invite enrollment stores a random principal and hashes capability and browser-bound challenge", async () => {
  const files = fixture();
  const invitationToken = randomBytes(32).toString("base64url");
  const service = createLocalPasskeyService({
    databasePath: files.databasePath,
    origin: "https://yacht-club.localhost",
    rpID: "yacht-club.localhost",
    subject: "owner-subject",
    rpName: "Yacht Club",
  });
  try {
    let validations = 0;
    const validateInviteCapability = (value: string) => {
      validations++;
      assert.equal(value, invitationToken);
    };
    const options = (await service.beginInviteEnrollment({
      browserBinding: "browser-binding-a",
      invitationToken,
      validateInviteCapability,
    })) as { challenge: string };
    assert.equal(typeof options.challenge, "string");
    assert.equal(options.challenge.length > 20, true);
    assert.equal(validations, 1);
    const database = new DatabaseSync(files.databasePath);
    try {
      const row = database
        .prepare(`SELECT * FROM local_passkey_invite_enrollment_challenges`)
        .get() as Record<string, unknown>;
      assert.notEqual(row.invitation_hash, invitationToken);
      assert.notEqual(row.browser_binding_hash, "browser-binding-a");
      assert.match(String(row.principal_subject), /^[0-9a-f-]{36}$/);
      assert.equal(JSON.stringify(row).includes(invitationToken), false);
    } finally {
      database.close();
    }
  } finally {
    service.close();
    files.dispose();
  }
});

test("invite ceremony rejects a different bearer token and rechecks revoked capability before credential storage", async () => {
  const files = fixture();
  const invitationToken = randomBytes(32).toString("base64url");
  const otherToken = randomBytes(32).toString("base64url");
  let valid = true;
  const service = createLocalPasskeyService({
    databasePath: files.databasePath,
    origin: "https://yacht-club.localhost",
    rpID: "yacht-club.localhost",
    subject: "owner-subject",
    rpName: "Yacht Club",
  });
  try {
    const validateInviteCapability = (value: string) => {
      if (!valid || value !== invitationToken)
        throw new LocalPasskeyError("Invitation unavailable.");
    };
    const options = (await service.beginInviteEnrollment({
      browserBinding: "browser-binding-a",
      invitationToken,
      validateInviteCapability,
    })) as { challenge: string };
    const response = {
      id: "not-used-before-capability-validation",
      response: {
        clientDataJSON: Buffer.from(JSON.stringify({ challenge: options.challenge })).toString(
          "base64url",
        ),
      },
    } as any;
    await assert.rejects(
      service.finishInviteEnrollment({
        browserBinding: "browser-binding-a",
        invitationToken: otherToken,
        response,
        validateInviteCapability,
      }),
      LocalPasskeyError,
    );
    valid = false;
    await assert.rejects(
      service.finishInviteEnrollment({
        browserBinding: "browser-binding-a",
        invitationToken,
        response,
        validateInviteCapability,
      }),
      LocalPasskeyError,
    );
    assert.equal(service.hasCredentials(), false);
  } finally {
    service.close();
    files.dispose();
  }
});

test("local passkey service rejects non-HTTPS and non-local relying parties", () => {
  const files = fixture();
  const options = {
    databasePath: files.databasePath,
    origin: "http://yacht-club.localhost",
    rpID: "yacht-club.localhost",
    subject: "owner-7ca1b20f",
    rpName: "Yacht Club",
  } as const;
  try {
    assert.throws(() => createLocalPasskeyService(options), LocalPasskeyError);
  } finally {
    files.dispose();
  }
});
