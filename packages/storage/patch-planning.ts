import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { GoalPolicyDto } from "../domain/src/goal-policy.ts";
import type { BudgetCategory, StrategyAllocation } from "../domain/src/household-strategy.ts";
import type { SetupObligationDto } from "../domain/src/setup.ts";

/** Added by the coordinated storage migration in migrations.ts. */
export const PATCH_PLANNING_MIGRATION_SQL = `
CREATE TABLE patch_planning_proposals (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  proposer_issuer TEXT NOT NULL,
  proposer_subject TEXT NOT NULL,
  session_id TEXT NOT NULL,
  source_revisions_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','applied','rejected')),
  created_at TEXT NOT NULL,
  expires_at TEXT,
  decided_at TEXT,
  reviewer_issuer TEXT,
  reviewer_subject TEXT,
  decision_request_id TEXT,
  PRIMARY KEY (household_id, id),
  UNIQUE (household_id, request_id)
);
CREATE INDEX patch_planning_proposals_inbox
  ON patch_planning_proposals(household_id, status, created_at DESC);
CREATE TRIGGER patch_planning_proposals_snapshot_immutable
  BEFORE UPDATE OF request_id,payload_hash,payload_json,proposer_issuer,proposer_subject,session_id,source_revisions_json,created_at,expires_at
  ON patch_planning_proposals
  BEGIN SELECT RAISE(ABORT, 'Patch proposal snapshots are immutable'); END;
CREATE TRIGGER patch_planning_proposals_no_delete
  BEFORE DELETE ON patch_planning_proposals
  BEGIN SELECT RAISE(ABORT, 'Patch proposal snapshots are permanent'); END;

CREATE TABLE patch_planning_receipts (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  result_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, request_id)
);
CREATE TRIGGER patch_planning_receipts_no_update
  BEFORE UPDATE ON patch_planning_receipts
  BEGIN SELECT RAISE(ABORT, 'Patch planning receipts are immutable'); END;
CREATE TRIGGER patch_planning_receipts_no_delete
  BEFORE DELETE ON patch_planning_receipts
  BEGIN SELECT RAISE(ABORT, 'Patch planning receipts are permanent'); END;

CREATE TABLE patch_session_edit_grants (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  session_id TEXT NOT NULL,
  resource_keys_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by_issuer TEXT,
  revoked_by_subject TEXT,
  PRIMARY KEY (household_id, id),
  UNIQUE (household_id, request_id)
);
CREATE INDEX patch_session_edit_grants_scope
  ON patch_session_edit_grants(household_id, issuer, subject, session_id, expires_at);
CREATE TRIGGER patch_session_edit_grants_immutable
  BEFORE UPDATE OF request_id,payload_hash,issuer,subject,session_id,resource_keys_json,created_at,expires_at
  ON patch_session_edit_grants
  BEGIN SELECT RAISE(ABORT, 'Patch session edit grant snapshots are immutable'); END;
CREATE TRIGGER patch_session_edit_grants_no_delete
  BEFORE DELETE ON patch_session_edit_grants
  BEGIN SELECT RAISE(ABORT, 'Patch session edit grants are permanent'); END;
`;

export type PatchPlanningIdentity = Readonly<{ issuer: string; subject: string }>;
export type PatchPlanningKind = "goal" | "budget-category" | "obligation";
export type PatchPlanningAction = Readonly<{
  kind: PatchPlanningKind;
  operation: "create" | "update";
  record:
    | GoalPolicyDto
    | Readonly<{ category: BudgetCategory; allocation: StrategyAllocation }>
    | SetupObligationDto;
  resourceId: string;
}>;
export type PatchPlanningSourceRevisions = Readonly<{
  goalPolicy: number | null;
  householdStrategy: number | null;
  setup: number | null;
}>;
export type PatchPlanningProposal = Readonly<{
  id: string;
  householdId: string;
  proposer: PatchPlanningIdentity;
  sessionId: string;
  action: PatchPlanningAction;
  sourceRevisions: PatchPlanningSourceRevisions;
  status: "pending" | "applied" | "rejected";
  createdAt: string;
  expiresAt: string | null;
  decidedAt?: string;
  decidedBy?: PatchPlanningIdentity;
}>;
export type CreatePatchPlanningProposalInput = Readonly<{
  proposalId: string;
  requestId: string;
  householdId: string;
  proposer: PatchPlanningIdentity;
  sessionId: string;
  action: PatchPlanningAction;
  sourceRevisions: PatchPlanningSourceRevisions;
  createdAt: string;
  expiresAt?: string | null;
}>;
export type PatchSessionEditGrant = Readonly<{
  id: string;
  householdId: string;
  user: PatchPlanningIdentity;
  sessionId: string;
  resourceKeys: readonly string[];
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
}>;
export type IssuePatchSessionEditGrantInput = Readonly<{
  grantId: string;
  requestId: string;
  householdId: string;
  user: PatchPlanningIdentity;
  sessionId: string;
  resourceKeys: readonly string[];
  createdAt: string;
  expiresAt: string;
}>;

