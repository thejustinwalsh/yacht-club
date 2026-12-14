import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

/** Root registers this SQL in the next application migration. This module never fetches endpoints. */
export const PUSH_SUBSCRIPTIONS_MIGRATION_SQL = `
CREATE TABLE push_subscriptions (
  household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  endpoint_hash TEXT NOT NULL,
  credential_envelope TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
  privacy_mode TEXT NOT NULL CHECK (privacy_mode IN ('full','minimal')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, device_id),
  UNIQUE (household_id, endpoint_hash)
);
CREATE INDEX push_subscriptions_actor ON push_subscriptions(household_id, actor_issuer, actor_subject);
CREATE TABLE push_subscription_requests (
  household_id TEXT NOT NULL,
  actor_issuer TEXT NOT NULL,
  actor_subject TEXT NOT NULL,
  request_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('subscribe','update','revoke')),
  payload_hash TEXT NOT NULL,
  device_id TEXT NOT NULL,
  result_enabled INTEGER NOT NULL,
  result_privacy_mode TEXT NOT NULL,
  result_created_at TEXT NOT NULL,
  result_updated_at TEXT NOT NULL,
  PRIMARY KEY (household_id, request_id),
  FOREIGN KEY (household_id, device_id) REFERENCES push_subscriptions(household_id, device_id) ON DELETE RESTRICT
);`;

export type PushSubscriptionActor = Readonly<{ issuer: string; subject: string }>;
export type PushPrivacyMode = "full" | "minimal";
export type PushSubscription = Readonly<{
  householdId: string;
  deviceId: string;
  enabled: boolean;
  privacyMode: PushPrivacyMode;
  createdAt: string;
  updatedAt: string;
}>;
export type PushSubscriptionWrite = Readonly<{
  householdId: string;
  actor: PushSubscriptionActor;
  deviceId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  enabled: boolean;
  privacyMode: PushPrivacyMode;
  requestId: string;
  now: string;
}>;
export type PushCredentialCrypto = Readonly<{
  seal(
    credentials: Readonly<{ endpoint: string; p256dh: string; auth: string }>,
    identity: Readonly<{ householdId: string; deviceId: string }>,
  ): string;
  open(
    envelope: string,
    identity: Readonly<{ householdId: string; deviceId: string }>,
  ): Readonly<{ endpoint: string; p256dh: string; auth: string }>;
}>;
export type PushPreferenceWrite = Readonly<{
  householdId: string;
  actor: PushSubscriptionActor;
  deviceId: string;
  enabled: boolean;
  privacyMode: PushPrivacyMode;
  requestId: string;
  now: string;
}>;
export type PushDeleteWrite = Readonly<{
  householdId: string;
  actor: PushSubscriptionActor;
  deviceId: string;
  requestId: string;
  now: string;
}>;
export type PushWriteResult = Readonly<{ subscription: PushSubscription; replayed: boolean }>;
export type PushDeliveryTarget = Readonly<
  PushSubscription & { endpoint: string; p256dh: string; auth: string }
>;

export class PushSubscriptionRequestConflictError extends Error {
  override name = "PushSubscriptionRequestConflictError";
}
export class PushSubscriptionOwnershipConflictError extends Error {
  override name = "PushSubscriptionOwnershipConflictError";
}
export class PushSubscriptionNotFoundError extends Error {
  override name = "PushSubscriptionNotFoundError";
}
export class PushSubscriptionEndpointConflictError extends Error {
  override name = "PushSubscriptionEndpointConflictError";
}

