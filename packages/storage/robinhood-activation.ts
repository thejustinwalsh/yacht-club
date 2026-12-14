import { createHash, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  buildRobinhoodActivation,
  InvalidRobinhoodActivationError,
  parseRobinhoodActivationReview,
  type RobinhoodActivationContext as DomainRobinhoodActivationContext,
  type RobinhoodActivationReview,
} from "../domain/src/robinhood-activation.ts";
import { parseRobinhoodActivityCsv } from "../domain/src/robinhood-activity.ts";
import type { InvestmentSaleAllocationDto } from "../domain/src/investment-dispositions.ts";
import { assertInvestmentLot, type InvestmentLotDto } from "../domain/src/investment-rules.ts";
import {
  parseSaveTaxLotMetadataRequest,
  type TaxLotMetadataDto,
} from "../domain/src/tax-lot-metadata.ts";
import {
  InvalidInvestmentDispositionsError,
  projectRemainingInvestmentLots,
} from "../domain/src/investment-dispositions.ts";
import type { AuditActor, SaveInvestmentLotInput, SaveTaxLotMetadataInput } from "./index.ts";

export const ROBINHOOD_ACTIVATION_MIGRATION_SQL = `
CREATE TABLE investment_sale_allocations (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  allocation_json TEXT NOT NULL,
  source_report_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(household_id,id),
  FOREIGN KEY(household_id,lot_id) REFERENCES investment_lots(household_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(household_id,source_report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT
);
CREATE INDEX investment_sale_allocations_by_lot ON investment_sale_allocations(household_id,lot_id);
CREATE TABLE robinhood_report_activations (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  report_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  review_digest TEXT NOT NULL,
  source_lot_count INTEGER NOT NULL CHECK(source_lot_count >= 0),
  active_lot_count INTEGER NOT NULL CHECK(active_lot_count >= 0),
  sale_count INTEGER NOT NULL CHECK(sale_count >= 0),
  PRIMARY KEY(household_id,report_id),
  UNIQUE(household_id,account_id),
  FOREIGN KEY(household_id,report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(account_id,household_id) REFERENCES accounts(id,household_id) ON DELETE RESTRICT
);
CREATE TABLE robinhood_activation_requests (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  request_id TEXT NOT NULL,
  review_digest TEXT NOT NULL,
  report_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(household_id,request_id),
  FOREIGN KEY(household_id,report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT
);
CREATE TRIGGER investment_sale_allocations_no_update BEFORE UPDATE ON investment_sale_allocations BEGIN SELECT RAISE(ABORT,'Robinhood sale allocations are immutable'); END;
CREATE TRIGGER investment_sale_allocations_no_delete BEFORE DELETE ON investment_sale_allocations BEGIN SELECT RAISE(ABORT,'Robinhood sale allocations are immutable'); END;
CREATE TRIGGER robinhood_report_activations_no_update BEFORE UPDATE ON robinhood_report_activations BEGIN SELECT RAISE(ABORT,'Robinhood activations are immutable'); END;
CREATE TRIGGER robinhood_report_activations_no_delete BEFORE DELETE ON robinhood_report_activations BEGIN SELECT RAISE(ABORT,'Robinhood activations are immutable'); END;
CREATE TRIGGER robinhood_activation_requests_no_update BEFORE UPDATE ON robinhood_activation_requests BEGIN SELECT RAISE(ABORT,'Robinhood activation receipts are immutable'); END;
CREATE TRIGGER robinhood_activation_requests_no_delete BEFORE DELETE ON robinhood_activation_requests BEGIN SELECT RAISE(ABORT,'Robinhood activation receipts are immutable'); END;
`;