export class PatchPlanningConflictError extends Error {
  override name = "PatchPlanningConflictError";
}
export class PatchPlanningNotFoundError extends Error {
  override name = "PatchPlanningNotFoundError";
}

type Audit = (
  householdId: string,
  action: string,
  entityType: string,
  entityId: string,
  createdAt: string,
  actor: PatchPlanningIdentity,
) => void;
type Hooks = Readonly<{ transaction<T>(work: () => T): T; audit: Audit }>;

export class PatchPlanningStore {
  private readonly database: DatabaseSync;
  private readonly transaction: Hooks["transaction"];
  private readonly audit: Audit;

  constructor(database: DatabaseSync, hooks: Hooks) {
    this.database = database;
    this.transaction = hooks.transaction;
    this.audit = hooks.audit;
  }

  createProposal(input: CreatePatchPlanningProposalInput): Readonly<{
    proposal: PatchPlanningProposal;
    replayed: boolean;
  }> {
    const normalized = normalizeProposalInput(input);
    const payloadHash = hashJson(normalized.snapshot);
    return this.transaction(() => {
      const receipt = this.receipt(
        normalized.householdId,
        normalized.requestId,
        "proposal.create",
        payloadHash,
      );
      if (receipt !== null) {
        const id = parseJson<{ id: string }>(receipt.result_json).id;
        return { proposal: this.requireProposal(normalized.householdId, id), replayed: true };
      }
      const existing = this.database
        .prepare("SELECT * FROM patch_planning_proposals WHERE household_id=? AND id=?")
        .get(normalized.householdId, normalized.proposalId) as Row | undefined;
      if (existing) throw new PatchPlanningConflictError("Proposal id is already used.");
      this.database
        .prepare(`INSERT INTO patch_planning_proposals
        (household_id,id,request_id,payload_hash,payload_json,proposer_issuer,proposer_subject,session_id,source_revisions_json,status,created_at,expires_at,decided_at,reviewer_issuer,reviewer_subject,decision_request_id)
        VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?,NULL,NULL,NULL,NULL)`)
        .run(
          normalized.householdId,
          normalized.proposalId,
          normalized.requestId,
          hashJson(normalized.action),
          JSON.stringify(normalized.action),
          normalized.proposer.issuer,
          normalized.proposer.subject,
          normalized.sessionId,
          JSON.stringify(normalized.sourceRevisions),
          normalized.createdAt,
          normalized.expiresAt,
        );
      const proposal = this.requireProposal(normalized.householdId, normalized.proposalId);
      this.storeReceipt(
        normalized.householdId,
        normalized.requestId,
        "proposal.create",
        payloadHash,
        { id: normalized.proposalId },
        normalized.createdAt,
      );
      this.audit(
        normalized.householdId,
        "patch-proposal.created",
        "patch_planning_proposal",
        proposal.id,
        normalized.createdAt,
        normalized.proposer,
      );
      return { proposal, replayed: false };
    });
  }

  getProposal(householdId: string, proposalId: string): PatchPlanningProposal | null {
    const row = this.database
      .prepare("SELECT * FROM patch_planning_proposals WHERE household_id=? AND id=?")
      .get(id(householdId, "Household id"), id(proposalId, "Proposal id")) as Row | undefined;
    return row ? proposalFromRow(row) : null;
  }

  listProposals(
    householdId: string,
    status?: PatchPlanningProposal["status"],
  ): readonly PatchPlanningProposal[] {
    const household = id(householdId, "Household id");
    const rows =
      status === undefined
        ? this.database
            .prepare(
              "SELECT * FROM patch_planning_proposals WHERE household_id=? ORDER BY created_at DESC,id",
            )
            .all(household)
        : this.database
            .prepare(
              "SELECT * FROM patch_planning_proposals WHERE household_id=? AND status=? ORDER BY created_at DESC,id",
            )
            .all(household, status);
    return rows.map((row) => proposalFromRow(row as Row));
  }