function text(value: unknown, label: string, max = 256): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}
function endpoint(value: unknown): string {
  const valueText = text(value, "Push endpoint", 2048);
  let parsed: URL;
  try {
    parsed = new URL(valueText);
  } catch {
    throw new TypeError("Push endpoint is invalid.");
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || !parsed.hostname)
    throw new TypeError("Push endpoint must be an HTTPS URL without credentials.");
  return valueText;
}
function key(value: unknown, label: string): string {
  const valueText = text(value, label, 256);
  if (!/^[A-Za-z0-9_-]+$/.test(valueText)) throw new TypeError(`${label} is invalid.`);
  const bytes = Buffer.from(valueText, "base64url");
  const expected = label === "p256dh" ? 65 : 16;
  if (bytes.toString("base64url") !== valueText || bytes.length !== expected)
    throw new TypeError(`${label} has an invalid Web Push key length.`);
  return valueText;
}
function instant(value: unknown, label: string): string {
  const valueText = text(value, label, 32);
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(valueText) ||
    !Number.isFinite(Date.parse(valueText))
  )
    throw new TypeError(`${label} must be a UTC instant.`);
  return new Date(valueText).toISOString();
}
function actor(value: PushSubscriptionActor): PushSubscriptionActor {
  return {
    issuer: text(value?.issuer, "Actor issuer"),
    subject: text(value?.subject, "Actor subject"),
  };
}
function subscription(row: Record<string, unknown>): PushSubscription {
  return {
    householdId: String(row.household_id),
    deviceId: String(row.device_id),
    enabled: Number(row.enabled) === 1,
    privacyMode: String(row.privacy_mode) as PushPrivacyMode,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}
function hash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function withTransaction<T>(database: DatabaseSync, action: () => T): T {
  const nested = database.isTransaction;
  database.exec(nested ? "SAVEPOINT push_subscription_write" : "BEGIN IMMEDIATE");
  try {
    const result = action();
    database.exec(nested ? "RELEASE push_subscription_write" : "COMMIT");
    return result;
  } catch (error) {
    database.exec(nested ? "ROLLBACK TO SAVEPOINT push_subscription_write" : "ROLLBACK");
    if (nested) database.exec("RELEASE push_subscription_write");
    throw error;
  }
}

/** Stores Web Push credentials as sensitive server data. Public results never contain endpoint or keys. */
export class PushSubscriptionStore {
  private readonly database: DatabaseSync;
  private readonly crypto: PushCredentialCrypto;
  constructor(database: DatabaseSync, crypto: PushCredentialCrypto) {
    this.database = database;
    this.crypto = crypto;
  }

  listOwn(householdId: string, actorInput: PushSubscriptionActor): readonly PushSubscription[] {
    const household = text(householdId, "Household id");
    const identity = actor(actorInput);
    return (
      this.database
        .prepare(
          "SELECT household_id,device_id,enabled,privacy_mode,created_at,updated_at FROM push_subscriptions WHERE household_id=? AND actor_issuer=? AND actor_subject=? ORDER BY device_id",
        )
        .all(household, identity.issuer, identity.subject) as Record<string, unknown>[]
    ).map(subscription);
  }
  getOwn(
    householdId: string,
    actorInput: PushSubscriptionActor,
    deviceId: string,
  ): PushSubscription | null {
    const household = text(householdId, "Household id");
    const identity = actor(actorInput);
    const device = text(deviceId, "Device id", 128);
    const row = this.database
      .prepare(
        "SELECT household_id,device_id,enabled,privacy_mode,created_at,updated_at FROM push_subscriptions WHERE household_id=? AND device_id=? AND actor_issuer=? AND actor_subject=?",
      )
      .get(household, device, identity.issuer, identity.subject) as
      | Record<string, unknown>
      | undefined;
    return row ? subscription(row) : null;
  }
  /** Internal sender projection. Callers must authorize the actor before using it. */
  getDeliveryTarget(
    householdId: string,
    actorInput: PushSubscriptionActor,
    deviceId: string,
  ): PushDeliveryTarget | null {
    const household = text(householdId, "Household id");
    const identity = actor(actorInput);
    const device = text(deviceId, "Device id", 128);
    const row = this.database
      .prepare(
        "SELECT household_id,device_id,enabled,privacy_mode,created_at,updated_at,credential_envelope FROM push_subscriptions WHERE household_id=? AND device_id=? AND actor_issuer=? AND actor_subject=?",
      )
      .get(household, device, identity.issuer, identity.subject) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const credentials = this.crypto.open(String(row.credential_envelope), {
      householdId: household,
      deviceId: device,
    });
    return { ...subscription(row), ...credentials };
  }
  register(input: PushSubscriptionWrite): PushWriteResult {
    const householdId = text(input.householdId, "Household id");
    const identity = actor(input.actor);
    const deviceId = text(input.deviceId, "Device id", 128);
    const endpointValue = endpoint(input.endpoint);
    const p256dh = key(input.p256dh, "p256dh");
    const auth = key(input.auth, "auth");
    const requestId = text(input.requestId, "Request id", 128);
    const now = instant(input.now, "Timestamp");
    if (typeof input.enabled !== "boolean" || !["full", "minimal"].includes(input.privacyMode))
      throw new TypeError("Push preferences are invalid.");
    const businessHash = hash({
      householdId,
      actor: identity,
      deviceId,
      endpoint: endpointValue,
      p256dh,
      auth,
      enabled: input.enabled,
      privacyMode: input.privacyMode,
    });
    const endpointHash = hash(endpointValue);
    const credentialEnvelope = this.crypto.seal(
      { endpoint: endpointValue, p256dh, auth },
      { householdId, deviceId },
    );
    return withTransaction(this.database, () => {
      const priorRequest = this.database
        .prepare(
          "SELECT payload_hash,device_id,result_enabled,result_privacy_mode,result_created_at,result_updated_at FROM push_subscription_requests WHERE household_id=? AND request_id=?",
        )
        .get(householdId, requestId) as Record<string, unknown> | undefined;
      if (priorRequest) {
        if (priorRequest.payload_hash !== businessHash)
          throw new PushSubscriptionRequestConflictError(
            "Request id already contains a different payload.",
          );
        return {
          subscription: {
            householdId,
            deviceId: String(priorRequest.device_id),
            enabled: Number(priorRequest.result_enabled) === 1,
            privacyMode: String(priorRequest.result_privacy_mode) as PushPrivacyMode,
            createdAt: String(priorRequest.result_created_at),
            updatedAt: String(priorRequest.result_updated_at),
          },
          replayed: true,
        };
      }
      const existingDevice = this.database
        .prepare(
          "SELECT actor_issuer,actor_subject FROM push_subscriptions WHERE household_id=? AND device_id=?",
        )
        .get(householdId, deviceId) as { actor_issuer: string; actor_subject: string } | undefined;
      if (
        existingDevice &&
        (existingDevice.actor_issuer !== identity.issuer ||
          existingDevice.actor_subject !== identity.subject)
      )
        throw new PushSubscriptionOwnershipConflictError(
          "Device is registered to another household member.",
        );
      const existingEndpoint = this.database
        .prepare(
          "SELECT device_id,actor_issuer,actor_subject FROM push_subscriptions WHERE household_id=? AND endpoint_hash=?",
        )
        .get(householdId, endpointHash) as
        | { device_id: string; actor_issuer: string; actor_subject: string }
        | undefined;
      if (existingEndpoint && existingEndpoint.device_id !== deviceId)
        throw new PushSubscriptionEndpointConflictError(
          "Push endpoint is registered to another device.",
        );
      const prior = this.database
        .prepare("SELECT created_at FROM push_subscriptions WHERE household_id=? AND device_id=?")
        .get(householdId, deviceId) as { created_at: string } | undefined;
      this.database
        .prepare(
          `INSERT INTO push_subscriptions(household_id,device_id,actor_issuer,actor_subject,endpoint_hash,credential_envelope,enabled,privacy_mode,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(household_id,device_id) DO UPDATE SET actor_issuer=excluded.actor_issuer,actor_subject=excluded.actor_subject,endpoint_hash=excluded.endpoint_hash,credential_envelope=excluded.credential_envelope,enabled=excluded.enabled,privacy_mode=excluded.privacy_mode,updated_at=excluded.updated_at`,
        )
        .run(
          householdId,
          deviceId,
          identity.issuer,
          identity.subject,
          endpointHash,
          credentialEnvelope,
          input.enabled ? 1 : 0,
          input.privacyMode,
          prior?.created_at ?? now,
          now,
        );
      const result = subscription(
        this.database
          .prepare(
            "SELECT household_id,device_id,enabled,privacy_mode,created_at,updated_at FROM push_subscriptions WHERE household_id=? AND device_id=?",
          )
          .get(householdId, deviceId) as Record<string, unknown>,
      );
      this.database
        .prepare(
          "INSERT INTO push_subscription_requests(household_id,actor_issuer,actor_subject,request_id,action,payload_hash,device_id,result_enabled,result_privacy_mode,result_created_at,result_updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          householdId,
          identity.issuer,
          identity.subject,
          requestId,
          "subscribe",
          businessHash,
          deviceId,
          result.enabled ? 1 : 0,
          result.privacyMode,
          result.createdAt,
          result.updatedAt,
        );
      return { subscription: result, replayed: false };
    });
  }
  updatePreferences(input: PushPreferenceWrite): PushWriteResult {
    const householdId = text(input.householdId, "Household id");
    const identity = actor(input.actor);
    const deviceId = text(input.deviceId, "Device id", 128);
    const requestId = text(input.requestId, "Request id", 128);
    const now = instant(input.now, "Timestamp");
    if (typeof input.enabled !== "boolean" || !["full", "minimal"].includes(input.privacyMode))
      throw new TypeError("Push preferences are invalid.");
    const businessHash = hash({
      householdId,
      actor: identity,
      deviceId,
      enabled: input.enabled,
      privacyMode: input.privacyMode,
    });
    return withTransaction(this.database, () => {
      const priorRequest = this.database
        .prepare(
          "SELECT payload_hash,device_id,result_enabled,result_privacy_mode,result_created_at,result_updated_at FROM push_subscription_requests WHERE household_id=? AND request_id=?",
        )
        .get(householdId, requestId) as Record<string, unknown> | undefined;
      if (priorRequest) {
        if (priorRequest.payload_hash !== businessHash)
          throw new PushSubscriptionRequestConflictError(
            "Request id already contains a different payload.",
          );
        return {
          subscription: {
            householdId,
            deviceId: String(priorRequest.device_id),
            enabled: Number(priorRequest.result_enabled) === 1,
            privacyMode: String(priorRequest.result_privacy_mode) as PushPrivacyMode,
            createdAt: String(priorRequest.result_created_at),
            updatedAt: String(priorRequest.result_updated_at),
          },
          replayed: true,
        };
      }
      const current = this.database
        .prepare(
          "SELECT created_at FROM push_subscriptions WHERE household_id=? AND device_id=? AND actor_issuer=? AND actor_subject=?",
        )
        .get(householdId, deviceId, identity.issuer, identity.subject) as
        | { created_at: string }
        | undefined;
      if (!current) throw new PushSubscriptionNotFoundError("Push device is not registered.");
      this.database
        .prepare(
          "UPDATE push_subscriptions SET enabled=?,privacy_mode=?,updated_at=? WHERE household_id=? AND device_id=? AND actor_issuer=? AND actor_subject=?",
        )
        .run(
          input.enabled ? 1 : 0,
          input.privacyMode,
          now,
          householdId,
          deviceId,
          identity.issuer,
          identity.subject,
        );
      const result = subscription(
        this.database
          .prepare(
            "SELECT household_id,device_id,enabled,privacy_mode,created_at,updated_at FROM push_subscriptions WHERE household_id=? AND device_id=?",
          )
          .get(householdId, deviceId) as Record<string, unknown>,
      );
      this.database
        .prepare(
          "INSERT INTO push_subscription_requests(household_id,actor_issuer,actor_subject,request_id,action,payload_hash,device_id,result_enabled,result_privacy_mode,result_created_at,result_updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          householdId,
          identity.issuer,
          identity.subject,
          requestId,
          "update",
          businessHash,
          deviceId,
          result.enabled ? 1 : 0,
          result.privacyMode,
          result.createdAt,
          result.updatedAt,
        );
      return { subscription: result, replayed: false };
    });
  }
  remove(input: PushDeleteWrite): void {
    const householdId = text(input.householdId, "Household id");
    const identity = actor(input.actor);
    const deviceId = text(input.deviceId, "Device id", 128);
    const requestId = text(input.requestId, "Request id", 128);
    const now = instant(input.now, "Timestamp");
    withTransaction(this.database, () => {
      const businessHash = hash({ householdId, actor: identity, deviceId, action: "revoke" });
      const priorRequest = this.database
        .prepare(
          "SELECT payload_hash,action FROM push_subscription_requests WHERE household_id=? AND request_id=?",
        )
        .get(householdId, requestId) as { payload_hash: string; action: string } | undefined;
      if (priorRequest) {
        if (priorRequest.payload_hash !== businessHash || priorRequest.action !== "revoke")
          throw new PushSubscriptionRequestConflictError(
            "Request id already contains a different payload.",
          );
        return;
      }
      const current = this.database
        .prepare(
          "SELECT created_at,privacy_mode FROM push_subscriptions WHERE household_id=? AND device_id=? AND actor_issuer=? AND actor_subject=?",
        )
        .get(householdId, deviceId, identity.issuer, identity.subject) as
        | { created_at: string; privacy_mode: PushPrivacyMode }
        | undefined;
      if (!current) throw new PushSubscriptionNotFoundError("Push device is not registered.");
      this.database
        .prepare(
          "UPDATE push_subscriptions SET enabled=0,updated_at=? WHERE household_id=? AND device_id=? AND actor_issuer=? AND actor_subject=?",
        )
        .run(now, householdId, deviceId, identity.issuer, identity.subject);
      this.database
        .prepare(
          "INSERT INTO push_subscription_requests(household_id,actor_issuer,actor_subject,request_id,action,payload_hash,device_id,result_enabled,result_privacy_mode,result_created_at,result_updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          householdId,
          identity.issuer,
          identity.subject,
          requestId,
          "revoke",
          businessHash,
          deviceId,
          0,
          current.privacy_mode,
          current.created_at,
          now,
        );
    });
  }
}
