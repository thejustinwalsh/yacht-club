import type { ChargeCategoryProvenance } from "../domain/src/charge-categories.ts";

/** Root-owned migration can install this SQL without importing private provider records. */
export const CHARGE_CATEGORY_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS charge_category_assignment_revisions (
  household_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_revision INTEGER NOT NULL CHECK (source_revision > 0),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('purchase', 'refund')),
  assignment_revision INTEGER NOT NULL CHECK (assignment_revision > 0),
  category_id TEXT,
  provenance TEXT NOT NULL CHECK (provenance IN ('human', 'model', 'rule')),
  merchant_key TEXT,
  classifier_version TEXT,
  rule_revision INTEGER,
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, source_id, source_revision, assignment_revision)
);
CREATE INDEX IF NOT EXISTS charge_category_source_current
  ON charge_category_assignment_revisions(household_id, source_id, source_revision, assignment_revision DESC);
CREATE INDEX IF NOT EXISTS charge_category_confirmed_merchant
  ON charge_category_assignment_revisions(household_id, merchant_key, created_at DESC)
  WHERE provenance = 'human' AND category_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS charge_category_merchant_rule_revisions (
  household_id TEXT NOT NULL,
  merchant_key TEXT NOT NULL,
  rule_revision INTEGER NOT NULL CHECK (rule_revision > 0),
  category_id TEXT,
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, merchant_key, rule_revision)
);
CREATE INDEX IF NOT EXISTS charge_category_merchant_rule_current
  ON charge_category_merchant_rule_revisions(household_id, merchant_key, rule_revision DESC);