  decideProposal(
    input: Readonly<{
      householdId: string;
      proposalId: string;
      requestId: string;
      decision: "apply" | "reject";
      reviewer: PatchPlanningIdentity;
      decidedAt: string;
      expectedSourceRevisions: PatchPlanningSourceRevisions;
      apply?: (proposal: PatchPlanningProposal) => unknown;
    }>,
  ): Readonly<{ proposal: PatchPlanningProposal; result: unknown; replayed: boolean }> {
    const householdId = id(input.householdId, "Household id");
    const proposalId = id(input.proposalId, "Proposal id");
    const requestId = id(input.requestId, "Request id");
    const reviewer = identity(input.reviewer);
    const decidedAt = instant(input.decidedAt, "Decision time");
    const revisions = sourceRevisions(input.expectedSourceRevisions);
    if (input.decision === "apply" && typeof input.apply !== "function")
      throw new TypeError("Applying a proposal requires the authorized domain save callback.");
    const payload = { proposalId, decision: input.decision, reviewer, revisions };
    const payloadHash = hashJson(payload);
    return this.transaction(() => {
      const receipt = this.receipt(householdId, requestId, "proposal.decide", payloadHash);
      if (receipt !== null) {
        const stored = parseJson<{ proposalId: string; result: unknown }>(receipt.result_json);
        return {
          proposal: this.requireProposal(householdId, stored.proposalId),
          result: stored.result,
          replayed: true,
        };
      }
      const proposal = this.requireProposal(householdId, proposalId);
      if (proposal.status !== "pending")
        throw new PatchPlanningConflictError("Proposal is no longer pending.");
      if (!sameRevisions(proposal.sourceRevisions, revisions))
        throw new PatchPlanningConflictError(
          "Proposal source revisions changed; refresh before deciding.",
        );
      let result: unknown = null;
      if (input.decision === "apply") result = input.apply!(proposal);
      const boundedResult = result === null ? null : boundedJson(result, "Decision result", 16_384);
      const nextStatus = input.decision === "apply" ? "applied" : "rejected";
      this.database
        .prepare(
          `UPDATE patch_planning_proposals SET status=?,decided_at=?,reviewer_issuer=?,reviewer_subject=?,decision_request_id=? WHERE household_id=? AND id=? AND status='pending'`,
        )
        .run(
          nextStatus,
          decidedAt,
          reviewer.issuer,
          reviewer.subject,
          requestId,
          householdId,
          proposalId,
        );
      this.storeReceipt(
        householdId,
        requestId,
        "proposal.decide",
        payloadHash,
        { proposalId, result: boundedResult },
        decidedAt,
      );
      this.audit(
        householdId,
        `patch-proposal.${nextStatus}`,
        "patch_planning_proposal",
        proposalId,
        decidedAt,
        reviewer,
      );
      return {
        proposal: this.requireProposal(householdId, proposalId),
        result: boundedResult,
        replayed: false,
      };
    });
  }

  issueGrant(
    input: IssuePatchSessionEditGrantInput,
  ): Readonly<{ grant: PatchSessionEditGrant; replayed: boolean }> {
    const normalized = normalizeGrantInput(input);
    const payloadHash = hashJson(normalized.snapshot);
    return this.transaction(() => {
      const receipt = this.receipt(
        normalized.householdId,
        normalized.requestId,
        "grant.issue",
        payloadHash,
      );
      if (receipt !== null) {
        const stored = parseJson<{ id: string }>(receipt.result_json);
        return { grant: this.requireGrant(normalized.householdId, stored.id), replayed: true };
      }
      const duplicate = this.database
        .prepare("SELECT id FROM patch_session_edit_grants WHERE household_id=? AND id=?")
        .get(normalized.householdId, normalized.grantId);
      if (duplicate) throw new PatchPlanningConflictError("Grant id is already used.");
      this.database
        .prepare(`INSERT INTO patch_session_edit_grants
        (household_id,id,request_id,payload_hash,issuer,subject,session_id,resource_keys_json,created_at,expires_at,revoked_at,revoked_by_issuer,revoked_by_subject)
        VALUES(?,?,?,?,?,?,?,?,?,?,NULL,NULL,NULL)`)
        .run(
          normalized.householdId,
          normalized.grantId,
          normalized.requestId,
          payloadHash,
          normalized.user.issuer,
          normalized.user.subject,
          normalized.sessionId,
          JSON.stringify(normalized.resourceKeys),
          normalized.createdAt,
          normalized.expiresAt,
        );
      const grant = this.requireGrant(normalized.householdId, normalized.grantId);
      this.storeReceipt(
        normalized.householdId,
        normalized.requestId,
        "grant.issue",
        payloadHash,
        { id: normalized.grantId },
        normalized.createdAt,
      );
      this.audit(
        normalized.householdId,
        "patch-session-edit-grant.issued",
        "patch_session_edit_grant",
        grant.id,
        normalized.createdAt,
        normalized.user,
      );
      return { grant, replayed: false };
    });
  }

