import type { AgentGrant, Capability } from "../security/access.ts";

export const AGENT_GRANTS_MIGRATION_SQL = `
CREATE TABLE agent_grants (
  id TEXT PRIMARY KEY,
  agent_id TEXT NOT NULL,
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE INDEX agent_grants_household ON agent_grants(household_id, created_at DESC);
`;

const capabilities = new Set<Capability>([
  "read",
  "import:write",
  "budget:write",
  "projection:write",
]);
const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const instantPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

export type AgentGrantActor = Readonly<{
  issuer: string;
  subject: string;
  agentId?: string;
  grantId?: string;
  credentialId?: string;
}>;
export type CreateAgentGrantInput = Readonly<{
  id: string;
  agentId: string;
  householdId: string;
  issuer: string;
  subject: string;
  capabilities: readonly Capability[];
  expiresAt: string | null;
  createdAt: string;
  actor: AgentGrantActor;
}>;
export type RevokeAgentGrantInput = Readonly<{
  id: string;
  householdId: string;
  revokedAt: string;
  actor: AgentGrantActor;
}>;

export class AgentGrantConflictError extends Error {
  override name = "AgentGrantConflictError";
}

export type AgentGrantStoreDatabase = Readonly<{
  prepare(sql: string): {
    get(...parameters: unknown[]): unknown;
    all(...parameters: unknown[]): unknown[];
    run(...parameters: unknown[]): unknown;
  };
}>;

export class AgentGrantStore {
  private readonly database: AgentGrantStoreDatabase;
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
    database: AgentGrantStoreDatabase,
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

