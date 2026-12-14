import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { chmodSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";

const CHALLENGE_TTL_MS = 5 * 60_000;
const ENROLLMENT_TTL_MS = 5 * 60_000;

export class LocalPasskeyError extends Error {
  override name = "LocalPasskeyError";
}

export type LocalPasskeyService = Readonly<{
  hasCredentials(): boolean;
  hasSubject(subject: string): boolean;
  hasBootstrapCapability(): boolean;
  hasEnrollmentCapability(value: string): boolean;
  unlockBootstrap(value: string): string;
  registrationOptions(browserBinding: string, allowAdditional?: boolean): Promise<unknown>;
  beginRegistration(
    input: Readonly<{
      browserBinding: string;
      authenticatedSubject?: string;
      enrollmentCapability?: string;
    }>,
  ): Promise<unknown>;
  verifyRegistration(
    browserBinding: string,
    response: RegistrationResponseJSON,
  ): Promise<{ subject: string }>;
  finishRegistration(
    input: Readonly<{
      browserBinding: string;
      response: RegistrationResponseJSON;
    }>,
  ): Promise<{ subject: string }>;
  beginInviteEnrollment(
    input: Readonly<{
      browserBinding: string;
      invitationToken: string;
      validateInviteCapability(token: string): void | Promise<void>;
    }>,
  ): Promise<unknown>;
  finishInviteEnrollment(
    input: Readonly<{
      browserBinding: string;
      invitationToken: string;
      response: RegistrationResponseJSON;
      validateInviteCapability(token: string): void | Promise<void>;
    }>,
  ): Promise<{ subject: string }>;
  authenticationOptions(browserBinding: string): Promise<unknown>;
  verifyAuthentication(
    browserBinding: string,
    response: AuthenticationResponseJSON,
  ): Promise<{ subject: string }>;
  beginAuthentication(input: Readonly<{ browserBinding: string }>): Promise<unknown>;
  finishAuthentication(
    input: Readonly<{
      browserBinding: string;
      response: AuthenticationResponseJSON;
    }>,
  ): Promise<{ subject: string }>;
  close(): void;
}>;

function required(value: string, label: string) {
  if (
    !value ||
    value.length > 16_384 ||
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code <= 0x1f || code === 0x7f;
    })
  )
    throw new LocalPasskeyError(`${label} is invalid.`);
  return value;
}

