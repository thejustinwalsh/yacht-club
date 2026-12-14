import type { OfflineAuthorizedPlan } from "../../security/offline-authorization.ts";
import { verifyOfflineAuthorization } from "../../security/offline-authorization.ts";
import {
  sealOfflineEnvelope,
  validateOfflineEnvelopeRecord,
} from "../../security/offline-envelope.ts";
import {
  enrollOfflineKey,
  copyOfflineKeyWrapContext,
  type OfflineKeyMethod,
  type OfflineKeyWrapContext,
} from "../../security/offline-key-wrap.ts";
import { OfflinePlanSession } from "../../security/offline-plan-session.ts";
import {
  decodeOfflineAuthorizedPlan,
  encodeOfflineAuthorizedPlan,
} from "../../security/offline-authorized-plan-codec.ts";
import type { OfflinePlanProjection } from "../../domain/src/offline-plan.ts";
import {
  validateOfflinePublicKey,
  validateOfflineWrappedKey,
  type OfflineDeviceRecord,
} from "./offline-envelope-repository.ts";

export type { OfflineDeviceRecord };

export type OfflineVerificationKey = Readonly<{
  keyId: string;
  publicKey: JsonWebKey;
}>;

export type OfflinePlanDeviceRepository = Readonly<{
  saveDevice(record: OfflineDeviceRecord, expectedSnapshotId: string | null): Promise<void>;
  getDevice(): Promise<OfflineDeviceRecord | null>;
  deleteDevice(): Promise<void | boolean>;
}>;

export type OfflinePlanControllerOptions = Readonly<{
  householdBinding: string;
  deviceId: string;
  repository: OfflinePlanDeviceRepository;
  now?: () => Date;
}>;

export type OfflinePlanEnrollment = Readonly<{
  snapshot: OfflineAuthorizedPlan;
  verificationKey: OfflineVerificationKey;
  unlockMaterial: Uint8Array;
  keyMethod: OfflineKeyMethod;
  prf?: OfflineKeyWrapContext["prf"];
  expectedSnapshotId: string | null;
}>;

export class OfflinePlanControllerError extends Error {
  override name = "OfflinePlanControllerError";
}

function copyJwk(value: JsonWebKey): JsonWebKey {
  try {
    validateOfflinePublicKey(value);
    const encoded = new TextEncoder().encode(JSON.stringify(value));
    if (encoded.byteLength > 4096) throw new Error();
    return JSON.parse(new TextDecoder().decode(encoded)) as JsonWebKey;
  } catch {
    throw new OfflinePlanControllerError("Offline verification key is invalid.");
  }
}

function copyVerificationKey(value: OfflineVerificationKey): OfflineVerificationKey {
  if (!value || typeof value.keyId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(value.keyId))
    throw new OfflinePlanControllerError("Offline verification key ID is invalid.");
  return { keyId: value.keyId, publicKey: copyJwk(value.publicKey) };
}

function copyMaterial(value: Uint8Array): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength !== 32)
    throw new OfflinePlanControllerError("Offline unlock material must be exactly 32 bytes.");
  return new Uint8Array(value);
}

async function importVerificationKey(jwk: JsonWebKey): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
  } catch {
    throw new OfflinePlanControllerError("Offline verification key is invalid.");
  }
}

function copyRecord(record: OfflineDeviceRecord): OfflineDeviceRecord {
  validateOfflineEnvelopeRecord(record.envelope);
  try {
    validateOfflineWrappedKey(record.wrappedKey);
  } catch {
    throw new OfflinePlanControllerError("Stored offline key is invalid.");
  }
  return {
    envelope: {
      ...record.envelope,
      context: { ...record.envelope.context },
      nonce: new Uint8Array(record.envelope.nonce),
      ciphertext: new Uint8Array(record.envelope.ciphertext),
    },
    wrappedKey: {
      ...record.wrappedKey,
      context: copyOfflineKeyWrapContext(record.wrappedKey.context),
      salt: new Uint8Array(record.wrappedKey.salt),
      nonce: new Uint8Array(record.wrappedKey.nonce),
      ciphertext: new Uint8Array(record.wrappedKey.ciphertext),
    },
    verificationKey: {
      keyId: record.verificationKey.keyId,
      publicKey: copyJwk(record.verificationKey.publicKey),
    },
  };
}

export class OfflinePlanController {
  readonly #householdBinding: string;
  readonly #deviceId: string;
  readonly #repository: OfflinePlanDeviceRepository;
  readonly #now: () => Date;
  #generation = 0;
  #session: OfflinePlanSession | undefined;