  revokeGrant(
    input: Readonly<{
      householdId: string;
      grantId: string;
      requestId: string;
      user: PatchPlanningIdentity;
      sessionId: string;
      revokedAt: string;
    }>,
  ): PatchSessionEditGrant {
    const householdId = id(input.householdId, "Household id");
    const grantId = id(input.grantId, "Grant id");
    const requestId = id(input.requestId, "Request id");
    const user = identity(input.user);
    const sessionId = id(input.sessionId, "Session id");
    const revokedAt = instant(input.revokedAt, "Revocation time");
    const payloadHash = hashJson({ grantId, user, sessionId });
    return this.transaction(() => {
      const receipt = this.receipt(householdId, requestId, "grant.revoke", payloadHash);
      if (receipt !== null) return this.requireGrant(householdId, grantId);
      const grant = this.requireGrant(householdId, grantId);
      if (
        grant.user.issuer !== user.issuer ||
        grant.user.subject !== user.subject ||
        grant.sessionId !== sessionId
      )
        throw new PatchPlanningNotFoundError("Session edit grant was not found.");
      if (grant.revokedAt !== null)
        throw new PatchPlanningConflictError("Session edit grant is already revoked.");
      this.database
        .prepare(
          `UPDATE patch_session_edit_grants SET revoked_at=?,revoked_by_issuer=?,revoked_by_subject=? WHERE household_id=? AND id=? AND revoked_at IS NULL`,
        )
        .run(revokedAt, user.issuer, user.subject, householdId, grantId);
      this.storeReceipt(
        householdId,
        requestId,
        "grant.revoke",
        payloadHash,
        { id: grantId },
        revokedAt,
      );
      this.audit(
        householdId,
        "patch-session-edit-grant.revoked",
        "patch_session_edit_grant",
        grantId,
        revokedAt,
        user,
      );
      return this.requireGrant(householdId, grantId);
    });
  }

  findActiveGrant(
    input: Readonly<{
      householdId: string;
      user: PatchPlanningIdentity;
      sessionId: string;
      resourceKey: string;
      now: string;
    }>,
  ): PatchSessionEditGrant | null {
    const householdId = id(input.householdId, "Household id");
    const user = identity(input.user);
    const sessionId = id(input.sessionId, "Session id");
    const resourceKey = resourceKeyValue(input.resourceKey);
    const now = instant(input.now, "Current time");
    const rows = this.database
      .prepare(`SELECT * FROM patch_session_edit_grants
      WHERE household_id=? AND issuer=? AND subject=? AND session_id=? AND revoked_at IS NULL AND expires_at>?
      ORDER BY created_at DESC,id`)
      .all(householdId, user.issuer, user.subject, sessionId, now) as Row[];
    for (const row of rows) {
      const grant = grantFromRow(row);
      if (grant.resourceKeys.includes(resourceKey)) return grant;
    }
    return null;
  }