/** Account-scoped reconciliation links use the immutable report CSV as their evidence. */
export const ROBINHOOD_RECONCILIATION_MIGRATION_SQL = `
DROP TRIGGER robinhood_report_activations_no_update;
DROP TRIGGER robinhood_report_activations_no_delete;
CREATE TABLE robinhood_report_activations_v39 (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  report_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  review_digest TEXT NOT NULL,
  source_lot_count INTEGER NOT NULL CHECK(source_lot_count >= 0),
  active_lot_count INTEGER NOT NULL CHECK(active_lot_count >= 0),
  sale_count INTEGER NOT NULL CHECK(sale_count >= 0),
  PRIMARY KEY(household_id,report_id),
  FOREIGN KEY(household_id,report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(account_id,household_id) REFERENCES accounts(id,household_id) ON DELETE RESTRICT
);
INSERT INTO robinhood_report_activations_v39 SELECT household_id,report_id,account_id,created_at,review_digest,source_lot_count,active_lot_count,sale_count FROM robinhood_report_activations;
DROP TABLE robinhood_report_activations;
ALTER TABLE robinhood_report_activations_v39 RENAME TO robinhood_report_activations;
CREATE INDEX robinhood_report_activations_by_account ON robinhood_report_activations(household_id,account_id,created_at,report_id);
CREATE TRIGGER robinhood_report_activations_no_update BEFORE UPDATE ON robinhood_report_activations BEGIN SELECT RAISE(ABORT,'Robinhood activations are immutable'); END;
CREATE TRIGGER robinhood_report_activations_no_delete BEFORE DELETE ON robinhood_report_activations BEGIN SELECT RAISE(ABORT,'Robinhood activations are immutable'); END;
CREATE TABLE robinhood_report_event_links (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  report_id TEXT NOT NULL,
  row INTEGER NOT NULL CHECK(row > 0),
  event_report_id TEXT NOT NULL,
  event_row INTEGER NOT NULL CHECK(event_row > 0),
  created_at TEXT NOT NULL,
  PRIMARY KEY(household_id,report_id,row),
  UNIQUE(household_id,report_id,event_report_id,event_row),
  FOREIGN KEY(household_id,report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(household_id,event_report_id) REFERENCES robinhood_pending_reports(household_id,id) ON DELETE RESTRICT
);
CREATE TRIGGER robinhood_report_event_links_no_update BEFORE UPDATE ON robinhood_report_event_links BEGIN SELECT RAISE(ABORT,'Robinhood source event links are immutable'); END;
CREATE TRIGGER robinhood_report_event_links_no_delete BEFORE DELETE ON robinhood_report_event_links BEGIN SELECT RAISE(ABORT,'Robinhood source event links are immutable'); END;
`;

