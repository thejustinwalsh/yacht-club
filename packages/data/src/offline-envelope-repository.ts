import type { OfflineEnvelope } from "../../security/offline-envelope.ts";
import { validateOfflineEnvelopeRecord } from "../../security/offline-envelope.ts";
import {
  copyOfflineKeyWrapContext,
  validateOfflineKeyWrapContext,
  type WrappedOfflineKey,
} from "../../security/offline-key-wrap.ts";

const DATABASE_NAME = "yacht-club-offline-envelopes";
const DATABASE_VERSION = 2;
const STORE_NAME = "envelopes";
const DEVICE_STORE_NAME = "devices";
const MAX_SCOPE_PART = 256;

export type OfflineDeviceRecord = Readonly<{
  envelope: OfflineEnvelope;
  wrappedKey: WrappedOfflineKey;
  verificationKey: Readonly<{ keyId: string; publicKey: JsonWebKey }>;
}>;

type StoredOfflineDevice = Readonly<{
  householdBinding: string;
  deviceId: string;
  envelope: StoredOfflineEnvelope;
  wrappedKey: Readonly<{
    format: 1;
    context: WrappedOfflineKey["context"];
    salt: ArrayBuffer;
    nonce: ArrayBuffer;
    ciphertext: ArrayBuffer;
  }>;
  verificationKey: Readonly<{ keyId: string; publicKey: JsonWebKey }>;
}>;

type StoredOfflineEnvelope = Readonly<{
  householdBinding: string;
  deviceId: string;
  snapshotId: string;
  format: 1;
  context: OfflineEnvelope["context"];
  nonce: ArrayBuffer;
  ciphertext: ArrayBuffer;
}>;

export type OfflineEnvelopeRepositoryOptions = Readonly<{
  householdBinding: string;
  deviceId: string;
  dbName?: string;
}>;

export class OfflineEnvelopeConflictError extends Error {
  override name = "OfflineEnvelopeConflictError";
}

export class OfflineEnvelopeRepositoryError extends Error {
  override name = "OfflineEnvelopeRepositoryError";
}

export class OfflineDeviceConflictError extends Error {
  override name = "OfflineDeviceConflictError";
}

function scopePart(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    new TextEncoder().encode(value).byteLength > MAX_SCOPE_PART ||
    [...value].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127;
    })
  )
    throw new OfflineEnvelopeRepositoryError(`Invalid ${label}.`);
  return value;
}

function buffer(value: Uint8Array): ArrayBuffer {
  return value.slice().buffer as ArrayBuffer;
}

function bytes(value: ArrayBuffer): Uint8Array {
  return new Uint8Array(value.slice(0));
}

function recordKey(householdBinding: string, deviceId: string, snapshotId: string) {
  return [householdBinding, deviceId, snapshotId];
}

function asEnvelope(record: StoredOfflineEnvelope): OfflineEnvelope {
  if (
    !record ||
    record.format !== 1 ||
    Object.keys(record).sort().join(",") !==
      "ciphertext,context,deviceId,format,householdBinding,nonce,snapshotId" ||
    !record.context ||
    !(record.nonce instanceof ArrayBuffer) ||
    !(record.ciphertext instanceof ArrayBuffer) ||
    record.nonce.byteLength !== 12 ||
    record.ciphertext.byteLength <= 16 ||
    record.ciphertext.byteLength > 256 * 1024 + 16
  )
    throw new OfflineEnvelopeRepositoryError("Invalid stored offline snapshot.");
  if (
    record.context.householdBinding !== record.householdBinding ||
    record.context.deviceId !== record.deviceId ||
    record.context.snapshotId !== record.snapshotId
  )
    throw new OfflineEnvelopeRepositoryError("Offline snapshot scope is corrupt.");
  const envelope: OfflineEnvelope = {
    format: 1,
    context: { ...record.context },
    nonce: bytes(record.nonce),
    ciphertext: bytes(record.ciphertext),
  };
  validateOfflineEnvelopeRecord(envelope);
  return envelope;
}

function validBase64UrlCoordinate(value: unknown): value is string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  try {
    const decoded = atob(value.replaceAll("-", "+").replaceAll("_", "/") + "=");
    return decoded.length === 32;
  } catch {
    return false;
  }
}

export function validateOfflinePublicKey(value: unknown): asserts value is JsonWebKey {
  if (!value || typeof value !== "object")
    throw new OfflineEnvelopeRepositoryError("Invalid verification key.");
  const key = value as Record<string, unknown>;
  if (
    Object.keys(key).sort().join(",") !== "crv,ext,key_ops,kty,x,y" ||
    key.kty !== "EC" ||
    key.crv !== "P-256" ||
    key.ext !== true ||
    !Array.isArray(key.key_ops) ||
    key.key_ops.length !== 1 ||
    key.key_ops[0] !== "verify" ||
    !validBase64UrlCoordinate(key.x) ||
    !validBase64UrlCoordinate(key.y)
  )
    throw new OfflineEnvelopeRepositoryError("Invalid verification key.");
}