  private receipt(
    householdId: string,
    requestId: string,
    operation: string,
    payloadHash: string,
  ): Row | null {
    const prior = this.database
      .prepare("SELECT * FROM patch_planning_receipts WHERE household_id=? AND request_id=?")
      .get(householdId, requestId) as Row | undefined;
    if (!prior) return null;
    if (prior.operation !== operation || prior.payload_hash !== payloadHash)
      throw new PatchPlanningConflictError(
        "Request id was already used with a different operation or payload.",
      );
    return prior;
  }
  private storeReceipt(
    householdId: string,
    requestId: string,
    operation: string,
    payloadHash: string,
    result: unknown,
    createdAt: string,
  ) {
    this.database
      .prepare(
        "INSERT INTO patch_planning_receipts(household_id,request_id,operation,payload_hash,result_json,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(householdId, requestId, operation, payloadHash, JSON.stringify(result), createdAt);
  }
  private requireProposal(householdId: string, proposalId: string) {
    const proposal = this.getProposal(householdId, proposalId);
    if (!proposal) throw new PatchPlanningNotFoundError("Patch proposal was not found.");
    return proposal;
  }
  private requireGrant(householdId: string, grantId: string) {
    const row = this.database
      .prepare("SELECT * FROM patch_session_edit_grants WHERE household_id=? AND id=?")
      .get(householdId, grantId) as Row | undefined;
    if (!row) throw new PatchPlanningNotFoundError("Session edit grant was not found.");
    return grantFromRow(row);
  }
}

type Row = Record<string, unknown>;
function normalizeProposalInput(input: CreatePatchPlanningProposalInput) {
  const householdId = id(input.householdId, "Household id");
  const proposalId = id(input.proposalId, "Proposal id");
  const requestId = id(input.requestId, "Request id");
  const proposer = identity(input.proposer);
  const sessionId = id(input.sessionId, "Session id");
  const action = actionValue(input.action);
  const sourceRevisionsValue = sourceRevisions(input.sourceRevisions);
  const createdAt = instant(input.createdAt, "Creation time");
  const expiresAt =
    input.expiresAt === undefined || input.expiresAt === null
      ? null
      : instant(input.expiresAt, "Expiry");
  if (expiresAt !== null && expiresAt <= createdAt)
    throw new TypeError("Proposal expiry must follow creation time.");
  const snapshot = {
    householdId,
    proposer,
    sessionId,
    action,
    sourceRevisions: sourceRevisionsValue,
  };
  return {
    householdId,
    proposalId,
    requestId,
    proposer,
    sessionId,
    action,
    sourceRevisions: sourceRevisionsValue,
    createdAt,
    expiresAt,
    snapshot,
  };
}
function normalizeGrantInput(input: IssuePatchSessionEditGrantInput) {
  const householdId = id(input.householdId, "Household id");
  const grantId = id(input.grantId, "Grant id");
  const requestId = id(input.requestId, "Request id");
  const user = identity(input.user);
  const sessionId = id(input.sessionId, "Session id");
  const resourceKeys = [...new Set(input.resourceKeys.map(resourceKeyValue))].sort();
  if (resourceKeys.length === 0 || resourceKeys.length > 32)
    throw new TypeError("Grant must contain 1 to 32 exact resources.");
  const createdAt = instant(input.createdAt, "Creation time");
  const expiresAt = instant(input.expiresAt, "Expiry");
  const lifetime = Date.parse(expiresAt) - Date.parse(createdAt);
  if (lifetime <= 0 || lifetime > 30 * 60_000)
    throw new TypeError("Patch edit grant expiry must be within the 30-minute session idle limit.");
  return {
    householdId,
    grantId,
    requestId,
    user,
    sessionId,
    resourceKeys,
    createdAt,
    expiresAt,
    snapshot: { householdId, user, sessionId, resourceKeys },
  };
}
function actionValue(value: PatchPlanningAction): PatchPlanningAction {
  if (
    !value ||
    !["goal", "budget-category", "obligation"].includes(value.kind) ||
    !["create", "update"].includes(value.operation)
  )
    throw new TypeError("Patch planning action is invalid.");
  const resourceId = id(value.resourceId, "Resource id");
  const record = boundedJson(value.record, "Proposal record", 24_576);
  if (!record || typeof record !== "object" || Array.isArray(record))
    throw new TypeError("Proposal record must be a typed object.");
  return {
    kind: value.kind,
    operation: value.operation,
    resourceId,
    record: record as PatchPlanningAction["record"],
  };
}
function proposalFromRow(row: Row): PatchPlanningProposal {
  const action = parseJson<PatchPlanningAction>(row.payload_json);
  if (hashJson(action) !== row.payload_hash)
    throw new Error("Patch proposal snapshot integrity check failed.");
  const status = row.status;
  if (status !== "pending" && status !== "applied" && status !== "rejected")
    throw new Error("Malformed proposal status.");
  const decidedBy =
    row.reviewer_issuer === null
      ? undefined
      : identity({
          issuer: stringValue(row.reviewer_issuer, "reviewer_issuer"),
          subject: stringValue(row.reviewer_subject, "reviewer_subject"),
        });
  const decidedAt =
    row.decided_at === null ? undefined : instant(row.decided_at, "Stored decision time");
  return {
    id: stringValue(row.id, "id"),
    householdId: stringValue(row.household_id, "household_id"),
    proposer: identity({
      issuer: stringValue(row.proposer_issuer, "proposer_issuer"),
      subject: stringValue(row.proposer_subject, "proposer_subject"),
    }),
    sessionId: stringValue(row.session_id, "session_id"),
    action: actionValue(action),
    sourceRevisions: sourceRevisions(
      parseJson<PatchPlanningSourceRevisions>(row.source_revisions_json),
    ),
    status,
    createdAt: instant(row.created_at, "Stored creation time"),
    expiresAt: row.expires_at === null ? null : instant(row.expires_at, "Stored expiry"),
    ...(decidedAt === undefined ? {} : { decidedAt }),
    ...(decidedBy === undefined ? {} : { decidedBy }),
  };
}
function grantFromRow(row: Row): PatchSessionEditGrant {
  return {
    id: stringValue(row.id, "id"),
    householdId: stringValue(row.household_id, "household_id"),
    user: identity({
      issuer: stringValue(row.issuer, "issuer"),
      subject: stringValue(row.subject, "subject"),
    }),
    sessionId: stringValue(row.session_id, "session_id"),
    resourceKeys: parseResourceKeys(row.resource_keys_json),
    createdAt: instant(row.created_at, "Stored creation time"),
    expiresAt: instant(row.expires_at, "Stored expiry"),
    revokedAt: row.revoked_at === null ? null : instant(row.revoked_at, "Stored revocation time"),
  };
}
function sourceRevisions(value: PatchPlanningSourceRevisions): PatchPlanningSourceRevisions {
  if (!value || typeof value !== "object") throw new TypeError("Source revisions are required.");
  for (const key of ["goalPolicy", "householdStrategy", "setup"] as const) {
    const revision = value[key];
    if (revision !== null && (!Number.isSafeInteger(revision) || revision < 0))
      throw new TypeError(`Invalid ${key} source revision.`);
  }
  return {
    goalPolicy: value.goalPolicy,
    householdStrategy: value.householdStrategy,
    setup: value.setup,
  };
}
function sameRevisions(left: PatchPlanningSourceRevisions, right: PatchPlanningSourceRevisions) {
  return (
    left.goalPolicy === right.goalPolicy &&
    left.householdStrategy === right.householdStrategy &&
    left.setup === right.setup
  );
}
function parseResourceKeys(value: unknown): readonly string[] {
  const keys = parseJson<unknown>(value);
  if (!Array.isArray(keys)) throw new Error("Malformed grant scope.");
  return [...new Set(keys.map(resourceKeyValue))].sort();
}
function resourceKeyValue(value: unknown): string {
  if (
    typeof value !== "string" ||
    value.length > 260 ||
    value.trim() !== value ||
    value.includes("*") ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError("Grant resource key is invalid.");
  const first = value.indexOf(":");
  const last = value.lastIndexOf(":");
  const kind = value.slice(0, first);
  const resourceId = value.slice(first + 1, last);
  const operation = value.slice(last + 1);
  if (
    first < 1 ||
    last <= first ||
    !["goal", "budget-category", "obligation"].includes(kind) ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(resourceId) ||
    !["create", "update"].includes(operation)
  )
    throw new TypeError("Planning resource key is invalid.");
  return value;
}
function identity(value: PatchPlanningIdentity): PatchPlanningIdentity {
  return {
    issuer: boundedText(value?.issuer, "Issuer"),
    subject: boundedText(value?.subject, "Subject"),
  };
}
function id(value: unknown, label: string): string {
  return boundedText(value, label, 128, /^[A-Za-z0-9][A-Za-z0-9._:-]*$/);
}
function boundedText(value: unknown, label: string, max = 256, pattern?: RegExp): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value) ||
    (pattern && !pattern.test(value))
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function instant(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    throw new TypeError(`${label} must be an ISO UTC instant.`);
  return value;
}
function boundedJson(value: unknown, label: string, maxBytes: number): unknown {
  let encoded: string;
  try {
    encoded = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must be serializable JSON.`);
  }
  if (encoded === undefined || new TextEncoder().encode(encoded).byteLength > maxBytes)
    throw new TypeError(`${label} exceeds the storage limit.`);
  return JSON.parse(encoded) as unknown;
}
function hashJson(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function parseJson<T = unknown>(value: unknown): T {
  if (typeof value !== "string") throw new Error("Malformed persisted Patch planning JSON.");
  return JSON.parse(value) as T;
}
function stringValue(value: unknown, field: string): string {
  if (typeof value !== "string") throw new Error(`Malformed Patch planning field ${field}.`);
  return value;
}