function clientChallenge(clientDataJSON: string, label: string) {
  const encoded = required(clientDataJSON, label);
  let parsed: unknown;
  try {
    const decoded = Buffer.from(encoded, "base64url");
    if (decoded.length > 16_384) throw new LocalPasskeyError(`${label} is too large.`);
    parsed = JSON.parse(decoded.toString("utf8"));
  } catch (error) {
    if (error instanceof LocalPasskeyError) throw error;
    throw new LocalPasskeyError(`${label} is invalid.`);
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    typeof (parsed as { challenge?: unknown }).challenge !== "string"
  )
    throw new LocalPasskeyError(`${label} challenge is missing.`);
  return (parsed as { challenge: string }).challenge;
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function token() {
  return randomBytes(32).toString("base64url");
}

function now() {
  return Date.now();
}

/**
 * Local-only WebAuthn persistence. The caller owns the localhost ceremony and
 * caller signs the resulting configured subject into an application session;
 * this module never creates a household membership or accepts a client subject.
 */
export function createLocalPasskeyService(
  options: Readonly<{
    databasePath: string;
    origin: string;
    rpID: string;
    subject: string;
    rpName: string;
    bootstrapCapability?: string;
    allowOpenInitialRegistration?: boolean;
    tablePrefix?: string;
  }>,
): LocalPasskeyService {
  const origin = new URL(options.origin);
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".localhost"))
    throw new LocalPasskeyError("Local passkeys require an HTTPS localhost origin.");
  if (!options.rpID || origin.hostname !== options.rpID)
    throw new LocalPasskeyError("The passkey RP ID must belong to the localhost origin.");
  if (!options.subject || options.subject.trim() !== options.subject || !options.rpName)
    throw new LocalPasskeyError("Local passkey identity is invalid.");
  const prefix = options.tablePrefix ?? "local_passkey";
  if (!/^[a-z][a-z0-9_]*$/.test(prefix))
    throw new LocalPasskeyError("Local passkey table prefix is invalid.");
  const credentialsTable = `${prefix}_credentials`;
  const challengesTable = `${prefix}_challenges`;
  const bootstrapTable = `${prefix}_bootstrap`;
  const enrollmentsTable = `${prefix}_enrollments`;
  const configuredBootstrap = options.bootstrapCapability
    ? required(options.bootstrapCapability, "Bootstrap capability")
    : null;
  if (configuredBootstrap && !/^[A-Za-z0-9_-]{43}$/.test(configuredBootstrap))
    throw new LocalPasskeyError("Bootstrap capability must be 32 random bytes in base64url form.");
  const database = new DatabaseSync(options.databasePath);
  chmodSync(options.databasePath, 0o600);
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS ${credentialsTable} (
      credential_id TEXT PRIMARY KEY,
      public_key BLOB NOT NULL,
      counter INTEGER NOT NULL,
      transports TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      principal_subject TEXT
    );
    CREATE TABLE IF NOT EXISTS ${challengesTable} (
      challenge_hash TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('registration','authentication')),
      browser_binding_hash TEXT NOT NULL,
      registration_authorized INTEGER NOT NULL DEFAULT 0,
      enrollment_hash TEXT,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${bootstrapTable} (
      singleton INTEGER PRIMARY KEY CHECK (singleton=1),
      capability_hash TEXT NOT NULL,
      consumed_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS ${enrollmentsTable} (
      capability_hash TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS ${prefix}_invite_enrollment_challenges (
      challenge_hash TEXT PRIMARY KEY,
      browser_binding_hash TEXT NOT NULL,
      invitation_hash TEXT NOT NULL,
      principal_subject TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);
  const credentialColumns = database.prepare(`PRAGMA table_info(${credentialsTable})`).all() as {
    name: string;
  }[];
  if (!credentialColumns.some((column) => column.name === "principal_subject"))
    database.exec(`ALTER TABLE ${credentialsTable} ADD COLUMN principal_subject TEXT`);
  database
    .prepare(
      `UPDATE ${credentialsTable} SET principal_subject=? WHERE principal_subject IS NULL OR principal_subject=''`,
    )
    .run(options.subject);
  const challengeColumns = database.prepare(`PRAGMA table_info(${challengesTable})`).all() as {
    name: string;
  }[];
  if (!challengeColumns.some((column) => column.name === "enrollment_hash"))
    database.exec(`ALTER TABLE ${challengesTable} ADD COLUMN enrollment_hash TEXT`);

  if (configuredBootstrap) {
    const existing = database
      .prepare(`SELECT capability_hash FROM ${bootstrapTable} WHERE singleton=1`)
      .get() as { capability_hash: string } | undefined;
    const digest = hash(configuredBootstrap);
    if (!existing) {
      database
        .prepare(`INSERT INTO ${bootstrapTable} (singleton,capability_hash) VALUES (1,?)`)
        .run(digest);
    } else if (!safeEqual(existing.capability_hash, digest)) {
      database.close();
      throw new LocalPasskeyError(
        "Bootstrap capability does not match persistent local-auth state.",
      );
    }
  }

  const inviteChallengesTable = `${prefix}_invite_enrollment_challenges`;
  const prune = () => {
    database.prepare(`DELETE FROM ${challengesTable} WHERE expires_at <= ?`).run(now());
    database.prepare(`DELETE FROM ${inviteChallengesTable} WHERE expires_at <= ?`).run(now());
  };
  const issue = (
    kind: "registration" | "authentication",
    browserBinding: string,
    challenge: string,
    registrationAuthorized = false,
    enrollmentHash: string | null = null,
  ) => {
    prune();
    database
      .prepare(
        `INSERT INTO ${challengesTable} (challenge_hash,kind,browser_binding_hash,registration_authorized,enrollment_hash,expires_at) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        hash(challenge),
        kind,
        hash(browserBinding),
        registrationAuthorized ? 1 : 0,
        enrollmentHash,
        now() + CHALLENGE_TTL_MS,
      );
  };
  const consume = (
    kind: "registration" | "authentication",
    browserBinding: string,
    challenge: string,
  ) => {
    const bindingHash = hash(required(browserBinding, "Browser binding"));
    database.exec("BEGIN IMMEDIATE");
    try {
      const row = database
        .prepare(
          `SELECT kind,browser_binding_hash,registration_authorized,enrollment_hash,expires_at FROM ${challengesTable} WHERE challenge_hash = ?`,
        )
        .get(hash(challenge)) as
        | {
            kind: string;
            browser_binding_hash: string;
            registration_authorized: number;
            enrollment_hash: string | null;
            expires_at: number;
          }
        | undefined;
      database
        .prepare(`DELETE FROM ${challengesTable} WHERE challenge_hash = ?`)
        .run(hash(challenge));
      database.exec("COMMIT");
      if (
        !row ||
        row.kind !== kind ||
        row.browser_binding_hash !== bindingHash ||
        row.expires_at <= now()
      )
        throw new LocalPasskeyError("The passkey ceremony is invalid or expired.");
      return {
        registrationAuthorized: row.registration_authorized === 1,
        enrollmentHash: row.enrollment_hash,
      };
    } catch (error) {
      try {
        database.exec("ROLLBACK");
      } catch {
        /* already committed */
      }
      throw error;
    }
  };

  const service: LocalPasskeyService = {
    hasCredentials() {
      return (
        Number(
          (
            database.prepare(`SELECT count(*) AS count FROM ${credentialsTable}`).get() as {
              count: number;
            }
          ).count,
        ) > 0
      );
    },
    hasSubject(subject) {
      if (typeof subject !== "string" || !subject.trim()) return false;
      return Boolean(
        database
          .prepare(`SELECT 1 FROM ${credentialsTable} WHERE principal_subject=? LIMIT 1`)
          .get(subject),
      );
    },
    hasBootstrapCapability() {
      const row = database
        .prepare(`SELECT consumed_at FROM ${bootstrapTable} WHERE singleton=1`)
        .get() as { consumed_at: number | null } | undefined;
      return Boolean(
        configuredBootstrap && row && row.consumed_at === null && !service.hasCredentials(),
      );
    },
    hasEnrollmentCapability(value) {
      if (!value) return false;
      const row = database
        .prepare(`SELECT expires_at FROM ${enrollmentsTable} WHERE capability_hash=?`)
        .get(hash(value)) as { expires_at: number } | undefined;
      return Boolean(row && row.expires_at > now() && !service.hasCredentials());
    },
    unlockBootstrap(value) {
      required(value, "Bootstrap capability");
      if (!configuredBootstrap) throw new LocalPasskeyError("First passkey setup is unavailable.");
      const enrollmentCapability = token();
      database.exec("BEGIN IMMEDIATE");
      try {
        const row = database
          .prepare(`SELECT capability_hash,consumed_at FROM ${bootstrapTable} WHERE singleton=1`)
          .get() as { capability_hash: string; consumed_at: number | null } | undefined;
        const count = Number(
          (
            database.prepare(`SELECT count(*) AS count FROM ${credentialsTable}`).get() as {
              count: number;
            }
          ).count,
        );
        if (
          !row ||
          row.consumed_at !== null ||
          count !== 0 ||
          !safeEqual(row.capability_hash, hash(value))
        )
          throw new LocalPasskeyError("Bootstrap capability is invalid or already used.");
        database
          .prepare(`INSERT INTO ${enrollmentsTable} (capability_hash,expires_at) VALUES (?,?)`)
          .run(hash(enrollmentCapability), now() + ENROLLMENT_TTL_MS);
        database.exec("COMMIT");
        return enrollmentCapability;
      } catch (error) {
        try {
          database.exec("ROLLBACK");
        } catch {
          /* already closed */
        }
        throw error;
      }
    },
    registrationOptions(browserBinding, allowAdditional = false) {
      return service.beginRegistration({
        browserBinding,
        authenticatedSubject: allowAdditional ? options.subject : undefined,
      });
    },
    async beginRegistration(input) {
      const browserBinding = required(input.browserBinding, "Browser binding");
      const count = Number(
        (
          database.prepare(`SELECT count(*) AS count FROM ${credentialsTable}`).get() as {
            count: number;
          }
        ).count,
      );
      const enrollmentHash = input.enrollmentCapability
        ? hash(required(input.enrollmentCapability, "Enrollment capability"))
        : null;
      const enrollmentAvailable = Boolean(
        enrollmentHash && service.hasEnrollmentCapability(input.enrollmentCapability!),
      );
      if (
        (count > 0 && input.authenticatedSubject !== options.subject) ||
        (count === 0 && !options.allowOpenInitialRegistration && !enrollmentAvailable)
      )
        throw new LocalPasskeyError(
          "Bootstrap unlock or an existing owner passkey is required to register a credential.",
        );
      const challenge = token();
      const generated = await generateRegistrationOptions({
        rpName: options.rpName,
        rpID: options.rpID,
        userName: options.subject,
        userDisplayName: options.subject,
        userID: new TextEncoder().encode(options.subject),
        challenge,
        attestationType: "none",
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
      });
      issue(
        "registration",
        browserBinding,
        generated.challenge,
        input.authenticatedSubject === options.subject,
        enrollmentHash,
      );
      return generated;
    },
    verifyRegistration(browserBinding, response) {
      return service.finishRegistration({ browserBinding, response });
    },
    async finishRegistration(input) {
      const challenge = clientChallenge(
        input.response.response.clientDataJSON,
        "Registration response",
      );
      const consumed = consume("registration", input.browserBinding, challenge);
      const result = await verifyRegistrationResponse({
        response: input.response,
        expectedChallenge: challenge,
        expectedOrigin: origin.origin,
        expectedRPID: options.rpID,
        requireUserVerification: true,
      });
      if (!result.verified || !result.registrationInfo)
        throw new LocalPasskeyError("Passkey registration failed.");
      const info = result.registrationInfo;
      database.exec("BEGIN IMMEDIATE");
      try {
        const count = Number(
          (
            database.prepare(`SELECT count(*) AS count FROM ${credentialsTable}`).get() as {
              count: number;
            }
          ).count,
        );
        const enrollment = consumed.enrollmentHash
          ? (database
              .prepare(`SELECT expires_at FROM ${enrollmentsTable} WHERE capability_hash=?`)
              .get(consumed.enrollmentHash) as { expires_at: number } | undefined)
          : undefined;
        const bootstrapRegistration = Boolean(
          count === 0 &&
          configuredBootstrap &&
          consumed.enrollmentHash &&
          enrollment &&
          enrollment.expires_at > now(),
        );
        if (
          (count === 0 && !bootstrapRegistration && !options.allowOpenInitialRegistration) ||
          (count > 0 && !consumed.registrationAuthorized)
        )
          throw new LocalPasskeyError(
            "An existing owner passkey is required to add another credential.",
          );
        database
          .prepare(
            `INSERT INTO ${credentialsTable}
              (credential_id, public_key, counter, transports, created_at, principal_subject)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(
            info.credential.id,
            Buffer.from(info.credential.publicKey),
            info.credential.counter,
            JSON.stringify(info.credential.transports ?? []),
            now(),
            options.subject,
          );
        if (bootstrapRegistration) {
          const consumedBootstrap = database
            .prepare(
              `UPDATE ${bootstrapTable} SET consumed_at=? WHERE singleton=1 AND consumed_at IS NULL`,
            )
            .run(now());
          if (Number(consumedBootstrap.changes) !== 1)
            throw new LocalPasskeyError("The first passkey setup was already completed.");
          database.prepare(`DELETE FROM ${enrollmentsTable}`).run();
        }
        database.exec("COMMIT");
      } catch (error) {
        try {
          database.exec("ROLLBACK");
        } catch {
          /* already rolled back */
        }
        throw error;
      }
      return { subject: options.subject };
    },
    async beginInviteEnrollment(input) {
      const browserBinding = required(input.browserBinding, "Browser binding");
      const invitationToken = required(input.invitationToken, "Invitation token");
      await input.validateInviteCapability(invitationToken);

      const principalSubject = randomUUID();
      const challenge = token();
      const generated = await generateRegistrationOptions({
        rpName: options.rpName,
        rpID: options.rpID,
        userName: `Yacht Club member ${principalSubject.slice(0, 8)}`,
        userDisplayName: "Yacht Club member",
        userID: new TextEncoder().encode(principalSubject),
        challenge,
        attestationType: "none",
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
      });
      prune();
      database
        .prepare(
          `INSERT INTO ${inviteChallengesTable}
            (challenge_hash, browser_binding_hash, invitation_hash, principal_subject, expires_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          hash(generated.challenge),
          hash(browserBinding),
          hash(invitationToken),
          principalSubject,
          now() + CHALLENGE_TTL_MS,
        );
      return generated;
    },
    async finishInviteEnrollment(input) {
      const browserBinding = required(input.browserBinding, "Browser binding");
      const invitationToken = required(input.invitationToken, "Invitation token");
      const challenge = clientChallenge(
        input.response.response.clientDataJSON,
        "Registration response",
      );
      const challengeHash = hash(challenge);
      const bindingHash = hash(browserBinding);
      database.exec("BEGIN IMMEDIATE");
      let enrollment:
        | {
            browser_binding_hash: string;
            invitation_hash: string;
            principal_subject: string;
            expires_at: number;
          }
        | undefined;
      try {
        enrollment = database
          .prepare(
            `SELECT browser_binding_hash, invitation_hash, principal_subject, expires_at
             FROM ${inviteChallengesTable} WHERE challenge_hash=?`,
          )
          .get(challengeHash) as typeof enrollment;
        database
          .prepare(`DELETE FROM ${inviteChallengesTable} WHERE challenge_hash=?`)
          .run(challengeHash);
        database.exec("COMMIT");
      } catch (error) {
        try {
          database.exec("ROLLBACK");
        } catch {
          /* already rolled back */
        }
        throw error;
      }
      if (
        !enrollment ||
        enrollment.expires_at <= now() ||
        enrollment.browser_binding_hash !== bindingHash ||
        !safeEqual(enrollment.invitation_hash, hash(invitationToken))
      )
        throw new LocalPasskeyError("The invitation passkey ceremony is invalid or expired.");

      try {
        await input.validateInviteCapability(invitationToken);
      } catch {
        throw new LocalPasskeyError("The household invitation is unavailable.");
      }
      const result = await verifyRegistrationResponse({
        response: input.response,
        expectedChallenge: challenge,
        expectedOrigin: origin.origin,
        expectedRPID: options.rpID,
        requireUserVerification: true,
      });
      if (!result.verified || !result.registrationInfo)
        throw new LocalPasskeyError("Passkey registration failed.");
      const info = result.registrationInfo;
      database.exec("BEGIN IMMEDIATE");
      try {
        database
          .prepare(
            `INSERT INTO ${credentialsTable}
              (credential_id, public_key, counter, transports, created_at, principal_subject)
             VALUES (?, ?, ?, ?, ?, ?)`,
          )
          .run(
            info.credential.id,
            Buffer.from(info.credential.publicKey),
            info.credential.counter,
            JSON.stringify(info.credential.transports ?? []),
            now(),
            enrollment.principal_subject,
          );
        database.exec("COMMIT");
      } catch (error) {
        try {
          database.exec("ROLLBACK");
        } catch {
          /* already rolled back */
        }
        throw error;
      }
      return { subject: enrollment.principal_subject };
    },
    authenticationOptions(browserBinding) {
      return service.beginAuthentication({ browserBinding });
    },
    verifyAuthentication(browserBinding, response) {
      return service.finishAuthentication({ browserBinding, response });
    },
    async beginAuthentication(input) {
      const browserBinding = required(input.browserBinding, "Browser binding");
      const credentials = database
        .prepare(`SELECT credential_id,transports FROM ${credentialsTable}`)
        .all() as { credential_id: string; transports: string }[];
      if (credentials.length === 0) throw new LocalPasskeyError("Register a local passkey first.");
      const challenge = token();
      const generated = await generateAuthenticationOptions({
        rpID: options.rpID,
        userVerification: "required",
        challenge,
        allowCredentials: credentials.map((credential) => ({
          id: credential.credential_id,
          transports: JSON.parse(credential.transports),
        })),
      });
      issue("authentication", browserBinding, generated.challenge);
      return generated;
    },
    async finishAuthentication(input) {
      const challenge = clientChallenge(
        input.response.response.clientDataJSON,
        "Authentication response",
      );
      consume("authentication", input.browserBinding, challenge);
      const credentialId = input.response.id;
      const credential = database
        .prepare(
          `SELECT credential_id,public_key,counter,transports,principal_subject FROM ${credentialsTable} WHERE credential_id = ?`,
        )
        .get(credentialId) as
        | {
            credential_id: string;
            public_key: Uint8Array;
            counter: number;
            transports: string;
            principal_subject: string;
          }
        | undefined;
      if (!credential) throw new LocalPasskeyError("The passkey is not registered.");
      const result = await verifyAuthenticationResponse({
        response: input.response,
        expectedChallenge: challenge,
        expectedOrigin: origin.origin,
        expectedRPID: options.rpID,
        requireUserVerification: true,
        credential: {
          id: credential.credential_id,
          publicKey: new Uint8Array(credential.public_key),
          counter: credential.counter,
          transports: JSON.parse(credential.transports),
        },
      });
      if (!result.verified) throw new LocalPasskeyError("Passkey authentication failed.");
      const update = database
        .prepare(
          `UPDATE ${credentialsTable} SET counter = ? WHERE credential_id = ? AND counter = ?`,
        )
        .run(result.authenticationInfo.newCounter, credential.credential_id, credential.counter);
      if (Number(update.changes) !== 1)
        throw new LocalPasskeyError("The passkey counter changed concurrently.");
      return { subject: credential.principal_subject || options.subject };
    },
    close() {
      database.close();
    },
  };
  return service;
}