CREATE TABLE IF NOT EXISTS charge_category_assignment_requests (
  household_id TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_revision INTEGER NOT NULL,
  assignment_revision INTEGER NOT NULL,
  merchant_key TEXT,
  merchant_rule_revision INTEGER,
  created_at TEXT NOT NULL,
  PRIMARY KEY (household_id, actor_issuer, actor_subject, request_id)
);
`;

export type ChargeCategoryActor = Readonly<{ issuer: string; subject: string }>;
export type ChargeCategoryAssignment = Readonly<{
  householdId: string;
  sourceId: string;
  sourceRevision: number;
  sourceKind: "purchase" | "refund";
  assignmentRevision: number;
  categoryId: string | null;
  provenance: ChargeCategoryProvenance;
  merchantKey: string | null;
  classifierVersion: string | null;
  ruleRevision: number | null;
  createdAt: string;
  createdBy: ChargeCategoryActor;
}>;
export type ChargeCategoryMerchantRule = Readonly<{
  householdId: string;
  merchantKey: string;
  revision: number;
  categoryId: string | null;
  createdAt: string;
  createdBy: ChargeCategoryActor;
}>;
export type SaveHumanChargeCategoryRequestResult = Readonly<{
  assignment: ChargeCategoryAssignment;
  merchantRule?: ChargeCategoryMerchantRule;
  replayed: boolean;
}>;

export type ChargeCategoryDatabase = Readonly<{
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): unknown;
  };
}>;
export type ChargeCategoryHooks = Readonly<{
  transaction<T>(work: () => T): T;
  timestamp(): string;
  audit(
    householdId: string,
    action: string,
    entityType: string,
    entityId: string,
    createdAt: string,
    actor: ChargeCategoryActor,
  ): void;
}>;

export class ChargeCategoryRevisionConflictError extends Error {
  override name = "ChargeCategoryRevisionConflictError";
  readonly expectedRevision: number | null;
  readonly actualRevision: number | null;
  constructor(expectedRevision: number | null, actualRevision: number | null) {
    super(
      `Charge category revision conflict: expected ${expectedRevision ?? "none"}, found ${actualRevision ?? "none"}.`,
    );
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}
export class ChargeCategoryHumanCorrectionError extends Error {
  override name = "ChargeCategoryHumanCorrectionError";
  constructor() {
    super("Automated category attribution cannot replace a human correction.");
  }
}
export class ChargeCategoryRequestConflictError extends Error {
  override name = "ChargeCategoryRequestConflictError";
  constructor() {
    super("Charge category request id was already used with a different payload.");
  }
}

type Row = Record<string, unknown>;

/** Append-only household category attribution, independent of immutable ledger sources. */
export class ChargeCategoryStore {
  private readonly database: ChargeCategoryDatabase;
  private readonly hooks: ChargeCategoryHooks;

  constructor(database: ChargeCategoryDatabase, hooks: ChargeCategoryHooks) {
    this.database = database;
    this.hooks = hooks;
  }

  getCurrent(
    input: Readonly<{ householdId: string; sourceId: string; sourceRevision: number }>,
  ): ChargeCategoryAssignment | null {
    const row = this.database
      .prepare(`SELECT * FROM charge_category_assignment_revisions
      WHERE household_id = ? AND source_id = ? AND source_revision = ?
      ORDER BY assignment_revision DESC LIMIT 1`)
      .get(
        id(input.householdId, "Household id"),
        id(input.sourceId, "Source id"),
        revision(input.sourceRevision),
      ) as Row | undefined;
    return row ? assignmentFromRow(row) : null;
  }

  listCurrent(householdId: string): readonly ChargeCategoryAssignment[] {
    const household = id(householdId, "Household id");
    return this.database
      .prepare(`SELECT a.* FROM charge_category_assignment_revisions a JOIN (
      SELECT household_id, source_id, source_revision, MAX(assignment_revision) assignment_revision
      FROM charge_category_assignment_revisions WHERE household_id = ?
      GROUP BY household_id, source_id, source_revision
    ) c ON c.household_id=a.household_id AND c.source_id=a.source_id
      AND c.source_revision=a.source_revision AND c.assignment_revision=a.assignment_revision
      ORDER BY a.created_at DESC, a.source_id`)
      .all(household)
      .map((row) => assignmentFromRow(row as Row));
  }

  saveAssignment(
    input: Readonly<{
      householdId: string;
      sourceId: string;
      sourceRevision: number;
      sourceKind: "purchase" | "refund";
      expectedAssignmentRevision: number | null;
      categoryId: string | null;
      provenance: ChargeCategoryProvenance;
      merchantKey?: string | null;
      classifierVersion?: string | null;
      ruleRevision?: number | null;
      actor: ChargeCategoryActor;
    }>,
  ): ChargeCategoryAssignment {
    return this.hooks.transaction(() => this.insertAssignment(input, true));
  }

  private insertAssignment(
    input: Readonly<{
      householdId: string;
      sourceId: string;
      sourceRevision: number;
      sourceKind: "purchase" | "refund";
      expectedAssignmentRevision: number | null;
      categoryId: string | null;
      provenance: ChargeCategoryProvenance;
      merchantKey?: string | null;
      classifierVersion?: string | null;
      ruleRevision?: number | null;
      actor: ChargeCategoryActor;
    }>,
    writeAudit: boolean,
  ): ChargeCategoryAssignment {
    const householdId = id(input.householdId, "Household id");
    const sourceId = id(input.sourceId, "Source id");
    const sourceRevision = revision(input.sourceRevision);
    const sourceKind = chargeSourceKind(input.sourceKind);
    const expected = input.expectedAssignmentRevision;
    if (expected !== null) revision(expected);
    if (input.categoryId !== null) id(input.categoryId, "Category id");
    if (!("human model rule".split(" ") as string[]).includes(input.provenance))
      throw new TypeError("Invalid category provenance.");
    const actor = normalizeActor(input.actor);
    const merchantKey =
      input.merchantKey == null ? null : boundedText(input.merchantKey, "Merchant key", 256);
    const classifierVersion =
      input.classifierVersion == null
        ? null
        : boundedText(input.classifierVersion, "Classifier version", 128);
    const ruleRevision = input.ruleRevision == null ? null : revision(input.ruleRevision);

    const current = this.getCurrent({ householdId, sourceId, sourceRevision });
    const actualRevision = current?.assignmentRevision ?? null;
    if (actualRevision !== expected)
      throw new ChargeCategoryRevisionConflictError(expected, actualRevision);
    if (current?.provenance === "human" && input.provenance !== "human")
      throw new ChargeCategoryHumanCorrectionError();
    const assignmentRevision = (actualRevision ?? 0) + 1;
    const createdAt = isoTimestamp(this.hooks.timestamp());
    this.database
      .prepare(`INSERT INTO charge_category_assignment_revisions
        (household_id, source_id, source_revision, source_kind, assignment_revision, category_id, provenance,
         merchant_key, classifier_version, rule_revision, created_at, created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        householdId,
        sourceId,
        sourceRevision,
        sourceKind,
        assignmentRevision,
        input.categoryId,
        input.provenance,
        merchantKey,
        classifierVersion,
        ruleRevision,
        createdAt,
        actor.issuer,
        actor.subject,
      );
    if (writeAudit)
      this.hooks.audit(
        householdId,
        `charge-category.${input.provenance}.assigned`,
        "charge_category_assignment",
        `${sourceId}@${sourceRevision}#${assignmentRevision}`,
        createdAt,
        actor,
      );
    return Object.freeze({
      householdId,
      sourceId,
      sourceRevision,
      sourceKind,
      assignmentRevision,
      categoryId: input.categoryId,
      provenance: input.provenance,
      merchantKey,
      classifierVersion,
      ruleRevision,
      createdAt,
      createdBy: actor,
    });
  }

  saveHumanAssignmentRequest(
    input: Readonly<{
      householdId: string;
      sourceId: string;
      sourceRevision: number;
      sourceKind: "purchase" | "refund";
      expectedAssignmentRevision: number | null;
      categoryId: string | null;
      merchantKey: string | null;
      requestId: string;
      learnMerchantRule?: boolean;
      actor: ChargeCategoryActor;
    }>,
  ): SaveHumanChargeCategoryRequestResult {
    const householdId = id(input.householdId, "Household id");
    const sourceId = id(input.sourceId, "Source id");
    const sourceRevision = revision(input.sourceRevision);
    const sourceKind = chargeSourceKind(input.sourceKind);
    const requestId = id(input.requestId, "Request id");
    const actor = normalizeActor(input.actor);
    const merchantKey =
      input.merchantKey == null ? null : boundedText(input.merchantKey, "Merchant key", 256);
    const learnMerchantRule = input.learnMerchantRule ?? false;
    if (typeof learnMerchantRule !== "boolean")
      throw new TypeError("Merchant rule choice is invalid.");
    if (learnMerchantRule && (merchantKey === null || input.categoryId === null))
      throw new TypeError(
        "A confirmed category and merchant are required to learn a merchant rule.",
      );
    if (input.categoryId !== null) id(input.categoryId, "Category id");
    if (input.expectedAssignmentRevision !== null) revision(input.expectedAssignmentRevision);
    const payload = JSON.stringify({
      sourceId,
      sourceRevision,
      sourceKind,
      expectedAssignmentRevision: input.expectedAssignmentRevision,
      categoryId: input.categoryId,
      merchantKey,
      learnMerchantRule,
    });

    return this.hooks.transaction(() => {
      const prior = this.database
        .prepare(`SELECT * FROM charge_category_assignment_requests
          WHERE household_id = ? AND actor_issuer = ? AND actor_subject = ? AND request_id = ?`)
        .get(householdId, actor.issuer, actor.subject, requestId) as Row | undefined;
      if (prior) {
        if (String(prior.payload_json) !== payload) throw new ChargeCategoryRequestConflictError();
        const assignment = this.getExactAssignment({
          householdId,
          sourceId: String(prior.source_id),
          sourceRevision: Number(prior.source_revision),
          assignmentRevision: Number(prior.assignment_revision),
        });
        if (!assignment) throw new Error("Charge category request receipt lost its assignment.");
        const merchantRule =
          prior.merchant_rule_revision == null || prior.merchant_key == null
            ? undefined
            : (this.getExactMerchantRule({
                householdId,
                merchantKey: String(prior.merchant_key),
                revision: Number(prior.merchant_rule_revision),
              }) ?? undefined);
        if (prior.merchant_rule_revision != null && !merchantRule)
          throw new Error("Charge category request receipt lost its merchant rule.");
        return Object.freeze({
          assignment,
          ...(merchantRule ? { merchantRule } : {}),
          replayed: true,
        });
      }

      const assignment = this.insertAssignment(
        {
          householdId,
          sourceId,
          sourceRevision,
          sourceKind,
          expectedAssignmentRevision: input.expectedAssignmentRevision,
          categoryId: input.categoryId,
          provenance: "human",
          merchantKey,
          actor,
        },
        false,
      );
      const merchantRule = learnMerchantRule
        ? this.insertMerchantRule(
            {
              householdId,
              merchantKey: merchantKey!,
              expectedRevision: this.latestMerchantRuleRevision(householdId, merchantKey!),
              categoryId: input.categoryId,
              actor,
            },
            false,
          )
        : undefined;
      const createdAt = assignment.createdAt;
      this.database
        .prepare(`INSERT INTO charge_category_assignment_requests
          (household_id, actor_issuer, actor_subject, request_id, payload_json, source_id,
           source_revision, assignment_revision, merchant_key, merchant_rule_revision, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(
          householdId,
          actor.issuer,
          actor.subject,
          requestId,
          payload,
          sourceId,
          sourceRevision,
          assignment.assignmentRevision,
          merchantKey,
          merchantRule?.revision ?? null,
          createdAt,
        );
      this.hooks.audit(
        householdId,
        "charge-category.human-request.saved",
        "charge_category_assignment",
        `${sourceId}@${sourceRevision}#${assignment.assignmentRevision}`,
        createdAt,
        actor,
      );
      return Object.freeze({
        assignment,
        ...(merchantRule ? { merchantRule } : {}),
        replayed: false,
      });
    });
  }

  private latestMerchantRuleRevision(householdId: string, merchantKey: string): number | null {
    const row = this.database
      .prepare(`SELECT MAX(rule_revision) revision FROM charge_category_merchant_rule_revisions
        WHERE household_id = ? AND merchant_key = ?`)
      .get(householdId, merchantKey) as Row | undefined;
    return row?.revision == null ? null : Number(row.revision);
  }

  private getExactAssignment(
    input: Readonly<{
      householdId: string;
      sourceId: string;
      sourceRevision: number;
      assignmentRevision: number;
    }>,
  ): ChargeCategoryAssignment | null {
    const row = this.database
      .prepare(`SELECT * FROM charge_category_assignment_revisions
        WHERE household_id = ? AND source_id = ? AND source_revision = ? AND assignment_revision = ?`)
      .get(input.householdId, input.sourceId, input.sourceRevision, input.assignmentRevision) as
      | Row
      | undefined;
    return row ? assignmentFromRow(row) : null;
  }

  private getExactMerchantRule(
    input: Readonly<{
      householdId: string;
      merchantKey: string;
      revision: number;
    }>,
  ): ChargeCategoryMerchantRule | null {
    const row = this.database
      .prepare(`SELECT * FROM charge_category_merchant_rule_revisions
        WHERE household_id = ? AND merchant_key = ? AND rule_revision = ?`)
      .get(input.householdId, input.merchantKey, input.revision) as Row | undefined;
    return row ? merchantRuleFromRow(row) : null;
  }

  listMerchantRules(householdId: string): readonly ChargeCategoryMerchantRule[] {
    const household = id(householdId, "Household id");
    return this.database
      .prepare(`SELECT r.* FROM charge_category_merchant_rule_revisions r JOIN (
      SELECT household_id, merchant_key, MAX(rule_revision) rule_revision
      FROM charge_category_merchant_rule_revisions WHERE household_id = ? GROUP BY household_id, merchant_key
    ) c ON c.household_id=r.household_id AND c.merchant_key=r.merchant_key AND c.rule_revision=r.rule_revision
      WHERE r.category_id IS NOT NULL ORDER BY r.merchant_key`)
      .all(household)
      .map((row) => merchantRuleFromRow(row as Row));
  }

  listHumanConfirmedMerchants(
    householdId: string,
  ): readonly Readonly<{ merchantKey: string; categoryId: string }>[] {
    const household = id(householdId, "Household id");
    return this.database
      .prepare(`SELECT DISTINCT a.merchant_key, a.category_id
      FROM charge_category_assignment_revisions a JOIN (
        SELECT household_id, source_id, source_revision, MAX(assignment_revision) assignment_revision
        FROM charge_category_assignment_revisions WHERE household_id = ?
        GROUP BY household_id, source_id, source_revision
      ) c ON c.household_id=a.household_id AND c.source_id=a.source_id
        AND c.source_revision=a.source_revision AND c.assignment_revision=a.assignment_revision
      WHERE a.provenance = 'human' AND a.source_kind = 'purchase'
        AND a.merchant_key IS NOT NULL AND a.category_id IS NOT NULL
      ORDER BY a.merchant_key, a.category_id`)
      .all(household)
      .map((row) => {
        const value = row as Row;
        return Object.freeze({
          merchantKey: String(value.merchant_key),
          categoryId: String(value.category_id),
        });
      });
  }

  saveMerchantRule(
    input: Readonly<{
      householdId: string;
      merchantKey: string;
      expectedRevision: number | null;
      categoryId: string | null;
      actor: ChargeCategoryActor;
    }>,
  ): ChargeCategoryMerchantRule {
    return this.hooks.transaction(() => this.insertMerchantRule(input, true));
  }

  private insertMerchantRule(
    input: Readonly<{
      householdId: string;
      merchantKey: string;
      expectedRevision: number | null;
      categoryId: string | null;
      actor: ChargeCategoryActor;
    }>,
    writeAudit: boolean,
  ): ChargeCategoryMerchantRule {
    const householdId = id(input.householdId, "Household id");
    const merchantKey = boundedText(input.merchantKey, "Merchant key", 256);
    const expected = input.expectedRevision;
    if (expected !== null) revision(expected);
    if (input.categoryId !== null) id(input.categoryId, "Category id");
    const actor = normalizeActor(input.actor);
    const row = this.database
      .prepare(`SELECT MAX(rule_revision) revision FROM charge_category_merchant_rule_revisions
        WHERE household_id = ? AND merchant_key = ?`)
      .get(householdId, merchantKey) as Row | undefined;
    const actual = row?.revision == null ? null : Number(row.revision);
    if (actual !== expected) throw new ChargeCategoryRevisionConflictError(expected, actual);
    const nextRevision = (actual ?? 0) + 1;
    const createdAt = isoTimestamp(this.hooks.timestamp());
    this.database
      .prepare(`INSERT INTO charge_category_merchant_rule_revisions
        (household_id, merchant_key, rule_revision, category_id, created_at, created_by_issuer, created_by_subject)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(
        householdId,
        merchantKey,
        nextRevision,
        input.categoryId,
        createdAt,
        actor.issuer,
        actor.subject,
      );
    if (writeAudit)
      this.hooks.audit(
        householdId,
        "charge-category.merchant-rule.saved",
        "charge_category_merchant_rule",
        `${merchantKey}#${nextRevision}`,
        createdAt,
        actor,
      );
    return Object.freeze({
      householdId,
      merchantKey,
      revision: nextRevision,
      categoryId: input.categoryId,
      createdAt,
      createdBy: actor,
    });
  }
}

