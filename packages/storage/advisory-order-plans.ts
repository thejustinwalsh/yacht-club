import type { AdvisoryOrderPlanSnapshot } from "../domain/src/advisory-order-instruction.ts";
import type { AuditActor } from "./index.ts";

export const ADVISORY_ORDER_PLANS_MIGRATION_SQL = `
CREATE TABLE advisory_order_plans (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE RESTRICT,
  id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by_issuer TEXT NOT NULL,
  created_by_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, id), UNIQUE (household_id, request_id)
);
CREATE TRIGGER advisory_order_plans_immutable_update BEFORE UPDATE ON advisory_order_plans
  BEGIN SELECT RAISE(ABORT, 'advisory order plans are immutable'); END;
CREATE TRIGGER advisory_order_plans_immutable_delete BEFORE DELETE ON advisory_order_plans
  BEGIN SELECT RAISE(ABORT, 'advisory order plans are immutable'); END;
CREATE TABLE advisory_order_events (
  household_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type = 'external-copy-recorded'),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  PRIMARY KEY (household_id, event_id), UNIQUE (household_id, request_id),
  FOREIGN KEY (household_id, plan_id) REFERENCES advisory_order_plans(household_id,id) ON DELETE RESTRICT
);
CREATE TRIGGER advisory_order_events_immutable_update BEFORE UPDATE ON advisory_order_events
  BEGIN SELECT RAISE(ABORT, 'advisory order events are immutable'); END;
CREATE TRIGGER advisory_order_events_immutable_delete BEFORE DELETE ON advisory_order_events
  BEGIN SELECT RAISE(ABORT, 'advisory order events are immutable'); END;`;

export type AdvisoryOrderEventType = "external-copy-recorded";
export type AdvisoryOrderPlanRecord = Readonly<{
  id: string;
  householdId: string;
  requestId: string;
  createdAt: string;
  createdBy: Readonly<{ issuer: string; subject: string }>;
  snapshot: AdvisoryOrderPlanSnapshot;
}>;
export type AdvisoryOrderEventRecord = Readonly<{
  eventId: string;
  requestId: string;
  planId: string;
  householdId: string;
  type: AdvisoryOrderEventType;
  createdAt: string;
  payload: Readonly<Record<string, unknown>>;
}>;
export type AdvisoryOrderStoreDatabase = Readonly<{
  prepare(sql: string): {
    get(...args: unknown[]): unknown;
    all(...args: unknown[]): unknown[];
    run(...args: unknown[]): unknown;
  };
}>;

export class AdvisoryOrderConflictError extends Error {
  override name = "AdvisoryOrderConflictError";
}
export class AdvisoryOrderPlanStore {
  private readonly db: AdvisoryOrderStoreDatabase;
  private readonly hooks: Readonly<{
    transaction<T>(work: () => T): T;
    audit(
      householdId: string,
      action: string,
      entityId: string,
      at: string,
      actor: AuditActor,
    ): void;
  }>;
  constructor(
    db: AdvisoryOrderStoreDatabase,
    hooks: Readonly<{
      transaction<T>(work: () => T): T;
      audit(
        householdId: string,
        action: string,
        entityId: string,
        at: string,
        actor: AuditActor,
      ): void;
    }>,
  ) {
    this.db = db;
    this.hooks = hooks;
  }