export type RobinhoodActivation = Readonly<{
  reportId: string;
  accountId: string;
  createdAt: string;
  sourceLotCount: number;
  activeLotCount: number;
  saleCount: number;
}>;
export type ActivateRobinhoodReportInput = Readonly<{
  review: RobinhoodActivationReview;
  actor: AuditActor;
  createdAt: string;
}>;
type Callbacks = Readonly<{
  saveLot(input: SaveInvestmentLotInput): unknown;
  saveTaxMetadata(input: SaveTaxLotMetadataInput): unknown;
}>;
export class RobinhoodActivationConflictError extends Error {
  override name = "RobinhoodActivationConflictError";
}
export class RobinhoodActivationForbiddenError extends Error {
  override name = "RobinhoodActivationForbiddenError";
}
export class RobinhoodActivationInvalidError extends Error {
  override name = "RobinhoodActivationInvalidError";
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}
function activation(row: Record<string, unknown>): RobinhoodActivation {
  return {
    reportId: String(row.report_id),
    accountId: String(row.account_id),
    createdAt: String(row.created_at),
    sourceLotCount: Number(row.source_lot_count),
    activeLotCount: Number(row.active_lot_count),
    saleCount: Number(row.sale_count),
  };
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validText(v: unknown, label: string): string {
  if (typeof v !== "string" || !v.trim() || v.length > 128)
    throw new RobinhoodActivationInvalidError(`${label} is invalid.`);
  return v;
}
function allocationFromJson(value: unknown): InvestmentSaleAllocationDto {
  if (typeof value !== "string")
    throw new RobinhoodActivationConflictError("Stored sale allocation is malformed.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new RobinhoodActivationConflictError("Stored sale allocation is malformed.");
  }
  if (
    !isRecord(parsed) ||
    typeof parsed.id !== "string" ||
    typeof parsed.lotId !== "string" ||
    typeof parsed.soldOn !== "string" ||
    !isRecord(parsed.quantity) ||
    typeof parsed.quantity.atoms !== "string" ||
    typeof parsed.quantity.scale !== "number" ||
    !isRecord(parsed.allocatedCostBasis) ||
    typeof parsed.allocatedCostBasis.currency !== "string" ||
    typeof parsed.allocatedCostBasis.minor !== "string"
  )
    throw new RobinhoodActivationConflictError("Stored sale allocation is malformed.");
  return {
    id: parsed.id,
    lotId: parsed.lotId,
    soldOn: parsed.soldOn,
    quantity: { atoms: parsed.quantity.atoms, scale: parsed.quantity.scale },
    allocatedCostBasis: {
      currency: parsed.allocatedCostBasis.currency,
      minor: parsed.allocatedCostBasis.minor,
    },
  };
}
function lotFromJson(value: unknown): InvestmentLotDto {
  if (typeof value !== "string")
    throw new RobinhoodActivationConflictError("Committed acquisition lot is malformed.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new RobinhoodActivationConflictError("Committed acquisition lot is malformed.");
  }
  if (
    !isRecord(parsed) ||
    typeof parsed.id !== "string" ||
    typeof parsed.assetId !== "string" ||
    typeof parsed.acquiredOn !== "string" ||
    !isRecord(parsed.quantity) ||
    typeof parsed.quantity.atoms !== "string" ||
    typeof parsed.quantity.scale !== "number" ||
    !isRecord(parsed.costBasis) ||
    typeof parsed.costBasis.currency !== "string" ||
    typeof parsed.costBasis.minor !== "string"
  )
    throw new RobinhoodActivationConflictError("Committed acquisition lot is malformed.");
  const lot: InvestmentLotDto = {
    id: parsed.id,
    assetId: parsed.assetId,
    acquiredOn: parsed.acquiredOn,
    quantity: { atoms: parsed.quantity.atoms, scale: parsed.quantity.scale },
    costBasis: { currency: parsed.costBasis.currency, minor: parsed.costBasis.minor },
  };
  try {
    assertInvestmentLot(lot);
  } catch {
    throw new RobinhoodActivationConflictError("Committed acquisition lot is malformed.");
  }
  return lot;
}
function requestKey(kind: string, reportId: string, lotId: string): string {
  return `rh:${kind}:${digest(`${reportId}\u0000${lotId}`).slice(0, 64)}`;
}
function allocationKey(
  allocation: RobinhoodActivationReview["sales"][number]["allocations"][number],
): string {
  return "purchaseRow" in allocation
    ? `purchase:${allocation.purchaseRow}`
    : `lot:${allocation.existingLotId}`;
}
function legacyDigest(review: RobinhoodActivationReview): string | null {
  if (
    (review.matchedRows?.length ?? 0) > 0 ||
    (review.distinctRows?.length ?? 0) > 0 ||
    review.sales.some((sale) =>
      sale.allocations.some((allocation) => !("purchaseRow" in allocation)),
    )
  )
    return null;
  return digest(
    JSON.stringify({
      householdId: review.householdId,
      reportId: review.reportId,
      assetMappings: [...review.assetMappings].sort((a, b) =>
        a.instrument.localeCompare(b.instrument),
      ),
      ignoredRows: [...review.ignoredRows].sort((a, b) => a - b),
      sales: [...review.sales]
        .sort((a, b) => a.row - b.row)
        .map((sale) => ({
          row: sale.row,
          allocations: [...sale.allocations].sort((a, b) =>
            "purchaseRow" in a && "purchaseRow" in b ? a.purchaseRow - b.purchaseRow : 0,
          ),
        })),
    }),
  );
}
function parseMetadata(
  value: string,
  householdId: string,
  lotId: string,
  accountId: string,
  requestId: string,
  expectedRevision: number,
  actor: AuditActor,
): SaveTaxLotMetadataInput {
  let metadata: unknown;
  try {
    metadata = JSON.parse(value);
  } catch {
    throw new RobinhoodActivationConflictError("Existing lot metadata is malformed.");
  }
  try {
    return {
      ...parseSaveTaxLotMetadataRequest({ householdId, requestId, expectedRevision, metadata }),
      actor,
    };
  } catch {
    throw new RobinhoodActivationConflictError("Existing lot metadata is malformed or mis-scoped.");
  }
}

export class RobinhoodActivationStore {
  private readonly database: DatabaseSync;
  private readonly callbacks: Callbacks;
  constructor(database: DatabaseSync, callbacks: Callbacks) {
    this.database = database;
    this.callbacks = callbacks;
  }

  get(householdId: string, reportId: string): RobinhoodActivation | null {
    const row = this.database
      .prepare(
        `SELECT report_id,account_id,created_at,source_lot_count,active_lot_count,sale_count FROM robinhood_report_activations WHERE household_id=? AND report_id=?`,
      )
      .get(validText(householdId, "Household id"), validText(reportId, "Report id"));
    return isRecord(row) ? activation(row) : null;
  }

  /** Returns the account's previously committed source facts for a pending report. */
  getContext(householdId: string, reportId: string): DomainRobinhoodActivationContext {
    const household = validText(householdId, "Household id"),
      targetId = validText(reportId, "Report id");
    const target = this.database
      .prepare("SELECT account_id FROM robinhood_pending_reports WHERE household_id=? AND id=?")
      .get(household, targetId);
    if (!isRecord(target) || typeof target.account_id !== "string")
      throw new RobinhoodActivationInvalidError("Reviewed report is unavailable.");
    const reports = this.database
      .prepare(
        "SELECT activation.report_id,report.csv_text FROM robinhood_report_activations AS activation INNER JOIN robinhood_pending_reports AS report ON report.household_id=activation.household_id AND report.id=activation.report_id WHERE activation.household_id=? AND activation.account_id=? ORDER BY activation.created_at,activation.report_id",
      )
      .all(household, target.account_id);
    const events: DomainRobinhoodActivationContext["events"][number][] = [];
    const lots: InvestmentLotDto[] = [];
    const allocations: InvestmentSaleAllocationDto[] = [];
    const linkedAliases = new Set<string>();
    for (const row of reports) {
      if (!isRecord(row) || typeof row.report_id !== "string" || typeof row.csv_text !== "string")
        throw new RobinhoodActivationConflictError("Committed report context is malformed.");
      const originReportId = row.report_id;
      for (const link of this.database
        .prepare(
          "SELECT row FROM robinhood_report_event_links WHERE household_id=? AND report_id=?",
        )
        .all(household, originReportId)) {
        if (isRecord(link) && typeof link.row === "number")
          linkedAliases.add(`${originReportId}\u0000${link.row}`);
      }
      const preview = parseRobinhoodActivityCsv(row.csv_text);
      if (
        preview.issues.some(
          (issue) =>
            preview.rows.find((source) => source.row === issue.row)?.kind !== "needs-review",
        )
      )
        throw new RobinhoodActivationConflictError(
          "Committed source report cannot be parsed safely.",
        );
      for (const activity of preview.rows) {
        if (linkedAliases.has(`${originReportId}\u0000${activity.row}`)) continue;
        if (events.length >= 10_000)
          throw new RobinhoodActivationInvalidError(
            "Account reconciliation context exceeds 10,000 source events.",
          );
        let assetId: string | null = null;
        if (activity.kind === "buy") {
          const lot = this.database
            .prepare("SELECT lot_json FROM investment_lots WHERE household_id=? AND id=?")
            .get(household, `${originReportId}:row:${activity.row}`);
          if (!isRecord(lot) || typeof lot.lot_json !== "string")
            throw new RobinhoodActivationConflictError("Committed acquisition lot is unavailable.");
          const originalLot = lotFromJson(lot.lot_json);
          assetId = originalLot.assetId;
          lots.push(originalLot);
        }
        events.push({ reportId: originReportId, row: activity.row, activity, assetId });
      }
      const savedAllocations = this.database
        .prepare(
          "SELECT allocation_json FROM investment_sale_allocations WHERE household_id=? AND source_report_id=?",
        )
        .all(household, originReportId);
      for (const saved of savedAllocations) {
        if (!isRecord(saved))
          throw new RobinhoodActivationConflictError("Committed sale allocation is malformed.");
        const allocation = allocationFromJson(saved.allocation_json);
        allocations.push(allocation);
        const lot = this.database
          .prepare("SELECT asset_id FROM investment_lots WHERE household_id=? AND id=?")
          .get(household, allocation.lotId);
        const salePrefix = `${originReportId}:sale:`;
        const match = allocation.id.startsWith(salePrefix)
          ? /^(\d+):lot:/.exec(allocation.id.slice(salePrefix.length))
          : null;
        if (isRecord(lot) && typeof lot.asset_id === "string" && match) {
          const event = events.find(
            (item) => item.reportId === originReportId && item.row === Number(match[1]),
          );
          if (event) {
            const existing = event.assetId;
            if (existing !== null && existing !== lot.asset_id)
              throw new RobinhoodActivationConflictError(
                "Committed sale spans inconsistent assets.",
              );
            const index = events.indexOf(event);
            events[index] = { ...event, assetId: lot.asset_id };
          }
        }
      }
    }
    return { events, lots, allocations };
  }

  activate(input: ActivateRobinhoodReportInput): RobinhoodActivation {
    const review = parseRobinhoodActivationReview(input?.review);
    const household = validText(review.householdId, "Household id"),
      reportId = validText(review.reportId, "Report id");
    const requestId = validText(review.requestId, "Request id");
    const actor = input.actor;
    if (!actor || typeof actor.issuer !== "string" || typeof actor.subject !== "string")
      throw new RobinhoodActivationForbiddenError("Household editor access is required.");
    const issuer = validText(actor.issuer, "Actor issuer"),
      subject = validText(actor.subject, "Actor subject");
    const createdAt = input.createdAt;
    if (typeof createdAt !== "string" || !Number.isFinite(Date.parse(createdAt)))
      throw new RobinhoodActivationInvalidError("Created time is invalid.");
    const canonicalReview = JSON.stringify({
      householdId: review.householdId,
      reportId: review.reportId,
      assetMappings: [...review.assetMappings].sort((a, b) =>
        a.instrument.localeCompare(b.instrument),
      ),
      ignoredRows: [...review.ignoredRows].sort((a, b) => a - b),
      matchedRows: [...(review.matchedRows ?? [])].sort((a, b) => a.row - b.row),
      distinctRows: [...(review.distinctRows ?? [])].sort((a, b) => a - b),
      sales: [...review.sales]
        .sort((a, b) => a.row - b.row)
        .map((s) => ({
          row: s.row,
          allocations: [...s.allocations].sort((a, b) =>
            allocationKey(a).localeCompare(allocationKey(b)),
          ),
        })),
    });
    const reviewDigest = digest(canonicalReview);
    const legacyReviewDigest = legacyDigest(review);
    this.database.exec("BEGIN IMMEDIATE");
    try {
      const membership = this.database
        .prepare(
          "SELECT role FROM household_memberships WHERE household_id=? AND issuer=? AND subject=?",
        )
        .get(household, issuer, subject);
      if (!isRecord(membership) || !["owner", "editor"].includes(String(membership.role)))
        throw new RobinhoodActivationForbiddenError("Household editor access is required.");
      const report = this.database
        .prepare(
          "SELECT account_id,csv_text FROM robinhood_pending_reports WHERE household_id=? AND id=?",
        )
        .get(household, reportId);
      if (
        !isRecord(report) ||
        typeof report.account_id !== "string" ||
        typeof report.csv_text !== "string"
      )
        throw new RobinhoodActivationInvalidError("Reviewed report is unavailable.");
      const accountId = report.account_id;
      const account = this.database
        .prepare("SELECT kind,currency FROM accounts WHERE household_id=? AND id=?")
        .get(household, accountId);
      if (!isRecord(account) || account.kind !== "investment" || account.currency !== "USD")
        throw new RobinhoodActivationInvalidError("A USD investment account is required.");
      const receipt = this.database
        .prepare(
          "SELECT review_digest,report_id FROM robinhood_activation_requests WHERE household_id=? AND request_id=?",
        )
        .get(household, requestId);
      if (receipt) {
        if (!isRecord(receipt))
          throw new RobinhoodActivationConflictError("Activation receipt is malformed.");
        if (
          (receipt.review_digest !== reviewDigest &&
            receipt.review_digest !== legacyReviewDigest) ||
          receipt.report_id !== reportId
        )
          throw new RobinhoodActivationConflictError(
            "Request id was already used with a different review.",
          );
        const replay = this.get(household, reportId);
        if (!replay)
          throw new RobinhoodActivationConflictError("Activation receipt is unavailable.");
        this.database.exec("COMMIT");
        return replay;
      }
      const existingActivation = this.database
        .prepare(
          "SELECT report_id,account_id,created_at,review_digest,source_lot_count,active_lot_count,sale_count FROM robinhood_report_activations WHERE household_id=? AND report_id=?",
        )
        .get(household, reportId);
      if (isRecord(existingActivation)) {
        if (
          existingActivation.review_digest !== reviewDigest &&
          existingActivation.review_digest !== legacyReviewDigest
        )
          throw new RobinhoodActivationConflictError(
            "This report was activated with a different review.",
          );
        this.database
          .prepare("INSERT INTO robinhood_activation_requests VALUES(?,?,?,?,?)")
          .run(household, requestId, reviewDigest, reportId, createdAt);
        this.database.exec("COMMIT");
        return activation(existingActivation);
      }
      const priorAccount = this.database
        .prepare(
          "SELECT COUNT(*) AS count FROM robinhood_report_activations WHERE household_id=? AND account_id=?",
        )
        .get(household, accountId);
      const priorMetadata = this.database
        .prepare(
          "SELECT 1 FROM tax_lot_metadata_revisions WHERE household_id=? AND account_id=? LIMIT 1",
        )
        .get(household, accountId);
      const hasPriorReports = isRecord(priorAccount) && Number(priorAccount.count) > 0;
      if (!hasPriorReports && priorMetadata)
        throw new RobinhoodActivationConflictError(
          "Existing account tax-lot metadata must be reconciled before the first Robinhood import.",
        );
      const preview = parseRobinhoodActivityCsv(report.csv_text);
      const context = this.getContext(household, reportId);
      const built = buildRobinhoodActivation({ reportId, preview, review, context });
      const priorProjection = projectRemainingInvestmentLots(context);
      const remaining = projectRemainingInvestmentLots({
        lots: [...context.lots, ...built.lots],
        allocations: [...context.allocations, ...built.allocations],
      }).remainingLots;
      const knownLots = new Set(context.lots.map((lot) => lot.id));
      const priorRemaining = new Map(priorProjection.remainingLots.map((lot) => [lot.id, lot]));
      const allocationTargets = new Set(
        built.allocations.map((allocation) => allocation.lotId).filter((id) => knownLots.has(id)),
      );
      for (const lotId of allocationTargets) {
        const current = this.database
          .prepare(
            "SELECT revision,account_id,metadata_json FROM tax_lot_metadata_revisions WHERE household_id=? AND lot_id=? ORDER BY revision DESC LIMIT 1",
          )
          .get(household, lotId);
        if (!isRecord(current)) continue;
        const before = priorRemaining.get(lotId);
        if (
          typeof current.revision !== "number" ||
          typeof current.account_id !== "string" ||
          current.account_id !== accountId ||
          typeof current.metadata_json !== "string" ||
          !before
        )
          throw new RobinhoodActivationConflictError(
            "Existing lot metadata is not attributed to this account.",
          );
        const priorMetadata = parseMetadata(
          current.metadata_json,
          household,
          lotId,
          accountId,
          requestKey("metadata-check", reportId, lotId),
          current.revision,
          actor,
        );
        if (
          priorMetadata.metadata.lotId !== lotId ||
          priorMetadata.metadata.accountId !== accountId ||
          priorMetadata.metadata.adjustedCostBasis.currency !== before.costBasis.currency ||
          priorMetadata.metadata.adjustedCostBasis.minor !== before.costBasis.minor
        )
          throw new RobinhoodActivationConflictError(
            "Sale allocation conflicts with adjusted acquisition-basis evidence.",
          );
      }
      for (const lot of built.lots) {
        const raw = this.database
          .prepare(`SELECT lot.id,EXISTS(SELECT 1 FROM tax_lot_metadata_revisions AS metadata WHERE metadata.household_id=lot.household_id AND metadata.lot_id=lot.id) AS attributed
          FROM investment_lots AS lot WHERE lot.household_id=? AND lot.asset_id=?`)
          .all(household, lot.assetId);
        if (
          raw.some(
            (row) =>
              isRecord(row) &&
              typeof row.id === "string" &&
              !knownLots.has(row.id) &&
              Number(row.attributed) === 0,
          )
        )
          throw new RobinhoodActivationConflictError(
            "An existing holding has no account attribution and cannot be matched safely.",
          );
      }
      for (const lot of built.lots)
        this.callbacks.saveLot({
          householdId: household,
          lot,
          actor,
          requestId: requestKey("lot", reportId, lot.id),
        });
      for (const allocation of built.allocations)
        this.database
          .prepare(
            "INSERT INTO investment_sale_allocations(household_id,id,lot_id,allocation_json,source_report_id,created_at) VALUES(?,?,?,?,?,?)",
          )
          .run(
            household,
            allocation.id,
            allocation.lotId,
            JSON.stringify(allocation),
            reportId,
            createdAt,
          );
      for (const matched of review.matchedRows ?? [])
        this.database
          .prepare(
            "INSERT INTO robinhood_report_event_links(household_id,report_id,row,event_report_id,event_row,created_at) VALUES(?,?,?,?,?,?)",
          )
          .run(household, reportId, matched.row, matched.reportId, matched.sourceRow, createdAt);

      const oldRemaining = priorRemaining;
      const newLots = new Set(built.lots.map((lot) => lot.id));
      const updatedExisting = remaining.filter(
        (lot) =>
          knownLots.has(lot.id) &&
          allocationTargets.has(lot.id) &&
          JSON.stringify(oldRemaining.get(lot.id)) !== JSON.stringify(lot),
      );
      for (const lot of remaining)
        if (newLots.has(lot.id))
          this.callbacks.saveTaxMetadata({
            householdId: household,
            requestId: requestKey("tax", reportId, lot.id),
            expectedRevision: 0,
            actor,
            metadata: {
              lotId: lot.id,
              accountId,
              assetTaxProfile: "unknown",
              adjustedCostBasis: lot.costBasis,
              source: "Reviewed Robinhood activity",
              holdingPeriodEvidence: null,
            },
          });
      for (const lot of updatedExisting) {
        const current = this.database
          .prepare(
            "SELECT revision,account_id,metadata_json FROM tax_lot_metadata_revisions WHERE household_id=? AND lot_id=? ORDER BY revision DESC LIMIT 1",
          )
          .get(household, lot.id);
        let expectedRevision = 0;
        let profile: TaxLotMetadataDto["assetTaxProfile"] = "unknown";
        let source = "Reviewed Robinhood activity";
        let holdingPeriodEvidence: TaxLotMetadataDto["holdingPeriodEvidence"] = null;
        if (isRecord(current)) {
          if (
            typeof current.revision !== "number" ||
            typeof current.account_id !== "string" ||
            current.account_id !== accountId ||
            typeof current.metadata_json !== "string"
          )
            throw new RobinhoodActivationConflictError(
              "Existing lot metadata is not attributed to this account.",
            );
          expectedRevision = current.revision;
          const priorMetadata = parseMetadata(
            current.metadata_json,
            household,
            lot.id,
            accountId,
            requestKey("metadata-check", reportId, lot.id),
            expectedRevision,
            actor,
          );
          if (
            priorMetadata.metadata.lotId !== lot.id ||
            priorMetadata.metadata.accountId !== accountId
          )
            throw new RobinhoodActivationConflictError("Existing lot metadata is mis-scoped.");
          const before = oldRemaining.get(lot.id);
          if (
            !before ||
            priorMetadata.metadata.adjustedCostBasis.currency !== before.costBasis.currency ||
            priorMetadata.metadata.adjustedCostBasis.minor !== before.costBasis.minor
          )
            throw new RobinhoodActivationConflictError(
              "Sale allocation conflicts with adjusted acquisition-basis evidence.",
            );
          profile = priorMetadata.metadata.assetTaxProfile;
          source = priorMetadata.metadata.source;
          holdingPeriodEvidence = priorMetadata.metadata.holdingPeriodEvidence;
        }
        const metadataRequest = parseMetadata(
          JSON.stringify({
            lotId: lot.id,
            accountId,
            assetTaxProfile: profile,
            adjustedCostBasis: lot.costBasis,
            source,
            holdingPeriodEvidence,
          }),
          household,
          lot.id,
          accountId,
          requestKey("tax", reportId, lot.id),
          expectedRevision,
          actor,
        );
        this.callbacks.saveTaxMetadata(metadataRequest);
      }
      this.database
        .prepare("INSERT INTO robinhood_report_activations VALUES(?,?,?,?,?,?,?,?)")
        .run(
          household,
          reportId,
          accountId,
          createdAt,
          reviewDigest,
          built.lots.length,
          remaining.length,
          preview.rows.filter(
            (row) =>
              row.kind === "sell" && !(review.matchedRows ?? []).some((m) => m.row === row.row),
          ).length,
        );
      this.database
        .prepare("INSERT INTO robinhood_activation_requests VALUES(?,?,?,?,?)")
        .run(household, requestId, reviewDigest, reportId, createdAt);
      this.database
        .prepare(
          "INSERT INTO audit_events(id,household_id,action,entity_type,entity_id,created_at,actor_issuer,actor_subject) VALUES(?,?,?,?,?,?,?,?)",
        )
        .run(
          randomUUID(),
          household,
          "activated",
          "robinhood-report",
          reportId,
          createdAt,
          issuer,
          subject,
        );
      const result = this.get(household, reportId);
      if (!result) throw new Error("Activation was not persisted.");
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.database.isTransaction) this.database.exec("ROLLBACK");
      if (
        error instanceof RobinhoodActivationConflictError ||
        error instanceof RobinhoodActivationForbiddenError ||
        error instanceof RobinhoodActivationInvalidError
      )
        throw error;
      if (
        error instanceof InvalidRobinhoodActivationError ||
        error instanceof InvalidInvestmentDispositionsError
      )
        throw new RobinhoodActivationInvalidError("Activity review is invalid.");
      throw error;
    }
  }
}