  constructor(options: OfflinePlanControllerOptions) {
    this.#householdBinding = options.householdBinding;
    this.#deviceId = options.deviceId;
    this.#repository = options.repository;
    this.#now = options.now ?? (() => new Date());
  }

  async enroll(input: OfflinePlanEnrollment): Promise<void> {
    const generation = ++this.#generation;
    this.#session?.lock();
    this.#session = undefined;
    const material = copyMaterial(input.unlockMaterial);
    try {
      const expectedSnapshotId = input.expectedSnapshotId;
      const keyMethod = input.keyMethod;
      const prf = input.prf ? { ...input.prf } : undefined;
      const verificationKey = copyVerificationKey(input.verificationKey);
      if (input.snapshot.authorization.keyId !== verificationKey.keyId)
        throw new OfflinePlanControllerError("Offline signing key ID does not match.");
      if (
        input.snapshot.context.householdBinding !== this.#householdBinding ||
        input.snapshot.context.deviceId !== this.#deviceId
      )
        throw new OfflinePlanControllerError(
          "Offline snapshot binding does not match this device.",
        );
      const snapshotBytes = encodeOfflineAuthorizedPlan(input.snapshot);
      let snapshot: OfflineAuthorizedPlan;
      try {
        snapshot = decodeOfflineAuthorizedPlan(snapshotBytes);
      } finally {
        snapshotBytes.fill(0);
      }
      const publicKey = await importVerificationKey(verificationKey.publicKey);
      this.#assertCurrent(generation);
      await verifyOfflineAuthorization(snapshot, publicKey, snapshot.context, this.#now());
      this.#assertCurrent(generation);
      const keyContext: OfflineKeyWrapContext = {
        householdBinding: this.#householdBinding,
        deviceId: this.#deviceId,
        keyVersion: 1,
        keyMethod,
        ...(prf ? { prf } : {}),
      };
      const enrolled = await enrollOfflineKey(material, keyContext);
      this.#assertCurrent(generation);
      const plaintext = encodeOfflineAuthorizedPlan(snapshot);
      try {
        const envelope = await sealOfflineEnvelope(
          plaintext,
          enrolled.key,
          snapshot.context,
          this.#now(),
        );
        this.#assertCurrent(generation);
        await this.#repository.saveDevice(
          {
            envelope,
            wrappedKey: enrolled.wrapped,
            verificationKey: {
              keyId: verificationKey.keyId,
              publicKey: copyJwk(verificationKey.publicKey),
            },
          },
          expectedSnapshotId,
        );
        // A completed durable write remains successful if a lock arrived while
        // it committed. Locking prevents disclosure; it cannot undo storage.
      } finally {
        plaintext.fill(0);
      }
    } finally {
      material.fill(0);
    }
  }

  async unlock(unlockMaterial: Uint8Array): Promise<OfflinePlanProjection | null> {
    const generation = ++this.#generation;
    this.#session?.lock();
    this.#session = undefined;
    const material = copyMaterial(unlockMaterial);
    try {
      const stored = await this.#repository.getDevice();
      this.#assertCurrent(generation);
      if (!stored) return null;
      const record = copyRecord(stored);
      if (
        record.envelope.context.householdBinding !== this.#householdBinding ||
        record.envelope.context.deviceId !== this.#deviceId ||
        record.wrappedKey.context.householdBinding !== this.#householdBinding ||
        record.wrappedKey.context.deviceId !== this.#deviceId
      )
        throw new OfflinePlanControllerError("Stored offline device binding does not match.");
      const publicKey = await importVerificationKey(record.verificationKey.publicKey);
      this.#assertCurrent(generation);
      const keyContext = record.wrappedKey.context;
      const session = new OfflinePlanSession({
        keyContext,
        envelopeContext: record.envelope.context,
        authorizationPublicKey: publicKey,
        now: this.#now,
      });
      const projection = await session.unlock({
        unlockMaterial: material,
        wrappedKey: record.wrappedKey,
        envelope: record.envelope,
      });
      try {
        this.#assertCurrent(generation);
        this.#session = session;
        return projection;
      } catch (error) {
        session.lock();
        throw error;
      }
    } finally {
      material.fill(0);
    }
  }

  read(): OfflinePlanProjection | null {
    return this.#session?.read() ?? null;
  }

  lock(): void {
    this.#generation += 1;
    this.#session?.lock();
    this.#session = undefined;
  }

  async deleteDevice(): Promise<void> {
    this.lock();
    await this.#repository.deleteDevice();
  }

  #assertCurrent(generation: number): void {
    if (generation !== this.#generation)
      throw new OfflinePlanControllerError("Offline plan operation was superseded.");
  }
}