  create(
    input: Readonly<{
      id: string;
      requestId: string;
      householdId: string;
      createdAt: string;
      actor: AuditActor;
      snapshot: AdvisoryOrderPlanSnapshot;
    }>,
  ) {
    if (input.snapshot.comparison.householdId !== input.householdId)
      throw new TypeError("Comparison household does not match.");
    if (input.snapshot.status !== "draft" || input.snapshot.capability.state !== "unverified")
      throw new TypeError(
        "A verified capability profile and trusted open-order import are required before review readiness can be stored.",
      );
    const payload = JSON.stringify(input.snapshot);
    return this.hooks.transaction(() => {
      const prior = this.db
        .prepare("SELECT * FROM advisory_order_plans WHERE household_id=? AND request_id=?")
        .get(input.householdId, input.requestId) as Record<string, unknown> | undefined;
      if (prior) {
        if (
          prior.payload_json !== payload ||
          prior.created_by_issuer !== input.actor.issuer ||
          prior.created_by_subject !== input.actor.subject
        )
          throw new AdvisoryOrderConflictError(
            "Request id was already used for a different advisory plan.",
          );
        return { plan: planRow(prior), replayed: true };
      }
      this.db
        .prepare(
          "INSERT INTO advisory_order_plans(household_id,id,request_id,payload_json,created_at,created_by_issuer,created_by_subject) VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          input.householdId,
          input.id,
          input.requestId,
          payload,
          input.createdAt,
          input.actor.issuer,
          input.actor.subject,
        );
      this.hooks.audit(
        input.householdId,
        "investment.advisory-order-plan-created",
        input.id,
        input.createdAt,
        input.actor,
      );
      const row = this.db
        .prepare("SELECT * FROM advisory_order_plans WHERE household_id=? AND id=?")
        .get(input.householdId, input.id) as Record<string, unknown>;
      return { plan: planRow(row), replayed: false };
    });
  }
  get(householdId: string, id: string): AdvisoryOrderPlanRecord | null {
    const row = this.db
      .prepare("SELECT * FROM advisory_order_plans WHERE household_id=? AND id=?")
      .get(householdId, id) as Record<string, unknown> | undefined;
    return row ? planRow(row) : null;
  }
  getByRequest(householdId: string, requestId: string): AdvisoryOrderPlanRecord | null {
    const row = this.db
      .prepare("SELECT * FROM advisory_order_plans WHERE household_id=? AND request_id=?")
      .get(householdId, requestId) as Record<string, unknown> | undefined;
    return row ? planRow(row) : null;
  }
  list(householdId: string): readonly AdvisoryOrderPlanRecord[] {
    return this.db
      .prepare(
        "SELECT * FROM advisory_order_plans WHERE household_id=? ORDER BY created_at DESC,id",
      )
      .all(householdId)
      .map((r) => planRow(r as Record<string, unknown>));
  }
  appendEvent(
    input: Readonly<{
      householdId: string;
      planId: string;
      eventId: string;
      requestId: string;
      type: AdvisoryOrderEventType;
      createdAt: string;
      actor: AuditActor;
      payload: Readonly<Record<string, unknown>>;
    }>,
  ) {
    const payload = JSON.stringify(input.payload);
    return this.hooks.transaction(() => {
      const plan = this.get(input.householdId, input.planId);
      if (!plan) throw new RangeError("Advisory order plan was not found.");
      const prior = this.db
        .prepare("SELECT * FROM advisory_order_events WHERE household_id=? AND request_id=?")
        .get(input.householdId, input.requestId) as Record<string, unknown> | undefined;
      if (prior) {
        if (
          prior.plan_id !== input.planId ||
          prior.event_type !== input.type ||
          prior.payload_json !== payload ||
          prior.actor_issuer !== input.actor.issuer ||
          prior.actor_subject !== input.actor.subject
        )
          throw new AdvisoryOrderConflictError(
            "Event request id was already used with different content.",
          );
        return { event: eventRow(prior), replayed: true };
      }
      if (Date.parse(plan.snapshot.reviewDeadline) <= Date.parse(input.createdAt))
        throw new RangeError("The advisory order review window has expired.");
      this.db
        .prepare(
          "INSERT INTO advisory_order_events(household_id,plan_id,event_id,request_id,event_type,payload_json,created_at,actor_issuer,actor_subject) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .run(
          input.householdId,
          input.planId,
          input.eventId,
          input.requestId,
          input.type,
          payload,
          input.createdAt,
          input.actor.issuer,
          input.actor.subject,
        );
      this.hooks.audit(
        input.householdId,
        `investment.advisory-order-${input.type}`,
        input.planId,
        input.createdAt,
        input.actor,
      );
      const row = this.db
        .prepare("SELECT * FROM advisory_order_events WHERE household_id=? AND event_id=?")
        .get(input.householdId, input.eventId) as Record<string, unknown>;
      return { event: eventRow(row), replayed: false };
    });
  }
  events(householdId: string, planId: string): readonly AdvisoryOrderEventRecord[] {
    return this.db
      .prepare(
        "SELECT * FROM advisory_order_events WHERE household_id=? AND plan_id=? ORDER BY created_at,event_id",
      )
      .all(householdId, planId)
      .map((r) => eventRow(r as Record<string, unknown>));
  }
}
function planRow(r: Record<string, unknown>): AdvisoryOrderPlanRecord {
  return {
    id: String(r.id),
    householdId: String(r.household_id),
    requestId: String(r.request_id),
    createdAt: String(r.created_at),
    createdBy: { issuer: String(r.created_by_issuer), subject: String(r.created_by_subject) },
    snapshot: JSON.parse(String(r.payload_json)) as AdvisoryOrderPlanSnapshot,
  };
}
function eventRow(r: Record<string, unknown>): AdvisoryOrderEventRecord {
  return {
    eventId: String(r.event_id),
    requestId: String(r.request_id),
    planId: String(r.plan_id),
    householdId: String(r.household_id),
    type: String(r.event_type) as AdvisoryOrderEventType,
    createdAt: String(r.created_at),
    payload: JSON.parse(String(r.payload_json)) as Record<string, unknown>,
  };
}