export function validateOfflineWrappedKey(value: unknown): asserts value is WrappedOfflineKey {
  if (!value || typeof value !== "object")
    throw new OfflineEnvelopeRepositoryError("Invalid wrapped key.");
  const key = value as Record<string, unknown>;
  const context = key.context as Record<string, unknown>;
  if (
    Object.keys(key).sort().join(",") !== "ciphertext,context,format,nonce,salt" ||
    key.format !== 1 ||
    !context ||
    typeof context !== "object" ||
    context.keyVersion !== 1 ||
    (context.keyMethod !== "prf" && context.keyMethod !== "recovery") ||
    typeof context.householdBinding !== "string" ||
    typeof context.deviceId !== "string" ||
    !(key.salt instanceof Uint8Array) ||
    key.salt.byteLength !== 32 ||
    !(key.nonce instanceof Uint8Array) ||
    key.nonce.byteLength !== 12 ||
    !(key.ciphertext instanceof Uint8Array) ||
    key.ciphertext.byteLength !== 48
  )
    throw new OfflineEnvelopeRepositoryError("Invalid wrapped key.");
  validateOfflineKeyWrapContext(context as WrappedOfflineKey["context"]);
}

function deviceKey(householdBinding: string, deviceId: string) {
  return [householdBinding, deviceId];
}

function asDevice(
  record: StoredOfflineDevice,
  householdBinding: string,
  deviceId: string,
): OfflineDeviceRecord {
  if (
    !record ||
    Object.keys(record).sort().join(",") !==
      "deviceId,envelope,householdBinding,verificationKey,wrappedKey" ||
    record.householdBinding !== householdBinding ||
    record.deviceId !== deviceId ||
    !record.envelope ||
    !record.wrappedKey ||
    !record.verificationKey
  )
    throw new OfflineEnvelopeRepositoryError("Invalid stored offline device.");
  const envelope = asEnvelope(record.envelope);
  const wrappedKey = record.wrappedKey;
  if (
    Object.keys(wrappedKey).sort().join(",") !== "ciphertext,context,format,nonce,salt" ||
    wrappedKey.format !== 1 ||
    !(wrappedKey.salt instanceof ArrayBuffer) ||
    !(wrappedKey.nonce instanceof ArrayBuffer) ||
    !(wrappedKey.ciphertext instanceof ArrayBuffer) ||
    wrappedKey.salt.byteLength !== 32 ||
    wrappedKey.nonce.byteLength !== 12 ||
    wrappedKey.ciphertext.byteLength !== 48
  )
    throw new OfflineEnvelopeRepositoryError("Invalid stored wrapped key.");
  const wrapped: WrappedOfflineKey = {
    format: 1,
    context: copyOfflineKeyWrapContext(wrappedKey.context),
    salt: bytes(wrappedKey.salt),
    nonce: bytes(wrappedKey.nonce),
    ciphertext: bytes(wrappedKey.ciphertext),
  };
  validateOfflineWrappedKey(wrapped);
  if (
    wrapped.context.householdBinding !== envelope.context.householdBinding ||
    wrapped.context.deviceId !== envelope.context.deviceId ||
    wrapped.context.householdBinding !== householdBinding ||
    wrapped.context.deviceId !== deviceId
  )
    throw new OfflineEnvelopeRepositoryError("Offline device scope is corrupt.");
  const verificationKey = record.verificationKey;
  if (
    Object.keys(verificationKey).sort().join(",") !== "keyId,publicKey" ||
    typeof verificationKey.keyId !== "string" ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(verificationKey.keyId)
  )
    throw new OfflineEnvelopeRepositoryError("Invalid stored verification key.");
  validateOfflinePublicKey(verificationKey.publicKey);
  return {
    envelope,
    wrappedKey: wrapped,
    verificationKey: {
      keyId: verificationKey.keyId,
      publicKey: { ...verificationKey.publicKey, key_ops: ["verify"] },
    },
  };
}