  create(input: CreateAgentGrantInput): AgentGrant {
    const normalized = validateCreate(input);
    return this.transaction(() => {
      const prior = this.database
        .prepare("SELECT * FROM agent_grants WHERE id = ?")
        .get(normalized.id) as Record<string, unknown> | undefined;
      if (prior !== undefined) {
        const existing = agentGrantFromRow(prior);
        if (!sameCreate(existing, normalized, prior)) {
          throw new AgentGrantConflictError("Agent grant id is already used by a different grant.");
        }
        return existing;
      }
      this.database
        .prepare(
          `INSERT INTO agent_grants
            (id, agent_id, household_id, issuer, subject, capabilities_json, created_at, expires_at, revoked_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          normalized.id,
          normalized.agentId,
          normalized.householdId,
          normalized.issuer,
          normalized.subject,
          JSON.stringify(normalized.capabilities),
          normalized.createdAt,
          normalized.expiresAt,
        );
      this.audit(
        normalized.householdId,
        "agent-grant.created",
        "agent_grant",
        normalized.id,
        normalized.createdAt,
        normalized.actor,
      );
      return {
        id: normalized.id,
        agentId: normalized.agentId,
        householdId: normalized.householdId,
        issuer: normalized.issuer,
        subject: normalized.subject,
        capabilities: normalized.capabilities,
        revokedAt: null,
        expiresAt: normalized.expiresAt === null ? null : new Date(normalized.expiresAt),
      };
    });
  }

  get(id: string): AgentGrant | null {
    const value = identifierValue(id, "Grant id");
    const row = this.database.prepare("SELECT * FROM agent_grants WHERE id = ?").get(value) as
      | Record<string, unknown>
      | undefined;
    return row === undefined ? null : agentGrantFromRow(row);
  }

  list(householdId: string): readonly AgentGrant[] {
    const household = identifierValue(householdId, "Household id");
    return this.database
      .prepare("SELECT * FROM agent_grants WHERE household_id = ? ORDER BY created_at DESC, id")
      .all(household)
      .map((row) => agentGrantFromRow(row as Record<string, unknown>));
  }

  revoke(input: RevokeAgentGrantInput): AgentGrant {
    const id = identifierValue(input.id, "Grant id");
    const householdId = identifierValue(input.householdId, "Household id");
    const revokedAt = instant(input.revokedAt, "Revoked at");
    const actor = actorValue(input.actor);
    return this.transaction(() => {
      const prior = this.database
        .prepare("SELECT * FROM agent_grants WHERE id = ? AND household_id = ?")
        .get(id, householdId) as Record<string, unknown> | undefined;
      if (prior === undefined) throw new RangeError("Agent grant was not found.");
      const existing = agentGrantFromRow(prior);
      if (existing.revokedAt !== null) {
        if (existing.revokedAt.toISOString() !== revokedAt) {
          throw new AgentGrantConflictError("Agent grant revocation is immutable.");
        }
        return existing;
      }
      this.database
        .prepare("UPDATE agent_grants SET revoked_at = ? WHERE id = ? AND household_id = ?")
        .run(revokedAt, id, householdId);
      this.audit(householdId, "agent-grant.revoked", "agent_grant", id, revokedAt, actor);
      return { ...existing, revokedAt: new Date(revokedAt) };
    });
  }
}

function validateCreate(input: CreateAgentGrantInput) {
  const id = identifierValue(input.id, "Grant id");
  const agentId = identifierValue(input.agentId, "Agent id");
  const householdId = identifierValue(input.householdId, "Household id");
  const issuer = boundedText(input.issuer, "Issuer");
  const subject = boundedText(input.subject, "Subject");
  const createdAt = instant(input.createdAt, "Created at");
  const expiresAt = input.expiresAt === null ? null : instant(input.expiresAt, "Expires at");
  if (expiresAt !== null && expiresAt <= createdAt)
    throw new TypeError("Expires at must follow created at.");
  const normalizedCapabilities = capabilityValues(input.capabilities);
  const actor = actorValue(input.actor);
  return {
    id,
    agentId,
    householdId,
    issuer,
    subject,
    createdAt,
    expiresAt,
    capabilities: normalizedCapabilities,
    actor,
  };
}

function sameCreate(
  existing: AgentGrant,
  input: ReturnType<typeof validateCreate>,
  row: Record<string, unknown>,
): boolean {
  return (
    existing.agentId === input.agentId &&
    existing.householdId === input.householdId &&
    existing.issuer === input.issuer &&
    existing.subject === input.subject &&
    row.created_at === input.createdAt &&
    JSON.stringify(existing.capabilities) === JSON.stringify(input.capabilities) &&
    existing.expiresAt?.toISOString() === (input.expiresAt ?? undefined) &&
    existing.revokedAt === null
  );
}

function agentGrantFromRow(row: Record<string, unknown>): AgentGrant {
  const id = identifierValue(row.id, "Grant id");
  const agentId = identifierValue(row.agent_id, "Agent id");
  const householdId = identifierValue(row.household_id, "Household id");
  const issuer = boundedText(row.issuer, "Issuer");
  const subject = boundedText(row.subject, "Subject");
  const createdAt = instant(row.created_at, "Created at");
  const expiresAt = row.expires_at === null ? null : instant(row.expires_at, "Expires at");
  const revokedAt = row.revoked_at === null ? null : instant(row.revoked_at, "Revoked at");
  const parsedCapabilities = parseCapabilities(row.capabilities_json);
  if (expiresAt !== null && expiresAt <= createdAt)
    throw new Error("Malformed agent grant expiry.");
  return {
    id,
    agentId,
    householdId,
    issuer,
    subject,
    capabilities: parsedCapabilities,
    revokedAt: revokedAt === null ? null : new Date(revokedAt),
    expiresAt: expiresAt === null ? null : new Date(expiresAt),
  };
}

function identifierValue(value: unknown, label: string): string {
  if (typeof value !== "string" || !identifier.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function boundedText(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 512 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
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

function actorValue(value: AgentGrantActor): AgentGrantActor {
  return Object.freeze({
    issuer: boundedText(value?.issuer, "Actor issuer"),
    subject: boundedText(value?.subject, "Actor subject"),
    ...(value?.agentId === undefined
      ? {}
      : { agentId: identifierValue(value.agentId, "Actor agent id") }),
    ...(value?.grantId === undefined
      ? {}
      : { grantId: identifierValue(value.grantId, "Actor grant id") }),
    ...(value?.credentialId === undefined
      ? {}
      : { credentialId: identifierValue(value.credentialId, "Actor credential id") }),
  });
}

function capabilityValues(value: readonly Capability[]): readonly Capability[] {
  if (!Array.isArray(value) || value.length === 0 || new Set(value).size !== value.length)
    throw new TypeError("Grant capabilities are invalid.");
  const result = [...value];
  if (result.some((item) => !capabilities.has(item)))
    throw new TypeError("Grant capabilities are invalid.");
  return Object.freeze(result.sort());
}

function parseCapabilities(value: unknown): readonly Capability[] {
  if (typeof value !== "string") throw new Error("Malformed agent grant capabilities.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Malformed agent grant capabilities.");
  }
  try {
    return capabilityValues(parsed as readonly Capability[]);
  } catch {
    throw new Error("Malformed agent grant capabilities.");
  }
}
