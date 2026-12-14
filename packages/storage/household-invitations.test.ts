import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  HOUSEHOLD_INVITATIONS_MIGRATION_SQL,
  HouseholdInvitationConflictError,
  HouseholdInvitationStore,
  HouseholdMemberConflictError,
} from "./household-invitations.ts";

const owner = { issuer: "https://access.example.test", subject: "owner-1" };
const recipient = { issuer: "https://access.example.test", subject: "user-2" };
const now = "2026-10-14T12:00:00.000Z";
const expiry = "2026-10-21T12:00:00.000Z";
const digest = "a".repeat(64);

function fixture() {
  const database = new DatabaseSync(":memory:");
  database.exec(`CREATE TABLE households (id TEXT PRIMARY KEY);
    CREATE TABLE household_memberships (
      household_id TEXT NOT NULL, issuer TEXT NOT NULL, subject TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','editor','read-only')), created_at TEXT NOT NULL,
      created_by_issuer TEXT NOT NULL, created_by_subject TEXT NOT NULL,
      PRIMARY KEY (household_id, issuer, subject));
    INSERT INTO households VALUES ('home');
    INSERT INTO household_memberships VALUES ('home','${owner.issuer}','${owner.subject}','owner','${now}','${owner.issuer}','${owner.subject}');`);
  database.exec(HOUSEHOLD_INVITATIONS_MIGRATION_SQL);
  let depth = 0;
  const audits: Array<{ action: string; entityId: string }> = [];
  const store = new HouseholdInvitationStore(database, {
    transaction<T>(work: () => T): T {
      if (depth++ > 0) {
        try {
          return work();
        } finally {
          depth--;
        }
      }
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      } finally {
        depth--;
      }
    },
    audit(_householdId, action, _entityType, entityId) {
      audits.push({ action, entityId });
    },
  });
  return { database, store, audits, close: () => database.close() };
}

test("stores only a digest, consumes a specific-identity invite once, and audits changes", () => {
  const f = fixture();
  try {
    const created = f.store.create({
      id: "invite-1",
      householdId: "home",
      target: recipient,
      role: "editor",
      tokenDigest: digest,
      createdAt: now,
      expiresAt: expiry,
      actor: owner,
    });
    assert.equal("tokenDigest" in created, false);
    assert.equal(f.store.findByDigest(digest)?.target?.subject, recipient.subject);
    assert.equal(
      f.database.prepare("SELECT token_digest FROM household_invitations").get()?.token_digest,
      digest,
    );
    const accepted = f.store.accept({ tokenDigest: digest, identity: recipient, acceptedAt: now });
    assert.equal(accepted.role, "editor");
    assert.throws(
      () => f.store.accept({ tokenDigest: digest, identity: recipient, acceptedAt: now }),
      HouseholdInvitationConflictError,
    );
    assert.deepEqual(
      f.audits.map((event) => event.action),
      ["household.invitation.created", "household.invitation.accepted", "household.member.added"],
    );
    assert.equal(JSON.stringify(f.audits).includes(digest), false);
  } finally {
    f.close();
  }
});

test("unbound bearer invite binds the accepting identity; rejects expiration and wrong bound identity", () => {
  const f = fixture();
  try {
    f.store.create({
      id: "bound",
      householdId: "home",
      target: recipient,
      role: "read-only",
      tokenDigest: "b".repeat(64),
      createdAt: now,
      expiresAt: expiry,
      actor: owner,
    });
    assert.throws(
      () =>
        f.store.accept({
          tokenDigest: "b".repeat(64),
          identity: { ...recipient, subject: "impostor" },
          acceptedAt: now,
        }),
      HouseholdInvitationConflictError,
    );
    f.store.create({
      id: "share",
      householdId: "home",
      role: "read-only",
      tokenDigest: "c".repeat(64),
      createdAt: now,
      expiresAt: expiry,
      actor: owner,
    });
    const member = f.store.accept({
      tokenDigest: "c".repeat(64),
      identity: recipient,
      acceptedAt: now,
    });
    assert.deepEqual(member.identity, recipient);
    f.store.create({
      id: "expired",
      householdId: "home",
      role: "editor",
      tokenDigest: "d".repeat(64),
      createdAt: now,
      expiresAt: expiry,
      actor: owner,
    });
    assert.throws(
      () =>
        f.store.accept({
          tokenDigest: "d".repeat(64),
          identity: { ...recipient, subject: "u3" },
          acceptedAt: expiry,
        }),
      HouseholdInvitationConflictError,
    );
  } finally {
    f.close();
  }
});

test("role changes and revocations protect the final owner", () => {
  const f = fixture();
  try {
    assert.throws(
      () =>
        f.store.changeRole({
          householdId: "home",
          target: owner,
          role: "read-only",
          changedAt: now,
          actor: owner,
        }),
      HouseholdMemberConflictError,
    );
    assert.throws(
      () =>
        f.store.revokeMember({ householdId: "home", target: owner, revokedAt: now, actor: owner }),
      HouseholdMemberConflictError,
    );
    f.store.create({
      id: "share",
      householdId: "home",
      role: "read-only",
      tokenDigest: "e".repeat(64),
      createdAt: now,
      expiresAt: expiry,
      actor: owner,
    });
    f.store.accept({ tokenDigest: "e".repeat(64), identity: recipient, acceptedAt: now });
    assert.equal(
      f.store.changeRole({
        householdId: "home",
        target: recipient,
        role: "owner",
        changedAt: now,
        actor: owner,
      }).role,
      "owner",
    );
    assert.equal(
      f.store.changeRole({
        householdId: "home",
        target: owner,
        role: "editor",
        changedAt: now,
        actor: recipient,
      }).role,
      "editor",
    );
    assert.throws(
      () =>
        f.store.revokeMember({
          householdId: "home",
          target: recipient,
          revokedAt: now,
          actor: owner,
        }),
      HouseholdMemberConflictError,
    );
    f.store.changeRole({
      householdId: "home",
      target: owner,
      role: "owner",
      changedAt: now,
      actor: recipient,
    });
    assert.equal(
      f.store.revokeMember({ householdId: "home", target: recipient, revokedAt: now, actor: owner })
        .role,
      "owner",
    );
    assert.equal(f.store.listMembers("home").length, 1);
  } finally {
    f.close();
  }
});

test("pending invitation revocation is audited and cannot be repeated", () => {
  const f = fixture();
  try {
    f.store.create({
      id: "pending",
      householdId: "home",
      role: "read-only",
      tokenDigest: "f".repeat(64),
      createdAt: now,
      expiresAt: expiry,
      actor: owner,
    });
    const revoked = f.store.revokeInvitation({
      id: "pending",
      householdId: "home",
      revokedAt: now,
      actor: owner,
    });
    assert.equal(revoked.revokedAt, now);
    assert.throws(
      () => f.store.accept({ tokenDigest: "f".repeat(64), identity: recipient, acceptedAt: now }),
      HouseholdInvitationConflictError,
    );
    assert.throws(
      () =>
        f.store.revokeInvitation({
          id: "pending",
          householdId: "home",
          revokedAt: now,
          actor: owner,
        }),
      HouseholdInvitationConflictError,
    );
    assert.deepEqual(
      f.audits.map((event) => event.action),
      ["household.invitation.created", "household.invitation.revoked"],
    );
  } finally {
    f.close();
  }
});
