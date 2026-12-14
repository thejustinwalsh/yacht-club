import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  HOUSEHOLD_INVITATIONS_MIGRATION_SQL,
  HouseholdInvitationConflictError,
  HouseholdInvitationStore,
} from "../storage/household-invitations.ts";
import {
  HouseholdInvitationAuthorizationError,
  createHouseholdSharingService,
} from "./household-sharing-service.ts";

const issuer = "https://access.example.test";
const owner = { issuer, subject: "owner-1" };
const partner = { issuer, subject: "partner-2" };
const outsider = { issuer, subject: "outsider-3" };
const start = "2026-10-14T12:00:00.000Z";
const expiry = "2026-10-20T12:00:00.000Z";
const rawToken = "t".repeat(43);

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`CREATE TABLE households (id TEXT PRIMARY KEY);
    CREATE TABLE household_memberships (
      household_id TEXT NOT NULL, issuer TEXT NOT NULL, subject TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','editor','read-only')), created_at TEXT NOT NULL,
      created_by_issuer TEXT NOT NULL, created_by_subject TEXT NOT NULL,
      PRIMARY KEY (household_id, issuer, subject));
    INSERT INTO households VALUES ('home');
    INSERT INTO household_memberships VALUES ('home','${issuer}','owner-1','owner','${start}','${issuer}','owner-1');`);
  database.exec(HOUSEHOLD_INVITATIONS_MIGRATION_SQL);
  let depth = 0;
  const audits: string[] = [];
  const store = new HouseholdInvitationStore(database, {
    transaction<T>(work: () => T): T {
      if (depth > 0) {
        depth++;
        try {
          return work();
        } finally {
          depth--;
        }
      }
      depth = 1;
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      } finally {
        depth = 0;
      }
    },
    audit(_householdId, action, _type, entityId) {
      audits.push(`${action}:${entityId}`);
    },
  });
  const tokens = new Map<string, typeof owner>([
    ["owner-token", owner],
    ["partner-token", partner],
    ["outsider-token", outsider],
  ]);
  let holdPartnerAuthentication = false;
  let partnerStartedResolve!: () => void;
  let releasePartnerResolve!: () => void;
  const partnerStarted = new Promise<void>((resolve) => {
    partnerStartedResolve = resolve;
  });
  const partnerGate = new Promise<void>((resolve) => {
    releasePartnerResolve = resolve;
  });
  const verifier = {
    async authenticate(token: string) {
      const identity = tokens.get(token);
      if (!identity) throw new Error("invalid Access token");
      if (token === "partner-token" && holdPartnerAuthentication) {
        holdPartnerAuthentication = false;
        partnerStartedResolve();
        await partnerGate;
      }
      return identity;
    },
  };
  const service = createHouseholdSharingService({
    verifier,
    storage: {
      transaction<T>(work: () => T): T {
        if (depth > 0) {
          depth++;
          try {
            return work();
          } finally {
            depth--;
          }
        }
        depth = 1;
        database.exec("BEGIN IMMEDIATE");
        try {
          const result = work();
          database.exec("COMMIT");
          return result;
        } catch (error) {
          database.exec("ROLLBACK");
          throw error;
        } finally {
          depth = 0;
        }
      },
      getMembership(input) {
        const row = database
          .prepare(
            "SELECT household_id AS householdId, role FROM household_memberships WHERE household_id=? AND issuer=? AND subject=?",
          )
          .get(input.householdId, input.issuer, input.subject) as
          | { householdId: string; role: "owner" | "editor" | "read-only" }
          | undefined;
        return row ?? null;
      },
      householdInvitations: () => store,
    },
    now: () => start,
    generateToken: () => rawToken,
  });
  return {
    database,
    store,
    service,
    audits,
    pausePartnerAuthentication() {
      holdPartnerAuthentication = true;
      return { started: partnerStarted, release: () => releasePartnerResolve() };
    },
    close: () => database.close(),
  };
}

