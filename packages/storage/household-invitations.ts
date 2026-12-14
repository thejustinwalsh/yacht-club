/** Added by the root storage migration after household_memberships exists. */
export const HOUSEHOLD_INVITATIONS_MIGRATION_SQL = `
CREATE TABLE household_invitations (
  id TEXT PRIMARY KEY,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  target_issuer TEXT,
  target_subject TEXT,
  role TEXT NOT NULL CHECK (role IN ('editor', 'read-only')),
  token_digest TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  CHECK ((target_issuer IS NULL) = (target_subject IS NULL))
);
CREATE INDEX household_invitations_by_household
  ON household_invitations(household_id, created_at DESC);
`;

const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const instant = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const digestPattern = /^[0-9a-f]{64}$/;
export type HouseholdMemberRole = "owner" | "editor" | "read-only";
export type HouseholdInvitationActor = Readonly<{ issuer: string; subject: string }>;
export type HouseholdInvitation = Readonly<{
  id: string;
  householdId: string;
  target: HouseholdInvitationActor | null;
  role: "editor" | "read-only";
  tokenDigest: string;
  createdAt: string;
  expiresAt: string;
  createdBy: HouseholdInvitationActor;
  acceptedAt: string | null;
  revokedAt: string | null;
}>;
export type HouseholdInvitationMetadata = Omit<HouseholdInvitation, "tokenDigest">;
export type HouseholdMember = Readonly<{
  householdId: string;
  identity: HouseholdInvitationActor;
  role: HouseholdMemberRole;
  createdAt: string;
  createdBy: HouseholdInvitationActor;
}>;

export type CreateHouseholdInvitationInput = Readonly<{
  id: string;
  householdId: string;
  target?: HouseholdInvitationActor | null;
  role: "editor" | "read-only";
  tokenDigest: string;
  createdAt: string;
  expiresAt: string;
  actor: HouseholdInvitationActor;
}>;

export class HouseholdInvitationConflictError extends Error {
  override name = "HouseholdInvitationConflictError";
}
export class HouseholdMemberConflictError extends Error {
  override name = "HouseholdMemberConflictError";
}

type DatabasePort = Readonly<{
  prepare(sql: string): {
    get(...parameters: unknown[]): unknown;
    all(...parameters: unknown[]): unknown[];
    run(...parameters: unknown[]): unknown;
  };
}>;

export class HouseholdInvitationStore {
  private readonly database: DatabasePort;
  private readonly transaction: <T>(work: () => T) => T;
  private readonly audit: (
    householdId: string,
    action: string,
    entityType: string,
    entityId: string,
    createdAt: string,
    actor: HouseholdInvitationActor,
  ) => void;

  constructor(
    database: DatabasePort,
    hooks: Readonly<{
      transaction<T>(work: () => T): T;
      audit(
        householdId: string,
        action: string,
        entityType: string,
        entityId: string,
        createdAt: string,
        actor: HouseholdInvitationActor,
      ): void;
    }>,
  ) {
    this.database = database;
    this.transaction = hooks.transaction;
    this.audit = hooks.audit;
  }

