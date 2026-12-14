import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  parseRobinhoodActivityCsv,
  ROBINHOOD_ACTIVITY_MAX_BYTES,
} from "../domain/src/robinhood-activity.ts";
import type { AuditActor } from "./index.ts";

export const ROBINHOOD_REPORTS_MIGRATION_SQL = `
CREATE TABLE robinhood_pending_reports (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  parsed_rows INTEGER NOT NULL CHECK(parsed_rows > 0),
  issue_count INTEGER NOT NULL CHECK(issue_count >= 0),
  source_digest TEXT NOT NULL,
  csv_text TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY(household_id,id),
  UNIQUE(account_id,source_digest),
  FOREIGN KEY(account_id,household_id) REFERENCES accounts(id,household_id) ON DELETE RESTRICT
);
CREATE INDEX robinhood_pending_reports_newest ON robinhood_pending_reports(household_id,created_at DESC,id DESC);
CREATE TABLE robinhood_report_requests (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  payload_digest TEXT NOT NULL,
  report_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(household_id,request_id),
  FOREIGN KEY(household_id,report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT
);
CREATE TRIGGER robinhood_report_requests_no_update BEFORE UPDATE ON robinhood_report_requests BEGIN SELECT RAISE(ABORT,'Robinhood request receipts are immutable'); END;
CREATE TRIGGER robinhood_report_requests_no_delete BEFORE DELETE ON robinhood_report_requests BEGIN SELECT RAISE(ABORT,'Robinhood request receipts are immutable'); END;
CREATE TRIGGER robinhood_pending_reports_no_update BEFORE UPDATE ON robinhood_pending_reports BEGIN SELECT RAISE(ABORT,'Robinhood source reports are immutable'); END;
CREATE TRIGGER robinhood_pending_reports_no_delete BEFORE DELETE ON robinhood_pending_reports BEGIN SELECT RAISE(ABORT,'Robinhood source reports are immutable'); END;
`;

export type RobinhoodReportMeta = Readonly<{
  id: string;
  accountId: string;
  fileName: string;
  createdAt: string;
  parsedRows: number;
  issueCount: number;
  sourceDigest: string;
}>;
export type RobinhoodReportDetail = RobinhoodReportMeta & Readonly<{ csvText: string }>;
export type SaveRobinhoodReport = Readonly<{
  householdId: string;
  accountId: string;
  requestId: string;
  fileName: string;
  csvText: string;
  actor: AuditActor;
  createdAt: string;
}>;

export class RobinhoodReportsConflictError extends Error {
  override name = "RobinhoodReportsConflictError";
}
export class RobinhoodReportsForbiddenError extends Error {
  override name = "RobinhoodReportsForbiddenError";
}
export class RobinhoodReportsInvalidError extends Error {
  override name = "RobinhoodReportsInvalidError";
}