function id(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1)
    throw new TypeError("Revision is invalid.");
  return Number(value);
}
function chargeSourceKind(value: unknown): "purchase" | "refund" {
  if (value !== "purchase" && value !== "refund")
    throw new TypeError("Charge source kind is invalid.");
  return value;
}
function boundedText(value: unknown, label: string, max: number): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > max ||
    hasControlCharacters(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function hasControlCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
function isoTimestamp(value: unknown): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new TypeError("Timestamp is invalid.");
  return value;
}
function normalizeActor(value: ChargeCategoryActor): ChargeCategoryActor {
  return Object.freeze({
    issuer: boundedText(value?.issuer, "Actor issuer", 512),
    subject: boundedText(value?.subject, "Actor subject", 512),
  });
}
function assignmentFromRow(row: Row): ChargeCategoryAssignment {
  const provenance = String(row.provenance);
  if (provenance !== "human" && provenance !== "model" && provenance !== "rule")
    throw new Error("Malformed category provenance.");
  return Object.freeze({
    householdId: String(row.household_id),
    sourceId: String(row.source_id),
    sourceRevision: Number(row.source_revision),
    sourceKind: chargeSourceKind(row.source_kind),
    assignmentRevision: Number(row.assignment_revision),
    categoryId: row.category_id == null ? null : String(row.category_id),
    provenance,
    merchantKey: row.merchant_key == null ? null : String(row.merchant_key),
    classifierVersion: row.classifier_version == null ? null : String(row.classifier_version),
    ruleRevision: row.rule_revision == null ? null : Number(row.rule_revision),
    createdAt: String(row.created_at),
    createdBy: Object.freeze({
      issuer: String(row.created_by_issuer),
      subject: String(row.created_by_subject),
    }),
  });
}
function merchantRuleFromRow(row: Row): ChargeCategoryMerchantRule {
  return Object.freeze({
    householdId: String(row.household_id),
    merchantKey: String(row.merchant_key),
    revision: Number(row.rule_revision),
    categoryId: row.category_id == null ? null : String(row.category_id),
    createdAt: String(row.created_at),
    createdBy: Object.freeze({
      issuer: String(row.created_by_issuer),
      subject: String(row.created_by_subject),
    }),
  });
}
