import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  PushSubscriptionStore,
  type PushCredentialCrypto,
  type PushDeliveryTarget,
  type PushSubscriptionActor,
} from "./push-subscriptions.ts";

/** Root must register this SQL in a reviewed migration; this module does not mutate schema on import. */
export const PUSH_DELIVERY_MIGRATION_SQL = `
CREATE TABLE push_notification_intents (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  notification_id TEXT NOT NULL,
  recipient_issuer TEXT NOT NULL,
  recipient_subject TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  path TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (household_id, notification_id)
);
CREATE TABLE push_notification_deliveries (
  household_id TEXT NOT NULL,
  notification_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending','leased','succeeded','disabled','expired')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  available_at INTEGER NOT NULL,
  lease_token TEXT,
  lease_until INTEGER,
  last_status INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (household_id, notification_id, device_id),
  FOREIGN KEY (household_id, notification_id) REFERENCES push_notification_intents(household_id, notification_id) ON DELETE CASCADE,
  FOREIGN KEY (household_id, device_id) REFERENCES push_subscriptions(household_id, device_id) ON DELETE RESTRICT
);
CREATE INDEX push_notification_delivery_due ON push_notification_deliveries(state, available_at);
`;

export type NotificationPayload = Readonly<{
  version: 1;
  notificationId: string;
  title: string;
  body: string;
  path: string;
}>;
export type PushDeliveryIntentInput = NotificationPayload &
  Readonly<{
    householdId: string;
    recipient: PushSubscriptionActor;
    deviceIds: readonly string[];
    nowMs: number;
  }>;
export type PushDeliveryClaim = Readonly<
  NotificationPayload & {
    householdId: string;
    deviceId: string;
    recipient: PushSubscriptionActor;
    leaseToken: string;
    leaseUntil: number;
    attemptCount: number;
    target: PushDeliveryTarget;
  }
>;
export type PushDeliveryOutcome = "succeeded" | "retry" | "gone" | "expired";

function id(value: unknown, label: string, max = 256): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function time(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 0)
    throw new TypeError(`${label} is invalid.`);
  return Number(value);
}
function actor(value: PushSubscriptionActor): PushSubscriptionActor {
  return {
    issuer: id(value?.issuer, "Actor issuer"),
    subject: id(value?.subject, "Actor subject"),
  };
}
function normalizePath(value: unknown): string {
  const text = id(value, "Path", 2048);
  try {
    const url = new URL(text, "https://yacht-club.invalid");
    if (
      url.origin !== "https://yacht-club.invalid" ||
      !new Set([
        "/paycheck-reviews",
        "/month-end-reviews",
        "/plan-requests",
        "/plan",
        "/investments",
        "/accounts",
      ]).has(url.pathname)
    )
      throw new Error();
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    throw new TypeError("Path is not allowed.");
  }
}
function payload(row: Record<string, unknown>): NotificationPayload {
  return {
    version: 1,
    notificationId: String(row.notification_id),
    title: String(row.title),
    body: String(row.body),
    path: String(row.path),
  };
}

export class PushDeliveryLeaseError extends Error {
  override name = "PushDeliveryLeaseError";
}
export class PushDeliveryRequestConflictError extends Error {
  override name = "PushDeliveryRequestConflictError";
}

