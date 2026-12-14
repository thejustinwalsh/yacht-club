import type { AgentGrantActor } from "./agent-grants.ts";

export const AGENT_CREDENTIALS_MIGRATION_SQL = `
CREATE TABLE agent_credentials (
  id TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL REFERENCES agent_grants(id) ON DELETE CASCADE,
  token_digest TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX agent_credentials_grant ON agent_credentials(grant_id, created_at DESC);
`;

const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const digest = /^[0-9a-f]{64}$/;
const instantPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

export type AgentCredential = Readonly<{
  id: string;
  grantId: string;
  tokenDigest: string;
  createdAt: string;
  revokedAt: string | null;
}>;
export type AgentCredentialMetadata = Readonly<{
  credentialId: string;
  grantId: string;
  createdAt: string;
  revokedAt: string | null;
}>;
export type CreateAgentCredentialInput = Readonly<{
  id: string;
  grantId: string;
  tokenDigest: string;
  createdAt: string;
  actor: AgentGrantActor;
}>;
export type RevokeAgentCredentialInput = Readonly<{
  id: string;
  householdId: string;
  revokedAt: string;
  actor: AgentGrantActor;
}>;
export type ListAgentCredentialsInput = Readonly<{
  householdId: string;
  grantId: string;
  cursor?: string;
}>;
export type ListAgentCredentialsResult = Readonly<{
  credentials: readonly AgentCredentialMetadata[];
  nextCursor: string | null;
}>;

export class AgentCredentialConflictError extends Error {
  override name = "AgentCredentialConflictError";
}

type DatabasePort = Readonly<{
  prepare(sql: string): {
    get(...parameters: unknown[]): unknown;
    all(...parameters: unknown[]): unknown[];
    run(...parameters: unknown[]): unknown;
  };
}>;

export class AgentCredentialStore {
  private readonly database: DatabasePort;
  private readonly transaction: <T>(work: () => T) => T;
  private readonly audit: (
    householdId: string,
    action: string,
    entityType: string,
    entityId: string,
    createdAt: string,
    actor: AgentGrantActor,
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
        actor: AgentGrantActor,
      ): void;
    }>,
  ) {
    this.database = database;
    this.transaction = hooks.transaction;
    this.audit = hooks.audit;
  }

  create(input: CreateAgentCredentialInput): AgentCredential {
    const normalized = validateCreate(input);
    return this.transaction(() => {
      const grant = this.database
        .prepare("SELECT household_id FROM agent_grants WHERE id = ?")
        .get(normalized.grantId) as Record<string, unknown> | undefined;
      if (grant === undefined) throw new RangeError("Agent grant was not found.");
      const householdId = identifierValue(grant.household_id, "Household id");
      const prior = this.database
        .prepare("SELECT * FROM agent_credentials WHERE id = ?")
        .get(normalized.id) as Record<string, unknown> | undefined;
      if (prior !== undefined) {
        const existing = credentialFromRow(prior);
        if (!sameCreate(existing, normalized)) {
          throw new AgentCredentialConflictError(
            "Agent credential id is already used by a different credential.",
          );
        }
        return existing;
      }
      const digestPrior = this.database
        .prepare("SELECT id FROM agent_credentials WHERE token_digest = ?")
        .get(normalized.tokenDigest) as Record<string, unknown> | undefined;
      if (digestPrior !== undefined) {
        throw new AgentCredentialConflictError("Agent credential digest is already registered.");
      }
      this.database
        .prepare(
          `INSERT INTO agent_credentials
            (id, grant_id, token_digest, created_at, revoked_at)
           VALUES (?, ?, ?, ?, NULL)`,
        )
        .run(normalized.id, normalized.grantId, normalized.tokenDigest, normalized.createdAt);
      this.audit(
        householdId,
        "agent-credential.created",
        "agent_credential",
        normalized.id,
        normalized.createdAt,
        normalized.actor,
      );
      return {
        id: normalized.id,
        grantId: normalized.grantId,
        tokenDigest: normalized.tokenDigest,
        createdAt: normalized.createdAt,
        revokedAt: null,
      };
    });
  }

  getByDigest(tokenDigest: string): AgentCredential | null {
    const value = digestValue(tokenDigest);
    const row = this.database
      .prepare("SELECT * FROM agent_credentials WHERE token_digest = ?")
      .get(value) as Record<string, unknown> | undefined;
    return row === undefined ? null : credentialFromRow(row);
  }

  list(input: ListAgentCredentialsInput): ListAgentCredentialsResult {
    const householdId = identifierValue(input.householdId, "Household id");
    const grantId = identifierValue(input.grantId, "Grant id");
    const cursor = input.cursor === undefined ? undefined : identifierValue(input.cursor, "Cursor");
    const grant = this.database
      .prepare("SELECT id FROM agent_grants WHERE id = ? AND household_id = ?")
      .get(grantId, householdId);
    if (grant === undefined) throw new RangeError("Agent grant was not found.");
    let cursorCreatedAt: string | undefined;
    if (cursor !== undefined) {
      const cursorRow = this.database
        .prepare(
          `SELECT c.created_at FROM agent_credentials c
           WHERE c.id = ? AND c.grant_id = ?`,
        )
        .get(cursor, grantId) as Record<string, unknown> | undefined;
      if (cursorRow === undefined)
        throw new RangeError("Credential cursor was not found for this grant.");
      cursorCreatedAt = instant(cursorRow.created_at, "Cursor created at");
    }
    const rows = this.database
      .prepare(
        `SELECT c.id, c.grant_id, c.created_at, c.revoked_at
         FROM agent_credentials c
         WHERE c.grant_id = ?
           ${cursorCreatedAt === undefined ? "" : "AND (c.created_at < ? OR (c.created_at = ? AND c.id < ?))"}
         ORDER BY c.created_at DESC, c.id DESC
         LIMIT 101`,
      )
      .all(
        grantId,
        ...(cursorCreatedAt === undefined ? [] : [cursorCreatedAt, cursorCreatedAt, cursor]),
      )
      .map((row) => credentialMetadataFromRow(row as Record<string, unknown>));
    const hasMore = rows.length > 100;
    const credentials = hasMore ? rows.slice(0, 100) : rows;
    return {
      credentials,
      nextCursor: hasMore ? (credentials.at(-1)?.credentialId ?? null) : null,
    };
  }

  revoke(input: RevokeAgentCredentialInput): AgentCredential {
    const id = identifierValue(input.id, "Credential id");
    const householdId = identifierValue(input.householdId, "Household id");
    const revokedAt = instant(input.revokedAt, "Revoked at");
    return this.transaction(() => {
      const row = this.database
        .prepare(
          `SELECT c.* FROM agent_credentials c
           JOIN agent_grants g ON g.id = c.grant_id
           WHERE c.id = ? AND g.household_id = ?`,
        )
        .get(id, householdId) as Record<string, unknown> | undefined;
      if (row === undefined) throw new RangeError("Agent credential was not found.");
      const existing = credentialFromRow(row);
      if (existing.revokedAt !== null) {
        return existing;
      }
      this.database
        .prepare("UPDATE agent_credentials SET revoked_at = ? WHERE id = ?")
        .run(revokedAt, id);
      this.audit(
        householdId,
        "agent-credential.revoked",
        "agent_credential",
        id,
        revokedAt,
        input.actor,
      );
      return { ...existing, revokedAt };
    });
  }
}