  create(input: CreateHouseholdInvitationInput): HouseholdInvitationMetadata {
    const value = validateCreate(input);
    return this.transaction(() => {
      if (
        this.database.prepare("SELECT id FROM households WHERE id = ?").get(value.householdId) ===
        undefined
      ) {
        throw new RangeError("Household was not found.");
      }
      if (value.target && this.getMember(value.householdId, value.target) !== null) {
        throw new HouseholdMemberConflictError("That identity is already a household member.");
      }
      this.database
        .prepare(
          `INSERT INTO household_invitations
          (id, household_id, target_issuer, target_subject, role, token_digest, created_at,
           expires_at, created_by_issuer, created_by_subject, accepted_at, revoked_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
        )
        .run(
          value.id,
          value.householdId,
          value.target?.issuer ?? null,
          value.target?.subject ?? null,
          value.role,
          value.tokenDigest,
          value.createdAt,
          value.expiresAt,
          value.actor.issuer,
          value.actor.subject,
        );
      this.audit(
        value.householdId,
        "household.invitation.created",
        "household_invitation",
        value.id,
        value.createdAt,
        value.actor,
      );
      return withoutDigest(this.get(value.id)!);
    });
  }

  get(id: string): HouseholdInvitation | null {
    const row = this.database
      .prepare("SELECT * FROM household_invitations WHERE id = ?")
      .get(id) as Row | undefined;
    return row === undefined ? null : invitationFromRow(row);
  }

  findByDigest(tokenDigest: string): HouseholdInvitation | null {
    if (!digestPattern.test(tokenDigest)) throw new TypeError("Invitation digest is invalid.");
    const row = this.database
      .prepare("SELECT * FROM household_invitations WHERE token_digest = ?")
      .get(tokenDigest) as Row | undefined;
    return row === undefined ? null : invitationFromRow(row);
  }

  list(householdId: string): readonly HouseholdInvitationMetadata[] {
    return this.database
      .prepare(
        "SELECT * FROM household_invitations WHERE household_id = ? ORDER BY created_at DESC, id",
      )
      .all(householdId)
      .map((row) => withoutDigest(invitationFromRow(row as Row)));
  }

  /** Atomically consumes an invitation and adds its exact verified recipient. */
  accept(
    input: Readonly<{
      tokenDigest: string;
      identity: HouseholdInvitationActor;
      acceptedAt: string;
    }>,
  ): HouseholdMember {
    const digest = validateDigest(input.tokenDigest);
    const identity = validateActor(input.identity, "Recipient identity");
    const acceptedAt = timestamp(input.acceptedAt, "Acceptance time");
    return this.transaction(() => {
      const invite = this.findByDigest(digest);
      if (
        !invite ||
        invite.acceptedAt ||
        invite.revokedAt ||
        invite.expiresAt <= acceptedAt ||
        (invite.target !== null &&
          (invite.target.issuer !== identity.issuer || invite.target.subject !== identity.subject))
      ) {
        throw new HouseholdInvitationConflictError("Invitation is unavailable for this identity.");
      }
      const inviter = this.getMember(invite.householdId, invite.createdBy);
      if (!inviter || inviter.role !== "owner") {
        throw new HouseholdInvitationConflictError(
          "The invitation creator is no longer a household owner.",
        );
      }
      if (this.getMember(invite.householdId, identity) !== null) {
        throw new HouseholdMemberConflictError("That identity is already a household member.");
      }
      const consumed = this.database
        .prepare(
          `UPDATE household_invitations SET accepted_at = ?
         WHERE id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ?`,
        )
        .run(acceptedAt, invite.id, acceptedAt) as { changes?: number };
      if (consumed.changes !== 1)
        throw new HouseholdInvitationConflictError("Invitation is unavailable.");
      this.database
        .prepare(
          `INSERT INTO household_memberships
          (household_id, issuer, subject, role, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          invite.householdId,
          identity.issuer,
          identity.subject,
          invite.role,
          acceptedAt,
          invite.createdBy.issuer,
          invite.createdBy.subject,
        );
      const member = this.getMember(invite.householdId, identity)!;
      this.audit(
        invite.householdId,
        "household.invitation.accepted",
        "household_invitation",
        invite.id,
        acceptedAt,
        identity,
      );
      this.audit(
        invite.householdId,
        "household.member.added",
        "household_member",
        memberKey(identity),
        acceptedAt,
        identity,
      );
      return member;
    });
  }

  revokeInvitation(
    input: Readonly<{
      id: string;
      householdId: string;
      revokedAt: string;
      actor: HouseholdInvitationActor;
    }>,
  ): HouseholdInvitationMetadata {
    const invitationId = id(input.id, "Invitation id");
    const householdId = id(input.householdId, "Household id");
    const revokedAt = timestamp(input.revokedAt, "Revocation time");
    const actor = validateActor(input.actor, "Actor identity");
    return this.transaction(() => {
      const invite = this.get(invitationId);
      if (!invite || invite.householdId !== householdId || invite.acceptedAt || invite.revokedAt) {
        throw new HouseholdInvitationConflictError("Invitation is unavailable for revocation.");
      }
      const result = this.database
        .prepare(
          `UPDATE household_invitations SET revoked_at = ?
         WHERE id = ? AND household_id = ? AND accepted_at IS NULL AND revoked_at IS NULL`,
        )
        .run(revokedAt, invitationId, householdId) as { changes?: number };
      if (result.changes !== 1) {
        throw new HouseholdInvitationConflictError("Invitation is unavailable for revocation.");
      }
      this.audit(
        householdId,
        "household.invitation.revoked",
        "household_invitation",
        invitationId,
        revokedAt,
        actor,
      );
      return withoutDigest(this.get(invitationId)!);
    });
  }

  changeRole(
    input: Readonly<{
      householdId: string;
      target: HouseholdInvitationActor;
      role: HouseholdMemberRole;
      changedAt: string;
      actor: HouseholdInvitationActor;
    }>,
  ): HouseholdMember {
    const householdId = id(input.householdId, "Household id");
    const target = validateActor(input.target, "Member identity");
    const actor = validateActor(input.actor, "Actor identity");
    const role = memberRole(input.role);
    const changedAt = timestamp(input.changedAt, "Change time");
    return this.transaction(() => {
      const member = this.getMember(householdId, target);
      if (!member) throw new RangeError("Household member was not found.");
      if (member.role === "owner" && role !== "owner" && this.ownerCount(householdId) <= 1) {
        throw new HouseholdMemberConflictError("The final household owner cannot be demoted.");
      }
      if (member.role === role) return member;
      this.database
        .prepare(
          "UPDATE household_memberships SET role = ? WHERE household_id = ? AND issuer = ? AND subject = ?",
        )
        .run(role, householdId, target.issuer, target.subject);
      const updated = this.getMember(householdId, target)!;
      this.audit(
        householdId,
        "household.member.role_changed",
        "household_member",
        memberKey(target),
        changedAt,
        actor,
      );
      return updated;
    });
  }

  revokeMember(
    input: Readonly<{
      householdId: string;
      target: HouseholdInvitationActor;
      revokedAt: string;
      actor: HouseholdInvitationActor;
    }>,
  ): HouseholdMember {
    const householdId = id(input.householdId, "Household id");
    const target = validateActor(input.target, "Member identity");
    const actor = validateActor(input.actor, "Actor identity");
    const revokedAt = timestamp(input.revokedAt, "Revocation time");
    return this.transaction(() => {
      const member = this.getMember(householdId, target);
      if (!member) throw new RangeError("Household member was not found.");
      if (member.role === "owner" && this.ownerCount(householdId) <= 1) {
        throw new HouseholdMemberConflictError("The final household owner cannot be revoked.");
      }
      this.database
        .prepare(
          "DELETE FROM household_memberships WHERE household_id = ? AND issuer = ? AND subject = ?",
        )
        .run(householdId, target.issuer, target.subject);
      this.audit(
        householdId,
        "household.member.revoked",
        "household_member",
        memberKey(target),
        revokedAt,
        actor,
      );
      return member;
    });
  }

  listMembers(householdId: string): readonly HouseholdMember[] {
    return this.database
      .prepare(
        `SELECT household_id, issuer, subject, role, created_at, created_by_issuer, created_by_subject
       FROM household_memberships WHERE household_id = ? ORDER BY created_at, issuer, subject`,
      )
      .all(householdId)
      .map((row) => memberFromRow(row as Row));
  }

  private getMember(
    householdId: string,
    identity: HouseholdInvitationActor,
  ): HouseholdMember | null {
    const row = this.database
      .prepare(
        `SELECT household_id, issuer, subject, role, created_at, created_by_issuer, created_by_subject
       FROM household_memberships WHERE household_id = ? AND issuer = ? AND subject = ?`,
      )
      .get(householdId, identity.issuer, identity.subject) as Row | undefined;
    return row === undefined ? null : memberFromRow(row);
  }

  private ownerCount(householdId: string): number {
    return (
      this.database
        .prepare(
          "SELECT COUNT(*) AS count FROM household_memberships WHERE household_id = ? AND role = 'owner'",
        )
        .get(householdId) as { count: number }
    ).count;
  }
}

type Row = Record<string, unknown>;
function validateCreate(input: CreateHouseholdInvitationInput): CreateHouseholdInvitationInput {
  const role = input.role;
  if (role !== "editor" && role !== "read-only")
    throw new TypeError("Invitations cannot grant owner access.");
  const createdAt = timestamp(input.createdAt, "Creation time");
  const expiresAt = timestamp(input.expiresAt, "Expiration time");
  if (expiresAt <= createdAt) throw new RangeError("Invitation expiration must follow creation.");
  return Object.freeze({
    id: id(input.id, "Invitation id"),
    householdId: id(input.householdId, "Household id"),
    target: input.target == null ? null : validateActor(input.target, "Target identity"),
    role,
    tokenDigest: validateDigest(input.tokenDigest),
    createdAt,
    expiresAt,
    actor: validateActor(input.actor, "Actor identity"),
  });
}
function validateActor(value: HouseholdInvitationActor, label: string): HouseholdInvitationActor {
  if (
    !value ||
    typeof value.issuer !== "string" ||
    !value.issuer.trim() ||
    value.issuer.length > 512 ||
    typeof value.subject !== "string" ||
    !value.subject.trim() ||
    value.subject.length > 512
  ) {
    throw new TypeError(`${label} is invalid.`);
  }
  return Object.freeze({ issuer: value.issuer, subject: value.subject });
}
function validateDigest(value: string): string {
  if (typeof value !== "string" || !digestPattern.test(value))
    throw new TypeError("Invitation digest is invalid.");
  return value;
}
function id(value: string, label: string): string {
  if (typeof value !== "string" || !identifier.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function timestamp(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    !instant.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  ) {
    throw new TypeError(`${label} must be a canonical UTC timestamp.`);
  }
  return value;
}
function memberRole(value: string): HouseholdMemberRole {
  if (value !== "owner" && value !== "editor" && value !== "read-only")
    throw new TypeError("Member role is invalid.");
  return value;
}
function invitationFromRow(row: Row): HouseholdInvitation {
  return Object.freeze({
    id: id(row.id as string, "Invitation id"),
    householdId: id(row.household_id as string, "Household id"),
    target:
      row.target_issuer === null
        ? null
        : validateActor(
            { issuer: row.target_issuer as string, subject: row.target_subject as string },
            "Target identity",
          ),
    role: row.role as "editor" | "read-only",
    tokenDigest: validateDigest(row.token_digest as string),
    createdAt: timestamp(row.created_at as string, "Creation time"),
    expiresAt: timestamp(row.expires_at as string, "Expiration time"),
    createdBy: validateActor(
      { issuer: row.created_by_issuer as string, subject: row.created_by_subject as string },
      "Creator identity",
    ),
    acceptedAt:
      row.accepted_at === null ? null : timestamp(row.accepted_at as string, "Acceptance time"),
    revokedAt:
      row.revoked_at === null ? null : timestamp(row.revoked_at as string, "Revocation time"),
  });
}
function memberFromRow(row: Row): HouseholdMember {
  return Object.freeze({
    householdId: id(row.household_id as string, "Household id"),
    identity: validateActor(
      { issuer: row.issuer as string, subject: row.subject as string },
      "Member identity",
    ),
    role: memberRole(row.role as string),
    createdAt: timestamp(row.created_at as string, "Creation time"),
    createdBy: validateActor(
      { issuer: row.created_by_issuer as string, subject: row.created_by_subject as string },
      "Creator identity",
    ),
  });
}
function withoutDigest(invite: HouseholdInvitation): HouseholdInvitationMetadata {
  const { tokenDigest: _tokenDigest, ...metadata } = invite;
  return Object.freeze(metadata);
}
function memberKey(identity: HouseholdInvitationActor): string {
  return `${identity.issuer}:${identity.subject}`;
}