export class PushDeliveryStore {
  private readonly database: DatabaseSync;
  private readonly subscriptions: PushSubscriptionStore;
  constructor(database: DatabaseSync, crypto: PushCredentialCrypto) {
    this.database = database;
    this.subscriptions = new PushSubscriptionStore(database, crypto);
  }
  private transaction<T>(work: () => T): T {
    const nested = this.database.isTransaction;
    this.database.exec(nested ? "SAVEPOINT push_delivery" : "BEGIN IMMEDIATE");
    try {
      const result = work();
      this.database.exec(nested ? "RELEASE push_delivery" : "COMMIT");
      return result;
    } catch (error) {
      this.database.exec(nested ? "ROLLBACK TO SAVEPOINT push_delivery" : "ROLLBACK");
      if (nested) this.database.exec("RELEASE push_delivery");
      throw error;
    }
  }
  hasDue(nowMs: number): boolean {
    const now = time(nowMs, "Timestamp");
    if (this.blockedUntil() > now) return false;
    const row = this.database
      .prepare(
        "SELECT 1 FROM push_notification_deliveries d JOIN push_subscriptions s ON s.household_id=d.household_id AND s.device_id=d.device_id WHERE s.enabled=1 AND ((d.state='pending' AND d.available_at<=?) OR (d.state='leased' AND d.lease_until<=?)) LIMIT 1",
      )
      .get(now, now) as { 1: number } | undefined;
    return row !== undefined;
  }
  private blockedUntil(): number {
    try {
      return Number(
        this.database
          .prepare("SELECT max(blocked_until_ms) AS value FROM durable_runtime_state")
          .get()?.value ?? 0,
      );
    } catch (error) {
      const table = this.database
        .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='durable_runtime_state'")
        .get();
      if (!table) return 0;
      throw error;
    }
  }
  enqueue(input: PushDeliveryIntentInput): void {
    if (input.version !== 1) throw new TypeError("Unsupported push payload version.");
    const householdId = id(input.householdId, "Household id");
    const event = id(input.notificationId, "Notification id", 128);
    const recipient = actor(input.recipient);
    const title = id(input.title, "Title", 120);
    const body = id(input.body, "Body", 500);
    const path = normalizePath(input.path);
    const now = time(input.nowMs, "Timestamp");
    const devices = [...new Set(input.deviceIds.map((device) => id(device, "Device id", 128)))];
    if (!devices.length || devices.length > 32) throw new TypeError("Push recipients are invalid.");
    this.transaction(() => {
      const prior = this.database
        .prepare(
          "SELECT recipient_issuer,recipient_subject,title,body,path FROM push_notification_intents WHERE household_id=? AND notification_id=?",
        )
        .get(householdId, event) as Record<string, unknown> | undefined;
      if (prior) {
        if (
          prior.recipient_issuer !== recipient.issuer ||
          prior.recipient_subject !== recipient.subject ||
          prior.title !== title ||
          prior.body !== body ||
          prior.path !== path
        )
          throw new PushDeliveryRequestConflictError(
            "Notification id already contains a different payload.",
          );
        const priorDevices = (
          this.database
            .prepare(
              "SELECT device_id FROM push_notification_deliveries WHERE household_id=? AND notification_id=? ORDER BY device_id",
            )
            .all(householdId, event) as Record<string, unknown>[]
        ).map((row) => String(row.device_id));
        if (JSON.stringify(priorDevices) !== JSON.stringify([...devices].sort()))
          throw new PushDeliveryRequestConflictError(
            "Notification id already contains a different device set.",
          );
        return;
      }
      this.database
        .prepare(
          "INSERT INTO push_notification_intents(household_id,notification_id,recipient_issuer,recipient_subject,title,body,path,created_at) VALUES(?,?,?,?,?,?,?,?)",
        )
        .run(householdId, event, recipient.issuer, recipient.subject, title, body, path, now);
      for (const deviceId of devices)
        this.database
          .prepare(
            "INSERT INTO push_notification_deliveries(household_id,notification_id,device_id,state,attempt_count,available_at,updated_at) VALUES(?,?,?,'pending',0,?,?)",
          )
          .run(householdId, event, deviceId, now, now);
    });
  }
  refreshClaim(
    input: Readonly<{
      householdId: string;
      notificationId: string;
      deviceId: string;
      leaseToken: string;
      nowMs: number;
    }>,
  ): PushDeliveryTarget | null {
    if (this.blockedUntil() > input.nowMs) return null;
    const row = this.database
      .prepare(
        "SELECT lease_until FROM push_notification_deliveries WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=? AND state='leased'",
      )
      .get(input.householdId, input.notificationId, input.deviceId, input.leaseToken) as
      | { lease_until: number }
      | undefined;
    if (!row || Number(row.lease_until) <= input.nowMs) return null;
    const recipient = this.database
      .prepare(
        "SELECT recipient_issuer,recipient_subject FROM push_notification_intents WHERE household_id=? AND notification_id=?",
      )
      .get(input.householdId, input.notificationId) as
      | { recipient_issuer: string; recipient_subject: string }
      | undefined;
    return recipient
      ? this.subscriptions.getDeliveryTarget(
          input.householdId,
          { issuer: recipient.recipient_issuer, subject: recipient.recipient_subject },
          input.deviceId,
        )
      : null;
  }
  claim(nowMs: number, limit = 20, leaseMs = 300_000): readonly PushDeliveryClaim[] {
    const now = time(nowMs, "Timestamp");
    if (
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100 ||
      !Number.isSafeInteger(leaseMs) ||
      leaseMs < 1000
    )
      throw new TypeError("Push delivery claim bounds are invalid.");
    if (this.blockedUntil() > now) return [];
    return this.transaction(() => {
      this.database
        .prepare(
          "UPDATE push_notification_deliveries SET state='pending',lease_token=NULL,lease_until=NULL,updated_at=? WHERE state='leased' AND lease_until<=?",
        )
        .run(now, now);
      const rows = this.database
        .prepare(
          "SELECT d.*,i.title,i.body,i.path,i.recipient_issuer,i.recipient_subject FROM push_notification_deliveries d JOIN push_notification_intents i ON i.household_id=d.household_id AND i.notification_id=d.notification_id JOIN push_subscriptions s ON s.household_id=d.household_id AND s.device_id=d.device_id WHERE d.state='pending' AND d.available_at<=? AND s.enabled=1 ORDER BY d.available_at,d.notification_id,d.device_id LIMIT ?",
        )
        .all(now, limit) as Record<string, unknown>[];
      const result: PushDeliveryClaim[] = [];
      for (const row of rows) {
        const token = randomUUID();
        const until = now + leaseMs;
        this.database
          .prepare(
            "UPDATE push_notification_deliveries SET state='leased',lease_token=?,lease_until=?,attempt_count=attempt_count+1,updated_at=? WHERE household_id=? AND notification_id=? AND device_id=? AND state='pending'",
          )
          .run(
            token,
            until,
            now,
            String(row.household_id),
            String(row.notification_id),
            String(row.device_id),
          );
        const recipient = {
          issuer: String(row.recipient_issuer),
          subject: String(row.recipient_subject),
        };
        const target = this.subscriptions.getDeliveryTarget(
          String(row.household_id),
          recipient,
          String(row.device_id),
        );
        if (!target || !target.enabled) {
          this.database
            .prepare(
              "UPDATE push_notification_deliveries SET state='disabled',lease_token=NULL,lease_until=NULL,updated_at=? WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=?",
            )
            .run(
              now,
              String(row.household_id),
              String(row.notification_id),
              String(row.device_id),
              token,
            );
          continue;
        }
        result.push({
          ...payload(row),
          householdId: String(row.household_id),
          deviceId: String(row.device_id),
          recipient,
          leaseToken: token,
          leaseUntil: until,
          attemptCount: Number(row.attempt_count) + 1,
          target,
        });
      }
      return result;
    });
  }
  finish(
    input: Readonly<{
      householdId: string;
      notificationId: string;
      deviceId: string;
      leaseToken: string;
      outcome: PushDeliveryOutcome;
      status?: number;
      nowMs: number;
    }>,
  ): void {
    const householdId = id(input.householdId, "Household id");
    const notificationId = id(input.notificationId, "Notification id", 128);
    const deviceId = id(input.deviceId, "Device id", 128);
    const token = id(input.leaseToken, "Lease token", 128);
    const now = time(input.nowMs, "Timestamp");
    if (this.blockedUntil() > now)
      throw new PushDeliveryLeaseError("Push delivery is held during restore recovery.");
    if (
      input.status !== undefined &&
      (!Number.isInteger(input.status) || input.status < 100 || input.status > 599)
    )
      throw new TypeError("Push status is invalid.");
    this.transaction(() => {
      const row = this.database
        .prepare(
          "SELECT state,attempt_count,lease_until FROM push_notification_deliveries WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=?",
        )
        .get(householdId, notificationId, deviceId, token) as
        | { state: string; attempt_count: number; lease_until: number }
        | undefined;
      if (!row || row.state !== "leased" || Number(row.lease_until) < now)
        throw new PushDeliveryLeaseError("Push delivery lease is no longer valid.");
      const outcome = input.outcome;
      if (outcome === "succeeded")
        this.database
          .prepare(
            "UPDATE push_notification_deliveries SET state='succeeded',lease_token=NULL,lease_until=NULL,last_status=?,updated_at=? WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=?",
          )
          .run(input.status ?? 200, now, householdId, notificationId, deviceId, token);
      else if (outcome === "gone") {
        this.database
          .prepare(
            "UPDATE push_notification_deliveries SET state='disabled',lease_token=NULL,lease_until=NULL,last_status=?,updated_at=? WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=?",
          )
          .run(input.status ?? 410, now, householdId, notificationId, deviceId, token);
        this.database
          .prepare(
            "UPDATE push_subscriptions SET enabled=0,updated_at=? WHERE household_id=? AND device_id=?",
          )
          .run(new Date(now).toISOString(), householdId, deviceId);
      } else if (outcome === "expired")
        this.database
          .prepare(
            "UPDATE push_notification_deliveries SET state='expired',lease_token=NULL,lease_until=NULL,last_status=?,updated_at=? WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=?",
          )
          .run(input.status ?? 408, now, householdId, notificationId, deviceId, token);
      else
        this.database
          .prepare(
            "UPDATE push_notification_deliveries SET state='pending',lease_token=NULL,lease_until=NULL,last_status=?,available_at=?,updated_at=? WHERE household_id=? AND notification_id=? AND device_id=? AND lease_token=?",
          )
          .run(
            input.status ?? 503,
            now + Math.min(3600000, 1000 * 2 ** Math.min(Number(row.attempt_count), 10)),
            now,
            householdId,
            notificationId,
            deviceId,
            token,
          );
    });
  }
}