function storedDevice(
  record: OfflineDeviceRecord,
  householdBinding: string,
  deviceId: string,
): StoredOfflineDevice {
  if (
    !record ||
    Object.keys(record).sort().join(",") !== "envelope,verificationKey,wrappedKey" ||
    !record.verificationKey ||
    Object.keys(record.verificationKey).sort().join(",") !== "keyId,publicKey"
  )
    throw new OfflineEnvelopeRepositoryError("Invalid offline device record.");
  validateOfflineEnvelopeRecord(record.envelope);
  validateOfflineWrappedKey(record.wrappedKey);
  if (
    record.envelope.context.householdBinding !== householdBinding ||
    record.envelope.context.deviceId !== deviceId ||
    record.wrappedKey.context.householdBinding !== householdBinding ||
    record.wrappedKey.context.deviceId !== deviceId
  )
    throw new OfflineEnvelopeRepositoryError("Offline device scope does not match this device.");
  if (
    typeof record.verificationKey.keyId !== "string" ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(record.verificationKey.keyId)
  )
    throw new OfflineEnvelopeRepositoryError("Invalid verification key ID.");
  validateOfflinePublicKey(record.verificationKey.publicKey);
  return {
    householdBinding,
    deviceId,
    envelope: {
      householdBinding,
      deviceId,
      snapshotId: record.envelope.context.snapshotId,
      format: 1,
      context: { ...record.envelope.context },
      nonce: buffer(record.envelope.nonce),
      ciphertext: buffer(record.envelope.ciphertext),
    },
    wrappedKey: {
      format: 1,
      context: copyOfflineKeyWrapContext(record.wrappedKey.context),
      salt: buffer(record.wrappedKey.salt),
      nonce: buffer(record.wrappedKey.nonce),
      ciphertext: buffer(record.wrappedKey.ciphertext),
    },
    verificationKey: {
      keyId: record.verificationKey.keyId,
      publicKey: { ...record.verificationKey.publicKey, key_ops: ["verify"] },
    },
  };
}

export class OfflineEnvelopeRepository {
  readonly #householdBinding: string;
  readonly #deviceId: string;
  readonly #dbName: string;
  #database: Promise<IDBDatabase> | null = null;

  constructor(options: OfflineEnvelopeRepositoryOptions) {
    this.#householdBinding = scopePart(options.householdBinding, "household binding");
    this.#deviceId = scopePart(options.deviceId, "device ID");
    this.#dbName = options.dbName ?? DATABASE_NAME;
  }