test("owner creates a share link, recipient gains no access until acceptance, and bearer replay is rejected", async () => {
  const f = fixture();
  try {
    const created = await f.service.createInvite({
      accessToken: "owner-token",
      householdId: "home",
      role: "editor",
    });
    assert.equal(created.token, rawToken);
    assert.equal(created.invitation.target, null);
    assert.equal(
      f.database.prepare("SELECT token_digest FROM household_invitations").get()?.token_digest,
      (await import("node:crypto")).createHash("sha256").update(rawToken).digest("hex"),
    );
    assert.equal(
      f.database
        .prepare("SELECT COUNT(*) AS n FROM household_memberships WHERE subject='partner-2'")
        .get()?.n,
      0,
    );
    const accepted = await f.service.acceptInvite({
      accessToken: "partner-token",
      token: rawToken,
    });
    assert.equal(accepted.role, "editor");
    await assert.rejects(
      f.service.acceptInvite({ accessToken: "outsider-token", token: rawToken }),
      HouseholdInvitationAuthorizationError,
    );
    assert.equal(JSON.stringify(f.audits).includes(rawToken), false);
  } finally {
    f.close();
  }
});

test("exact-identity links reject theft and owner management rechecks current role", async () => {
  const f = fixture();
  try {
    await f.service.createInvite({
      accessToken: "owner-token",
      householdId: "home",
      target: partner,
      role: "read-only",
      expiresAt: expiry,
    });
    await assert.rejects(
      f.service.acceptInvite({ accessToken: "outsider-token", token: rawToken }),
      HouseholdInvitationAuthorizationError,
    );
    const member = await f.service.acceptInvite({ accessToken: "partner-token", token: rawToken });
    assert.equal(member.role, "read-only");
    await assert.rejects(
      f.service.changeRole({
        accessToken: "partner-token",
        householdId: "home",
        target: partner,
        role: "editor",
      }),
      HouseholdInvitationAuthorizationError,
    );
    await f.service.changeRole({
      accessToken: "owner-token",
      householdId: "home",
      target: partner,
      role: "editor",
    });
    assert.equal(
      (await f.service.listMembers({ accessToken: "owner-token", householdId: "home" })).length,
      2,
    );
    await f.service.revokeMember({
      accessToken: "owner-token",
      householdId: "home",
      target: partner,
    });
    assert.equal(
      f.database
        .prepare("SELECT COUNT(*) AS n FROM household_memberships WHERE subject='partner-2'")
        .get()?.n,
      0,
    );
  } finally {
    f.close();
  }
});

test("a member downgraded before the owner operation is denied inside the transaction", async () => {
  const f = fixture();
  try {
    f.database
      .prepare("UPDATE household_memberships SET role='read-only' WHERE subject='owner-1'")
      .run();
    await assert.rejects(
      f.service.createInvite({
        accessToken: "owner-token",
        householdId: "home",
        role: "read-only",
      }),
      HouseholdInvitationAuthorizationError,
    );
    assert.equal(f.database.prepare("SELECT COUNT(*) AS n FROM household_invitations").get()?.n, 0);
  } finally {
    f.close();
  }
});

test("invite creator role is rechecked after Access verification and within the acceptance transaction", async () => {
  const f = fixture();
  try {
    await f.service.createInvite({
      accessToken: "owner-token",
      householdId: "home",
      role: "editor",
    });
    const pause = f.pausePartnerAuthentication();
    const acceptance = f.service.acceptInvite({
      accessToken: "partner-token",
      token: rawToken,
    });
    await pause.started;
    f.database
      .prepare("UPDATE household_memberships SET role='read-only' WHERE subject='owner-1'")
      .run();
    pause.release();
    await assert.rejects(acceptance, HouseholdInvitationConflictError);
    assert.equal(
      f.database
        .prepare("SELECT COUNT(*) AS n FROM household_memberships WHERE subject='partner-2'")
        .get()?.n,
      0,
    );
    assert.equal(
      f.database.prepare("SELECT accepted_at FROM household_invitations").get()?.accepted_at,
      null,
    );
  } finally {
    f.close();
  }
});

test("maximum invitation lifetime is thirty days and pending links can be revoked", async () => {
  const f = fixture();
  try {
    await assert.rejects(
      f.service.createInvite({
        accessToken: "owner-token",
        householdId: "home",
        role: "read-only",
        expiresAt: "2026-11-13T12:00:00.001Z",
      }),
      RangeError,
    );
    const created = await f.service.createInvite({
      accessToken: "owner-token",
      householdId: "home",
      role: "read-only",
      expiresAt: "2026-11-13T12:00:00.000Z",
    });
    const revoked = await f.service.revokeInvitation({
      accessToken: "owner-token",
      householdId: "home",
      invitationId: created.invitation.id,
    });
    assert.equal(revoked.revokedAt, start);
    await assert.rejects(
      f.service.acceptInvite({ accessToken: "partner-token", token: created.token }),
      HouseholdInvitationAuthorizationError,
    );
  } finally {
    f.close();
  }
});