function validateCreate(input: CreateAgentCredentialInput) {
  return {
    id: identifierValue(input.id, "Credential id"),
    grantId: identifierValue(input.grantId, "Grant id"),
    tokenDigest: digestValue(input.tokenDigest),
    createdAt: instant(input.createdAt, "Created at"),
    actor: input.actor,
  };
}

function sameCreate(existing: AgentCredential, input: ReturnType<typeof validateCreate>): boolean {
  return (
    existing.grantId === input.grantId &&
    existing.tokenDigest === input.tokenDigest &&
    existing.createdAt === input.createdAt &&
    existing.revokedAt === null
  );
}

function credentialFromRow(row: Record<string, unknown>): AgentCredential {
  return {
    id: identifierValue(row.id, "Credential id"),
    grantId: identifierValue(row.grant_id, "Grant id"),
    tokenDigest: digestValue(row.token_digest),
    createdAt: instant(row.created_at, "Created at"),
    revokedAt: row.revoked_at === null ? null : instant(row.revoked_at, "Revoked at"),
  };
}

function credentialMetadataFromRow(row: Record<string, unknown>): AgentCredentialMetadata {
  return {
    credentialId: identifierValue(row.id, "Credential id"),
    grantId: identifierValue(row.grant_id, "Grant id"),
    createdAt: instant(row.created_at, "Created at"),
    revokedAt: row.revoked_at === null ? null : instant(row.revoked_at, "Revoked at"),
  };
}

function identifierValue(value: unknown, label: string): string {
  if (typeof value !== "string" || !identifier.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function digestValue(value: unknown): string {
  if (typeof value !== "string" || !digest.test(value))
    throw new TypeError("Token digest is invalid.");
  return value;
}

function instant(value: unknown, label: string): string {
  if (typeof value !== "string" || !instantPattern.test(value) || Number.isNaN(Date.parse(value))) {
    throw new TypeError(`${label} must be a UTC instant.`);
  }
  const canonical = new Date(value).toISOString();
  if (canonical !== value) throw new TypeError(`${label} must be a canonical UTC instant.`);
  return canonical;
}