  async put(envelope: OfflineEnvelope): Promise<void> {
    validateOfflineEnvelopeRecord(envelope);
    if (
      envelope.context.householdBinding !== this.#householdBinding ||
      envelope.context.deviceId !== this.#deviceId
    )
      throw new OfflineEnvelopeRepositoryError(
        "Offline envelope scope does not match this device.",
      );
    const record: StoredOfflineEnvelope = {
      householdBinding: this.#householdBinding,
      deviceId: this.#deviceId,
      snapshotId: envelope.context.snapshotId,
      format: 1,
      context: { ...envelope.context },
      nonce: buffer(envelope.nonce),
      ciphertext: buffer(envelope.ciphertext),
    };
    const database = await this.#open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      let conflict = false;
      transaction.oncomplete = () => {
        if (conflict) reject(new OfflineEnvelopeConflictError("Offline snapshot already exists."));
        else resolve();
      };
      transaction.onerror = () =>
        reject(
          conflict
            ? new OfflineEnvelopeConflictError("Offline snapshot already exists.")
            : (transaction.error ??
                new OfflineEnvelopeRepositoryError("Offline snapshot write failed.")),
        );
      transaction.onabort = () => {
        reject(
          conflict
            ? new OfflineEnvelopeConflictError("Offline snapshot already exists.")
            : (transaction.error ??
                new OfflineEnvelopeRepositoryError("Offline snapshot write aborted.")),
        );
      };
      const request = store.add(record);
      request.onerror = (event) => {
        conflict = request.error?.name === "ConstraintError";
        if (conflict) event.preventDefault();
        if (!conflict) transaction.abort();
      };
    });
  }

  async get(snapshotId: string): Promise<OfflineEnvelope | null> {
    const id = scopePart(snapshotId, "snapshot ID");
    const database = await this.#open();
    const record = await this.#request<StoredOfflineEnvelope | undefined>(() =>
      database
        .transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .get(recordKey(this.#householdBinding, this.#deviceId, id)),
    );
    return record ? asEnvelope(record) : null;
  }

  async list(): Promise<OfflineEnvelope[]> {
    const database = await this.#open();
    const records = await this.#request<StoredOfflineEnvelope[]>(() =>
      database
        .transaction(STORE_NAME, "readonly")
        .objectStore(STORE_NAME)
        .getAll(
          IDBKeyRange.bound(
            recordKey(this.#householdBinding, this.#deviceId, ""),
            [this.#householdBinding, this.#deviceId, []],
            false,
            true,
          ),
        ),
    );
    return records.map(asEnvelope);
  }

  async remove(snapshotId: string): Promise<boolean> {
    const id = scopePart(snapshotId, "snapshot ID");
    const database = await this.#open();
    return new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const store = transaction.objectStore(STORE_NAME);
      let existed = false;
      transaction.oncomplete = () => resolve(existed);
      transaction.onerror = () =>
        reject(
          transaction.error ??
            new OfflineEnvelopeRepositoryError("Offline snapshot removal failed."),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ??
            new OfflineEnvelopeRepositoryError("Offline snapshot removal aborted."),
        );
      const lookup = store.get(recordKey(this.#householdBinding, this.#deviceId, id));
      lookup.onerror = () => transaction.abort();
      lookup.onsuccess = () => {
        existed = lookup.result !== undefined;
        if (existed) store.delete(recordKey(this.#householdBinding, this.#deviceId, id));
      };
    });
  }

  async saveDevice(record: OfflineDeviceRecord, expectedSnapshotId: string | null): Promise<void> {
    const expected =
      expectedSnapshotId === null ? null : scopePart(expectedSnapshotId, "expected snapshot ID");
    // Validate and copy the complete record before opening the database so caller mutations cannot race the write.
    const stored = storedDevice(record, this.#householdBinding, this.#deviceId);
    const database = await this.#open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(DEVICE_STORE_NAME, "readwrite");
      const store = transaction.objectStore(DEVICE_STORE_NAME);
      let conflict = false;
      transaction.oncomplete = () =>
        conflict
          ? reject(new OfflineDeviceConflictError("Offline device snapshot changed."))
          : resolve();
      transaction.onerror = () =>
        reject(
          conflict
            ? new OfflineDeviceConflictError("Offline device snapshot changed.")
            : (transaction.error ??
                new OfflineEnvelopeRepositoryError("Offline device write failed.")),
        );
      transaction.onabort = () =>
        reject(
          conflict
            ? new OfflineDeviceConflictError("Offline device snapshot changed.")
            : (transaction.error ??
                new OfflineEnvelopeRepositoryError("Offline device write aborted.")),
        );
      const lookup = store.get(deviceKey(this.#householdBinding, this.#deviceId));
      lookup.onerror = () => transaction.abort();
      lookup.onsuccess = () => {
        const existing = lookup.result as StoredOfflineDevice | undefined;
        const current = existing?.envelope?.snapshotId ?? null;
        if (current !== expected) {
          conflict = true;
          transaction.abort();
          return;
        }
        store.put(stored);
      };
    });
  }

  async getDevice(): Promise<OfflineDeviceRecord | null> {
    const database = await this.#open();
    const record = await this.#request<StoredOfflineDevice | undefined>(() =>
      database
        .transaction(DEVICE_STORE_NAME, "readonly")
        .objectStore(DEVICE_STORE_NAME)
        .get(deviceKey(this.#householdBinding, this.#deviceId)),
    );
    return record ? asDevice(record, this.#householdBinding, this.#deviceId) : null;
  }

  async deleteDevice(): Promise<boolean> {
    const database = await this.#open();
    return new Promise<boolean>((resolve, reject) => {
      const transaction = database.transaction(DEVICE_STORE_NAME, "readwrite");
      const store = transaction.objectStore(DEVICE_STORE_NAME);
      let existed = false;
      transaction.oncomplete = () => resolve(existed);
      transaction.onerror = () =>
        reject(
          transaction.error ?? new OfflineEnvelopeRepositoryError("Offline device removal failed."),
        );
      transaction.onabort = () =>
        reject(
          transaction.error ??
            new OfflineEnvelopeRepositoryError("Offline device removal aborted."),
        );
      const lookup = store.get(deviceKey(this.#householdBinding, this.#deviceId));
      lookup.onerror = () => transaction.abort();
      lookup.onsuccess = () => {
        existed = lookup.result !== undefined;
        if (existed) store.delete(deviceKey(this.#householdBinding, this.#deviceId));
      };
    });
  }

  close(): void {
    void this.#database?.then((database) => database.close()).catch(() => undefined);
    this.#database = null;
  }

  async #open(): Promise<IDBDatabase> {
    if (this.#database) return this.#database;
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.#dbName, DATABASE_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME))
          database.createObjectStore(STORE_NAME, {
            keyPath: ["householdBinding", "deviceId", "snapshotId"],
          });
        if (!database.objectStoreNames.contains(DEVICE_STORE_NAME))
          database.createObjectStore(DEVICE_STORE_NAME, {
            keyPath: ["householdBinding", "deviceId"],
          });
      };
      request.onerror = () =>
        reject(
          request.error ?? new OfflineEnvelopeRepositoryError("Offline storage could not open."),
        );
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          this.#database = null;
        };
        resolve(database);
      };
    });
    const databasePromise = opening.catch((error) => {
      if (this.#database === databasePromise) this.#database = null;
      throw error;
    });
    this.#database = databasePromise;
    return databasePromise;
  }

  #request<T>(create: () => IDBRequest<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const request = create();
      request.onerror = () =>
        reject(
          request.error ?? new OfflineEnvelopeRepositoryError("Offline storage request failed."),
        );
      request.onsuccess = () => {
        resolve(request.result);
      };
    });
  }
}
