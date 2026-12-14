import type { AuditActor } from "./index.ts";
import {
  parseSaveCreditCardStatementRequest,
  type CreditCardStatement,
  type SaveCreditCardStatementRequest,
} from "../domain/src/credit-card-statement.ts";

export type StoredCreditCardStatement = Readonly<{
  householdId: string;
  revision: number;
  statement: CreditCardStatement;
  createdAt: string;
  createdBy: AuditActor;
}>;
export type SaveCreditCardStatementInput = SaveCreditCardStatementRequest &
  Readonly<{ actor: AuditActor }>;
export type SaveCreditCardStatementResult = Readonly<{
  record: StoredCreditCardStatement;
  replayed: boolean;
}>;

export class CreditCardStatementRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;
  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Credit card statement revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "CreditCardStatementRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}
export class CreditCardStatementRequestConflictError extends Error {
  constructor() {
    super("Credit card statement request id was already used with a different payload or actor.");
    this.name = "CreditCardStatementRequestConflictError";
  }
}

type Row = Record<string, unknown>;
export type CreditCardStatementStoreDatabase = Readonly<{
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): unknown;
  };
}>;

export class CreditCardStatementStore {
  private readonly database: CreditCardStatementStoreDatabase;
  private readonly hooks: Readonly<{
    transaction<T>(work: () => T): T;
    timestamp(): string;
    audit(
      householdId: string,
      action: string,
      entityType: string,
      entityId: string,
      createdAt: string,
      actor: AuditActor,
    ): void;
  }>;
  constructor(
    database: CreditCardStatementStoreDatabase,
    hooks: Readonly<{
      transaction<T>(work: () => T): T;
      timestamp(): string;
      audit(
        householdId: string,
        action: string,
        entityType: string,
        entityId: string,
        createdAt: string,
        actor: AuditActor,
      ): void;
    }>,
  ) {
    this.database = database;
    this.hooks = hooks;
  }

  list(householdId: string): readonly StoredCreditCardStatement[] {
    const household = required(householdId, "Household id");
    return this.database
      .prepare(`SELECT s.household_id, s.account_id, s.revision, s.statement_json, s.created_at, s.created_by_issuer, s.created_by_subject
      FROM credit_card_statement_revisions s JOIN (
        SELECT household_id, account_id, MAX(revision) revision FROM credit_card_statement_revisions WHERE household_id=? GROUP BY household_id, account_id
      ) current ON current.household_id=s.household_id AND current.account_id=s.account_id AND current.revision=s.revision
      WHERE s.household_id=? ORDER BY s.account_id`)
      .all(household, household)
      .map((row) => fromRow(row as Row));
  }

  save(input: SaveCreditCardStatementInput): SaveCreditCardStatementResult {
    const { actor: rawActor, ...publicInput } = input;
    const request = parseSaveCreditCardStatementRequest(publicInput);
    const saveActor = normalizeActor(rawActor);
    const payload = JSON.stringify({
      householdId: request.householdId,
      expectedRevision: request.expectedRevision,
      statement: request.statement,
    });
    return this.hooks.transaction(() => {
      const receipt = this.database
        .prepare(
          `SELECT payload_json,actor_issuer,actor_subject,account_id,result_revision FROM credit_card_statement_requests WHERE household_id=? AND request_id=?`,
        )
        .get(request.householdId, request.requestId) as Row | undefined;
      if (receipt) {
        if (
          receipt.payload_json !== payload ||
          receipt.actor_issuer !== saveActor.issuer ||
          receipt.actor_subject !== saveActor.subject
        )
          throw new CreditCardStatementRequestConflictError();
        const row = this.database
          .prepare(
            `SELECT household_id,account_id,revision,statement_json,created_at,created_by_issuer,created_by_subject FROM credit_card_statement_revisions WHERE household_id=? AND account_id=? AND revision=?`,
          )
          .get(request.householdId, receipt.account_id, receipt.result_revision) as Row | undefined;
        if (!row) throw new Error("Credit card statement receipt references a missing revision.");
        return { record: fromRow(row), replayed: true };
      }
      const account = this.database
        .prepare("SELECT currency,kind FROM accounts WHERE household_id=? AND id=?")
        .get(request.householdId, request.statement.accountId) as Row | undefined;
      if (!account)
        throw new RangeError("Credit card statement account does not belong to this household.");
      if (account.kind !== "credit")
        throw new TypeError("Credit card statement requires a credit account.");
      if (account.currency !== request.statement.balance.currency)
        throw new TypeError("Credit card statement balance currency must match its account.");
      const latest = this.database
        .prepare(
          "SELECT MAX(revision) revision FROM credit_card_statement_revisions WHERE household_id=? AND account_id=?",
        )
        .get(request.householdId, request.statement.accountId) as Row | undefined;
      const actual = latest?.revision == null ? null : Number(latest.revision);
      if ((actual ?? 0) !== request.expectedRevision)
        throw new CreditCardStatementRevisionConflictError(request.expectedRevision, actual);
      const next = request.expectedRevision + 1;
      const now = this.hooks.timestamp();
      const record: StoredCreditCardStatement = {
        householdId: request.householdId,
        revision: next,
        statement: request.statement,
        createdAt: now,
        createdBy: saveActor,
      };
      this.database
        .prepare(
          `INSERT INTO credit_card_statement_revisions (household_id,account_id,revision,statement_json,created_at,created_by_issuer,created_by_subject) VALUES (?,?,?,?,?,?,?)`,
        )
        .run(
          request.householdId,
          request.statement.accountId,
          next,
          JSON.stringify(request.statement),
          now,
          saveActor.issuer,
          saveActor.subject,
        );
      this.database
        .prepare(
          `INSERT INTO credit_card_statement_requests (household_id,request_id,payload_json,actor_issuer,actor_subject,account_id,result_revision,created_at) VALUES (?,?,?,?,?,?,?,?)`,
        )
        .run(
          request.householdId,
          request.requestId,
          payload,
          saveActor.issuer,
          saveActor.subject,
          request.statement.accountId,
          next,
          now,
        );
      this.hooks.audit(
        request.householdId,
        "credit-card-statement.saved",
        "credit_card_statement",
        request.statement.accountId,
        now,
        saveActor,
      );
      return { record, replayed: false };
    });
  }
}

function fromRow(row: Row): StoredCreditCardStatement {
  const decoded: unknown = JSON.parse(String(row.statement_json));
  const statement = parseSaveCreditCardStatementRequest({
    householdId: String(row.household_id),
    expectedRevision: 0,
    requestId: "persisted",
    statement: decoded,
  }).statement;
  return {
    householdId: String(row.household_id),
    revision: Number(row.revision),
    statement,
    createdAt: String(row.created_at),
    createdBy: normalizeActor({
      issuer: String(row.created_by_issuer),
      subject: String(row.created_by_subject),
    }),
  };
}
function required(value: string, name: string): string {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`${name} is required.`);
  return value.trim();
}
function normalizeActor(value: AuditActor): AuditActor {
  return {
    issuer: required(value?.issuer, "Actor issuer"),
    subject: required(value?.subject, "Actor subject"),
  };
}