function value(v: unknown, label: string, max = 128): string {
  if (
    typeof v !== "string" ||
    !v ||
    v.trim() !== v ||
    v.length > max ||
    Array.from(v).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    throw new RobinhoodReportsInvalidError(`${label} is invalid.`);
  return v;
}
function instant(v: unknown): string {
  if (typeof v !== "string" || !Number.isFinite(Date.parse(v)) || !/^\d{4}-\d\d-\d\dT/.test(v))
    throw new RobinhoodReportsInvalidError("Created time is invalid.");
  return v;
}
function hash(v: string): string {
  return createHash("sha256").update(v, "utf8").digest("hex");
}
function meta(row: Record<string, unknown>): RobinhoodReportMeta {
  return {
    id: String(row.id),
    accountId: String(row.account_id),
    fileName: String(row.file_name),
    createdAt: String(row.created_at),
    parsedRows: Number(row.parsed_rows),
    issueCount: Number(row.issue_count),
    sourceDigest: String(row.source_digest),
  };
}

export class RobinhoodReportsStore {
  private readonly database: DatabaseSync;
  constructor(database: DatabaseSync) {
    this.database = database;
  }
  list(householdId: string): readonly RobinhoodReportMeta[] {
    const household = value(householdId, "Household id");
    return this.database
      .prepare(
        `SELECT id,account_id,file_name,created_at,parsed_rows,issue_count,source_digest FROM robinhood_pending_reports WHERE household_id=? ORDER BY created_at DESC,id DESC LIMIT 100`,
      )
      .all(household)
      .map(meta);
  }
  get(householdId: string, reportId: string): RobinhoodReportDetail | null {
    const row = this.database
      .prepare(
        `SELECT id,account_id,file_name,created_at,parsed_rows,issue_count,source_digest,csv_text FROM robinhood_pending_reports WHERE household_id=? AND id=?`,
      )
      .get(value(householdId, "Household id"), value(reportId, "Report id"));
    return row ? { ...meta(row), csvText: String(row.csv_text) } : null;
  }
  save(input: SaveRobinhoodReport): RobinhoodReportDetail {
    const household = value(input.householdId, "Household id"),
      account = value(input.accountId, "Account id"),
      request = value(input.requestId, "Request id"),
      file = value(input.fileName, "File name", 160),
      csv = input.csvText,
      created = instant(input.createdAt);
    if (typeof csv !== "string" || Buffer.byteLength(csv, "utf8") > ROBINHOOD_ACTIVITY_MAX_BYTES)
      throw new RobinhoodReportsInvalidError("CSV exceeds the supported size.");
    const actor = input.actor;
    if (!actor || typeof actor.issuer !== "string" || typeof actor.subject !== "string")
      throw new RobinhoodReportsForbiddenError("Household editor access is required.");
    const issuer = value(actor.issuer, "Actor issuer"),
      subject = value(actor.subject, "Actor subject");
    const preview = parseRobinhoodActivityCsv(csv);
    if (preview.rows.length === 0)
      throw new RobinhoodReportsInvalidError("CSV has no reviewable activity rows.");
    const digest = hash(csv),
      payloadDigest = hash(JSON.stringify([account, file, csv]));
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const membership = this.database
        .prepare(
          `SELECT role FROM household_memberships WHERE household_id=? AND issuer=? AND subject=?`,
        )
        .get(household, issuer, subject);
      if (!membership || !(membership.role === "owner" || membership.role === "editor"))
        throw new RobinhoodReportsForbiddenError("Household editor access is required.");
      const acct = this.database
        .prepare(`SELECT kind,currency FROM accounts WHERE household_id=? AND id=?`)
        .get(household, account);
      if (!acct || acct.kind !== "investment" || acct.currency !== "USD")
        throw new RobinhoodReportsInvalidError(
          "A USD investment account in this household is required.",
        );
      const prior = this.database
        .prepare(
          `SELECT payload_digest,report_id FROM robinhood_report_requests WHERE household_id=? AND request_id=?`,
        )
        .get(household, request);
      if (prior) {
        if (prior.payload_digest !== payloadDigest)
          throw new RobinhoodReportsConflictError(
            "Request id was already used with different report data.",
          );
        const found = this.get(household, String(prior.report_id));
        if (!found) throw new RobinhoodReportsConflictError("Saved report receipt is unavailable.");
        this.database.exec("COMMIT");
        return found;
      }
      const existing = this.database
        .prepare(`SELECT id FROM robinhood_pending_reports WHERE account_id=? AND source_digest=?`)
        .get(account, digest);
      const id = String(existing?.id ?? randomUUID());
      if (!existing) {
        this.database
          .prepare(
            `INSERT INTO robinhood_pending_reports(household_id,id,account_id,file_name,created_at,parsed_rows,issue_count,source_digest,csv_text,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            household,
            id,
            account,
            file,
            created,
            preview.rows.length,
            preview.issues.length,
            digest,
            csv,
            issuer,
            subject,
          );
      }
      this.database
        .prepare(
          `INSERT INTO robinhood_report_requests(household_id,request_id,payload_digest,report_id,created_at) VALUES(?,?,?,?,?)`,
        )
        .run(household, request, payloadDigest, id, created);
      this.database
        .prepare(
          `INSERT INTO audit_events(id,household_id,action,entity_type,entity_id,created_at,actor_issuer,actor_subject) VALUES(?,?,?,?,?,?,?,?)`,
        )
        .run(
          randomUUID(),
          household,
          "saved",
          "robinhood-pending-report",
          id,
          created,
          issuer,
          subject,
        );
      const report = this.get(household, id);
      if (!report) throw new Error("Saved report was not found.");
      this.database.exec("COMMIT");
      return report;
    } catch (error) {
      this.database.exec("ROLLBACK");
      throw error;
    }
  }
}
