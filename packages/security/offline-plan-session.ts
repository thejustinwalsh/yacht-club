import {
  openOfflineEnvelope,
  validateOfflineEnvelopeRecord,
  type OfflineEnvelope,
  type OfflineEnvelopeContext,
} from "./offline-envelope.ts";
import {
  unlockOfflineKey,
  copyOfflineKeyWrapContext,
  type OfflineKeyWrapContext,
  type WrappedOfflineKey,
} from "./offline-key-wrap.ts";
import { verifyOfflineAuthorization } from "./offline-authorization.ts";
import { decodeOfflineAuthorizedPlan } from "./offline-authorized-plan-codec.ts";
import type { OfflinePlanProjection } from "../domain/src/offline-plan.ts";

export type OfflinePlanSessionOptions = Readonly<{
  keyContext: OfflineKeyWrapContext;
  envelopeContext: OfflineEnvelopeContext;
  authorizationPublicKey: CryptoKey;
  now?: () => Date;
}>;

export type OfflinePlanUnlockInput = Readonly<{
  unlockMaterial: Uint8Array;
  wrappedKey: WrappedOfflineKey;
  envelope: OfflineEnvelope;
}>;

export class OfflinePlanSessionError extends Error {
  override name = "OfflinePlanSessionError";
}

function copyContext<T extends object>(context: T): T {
  return Object.freeze({ ...context }) as T;
}

function copyProjection(value: OfflinePlanProjection): OfflinePlanProjection {
  return {
    setupRevision: value.setupRevision,
    completedAt: value.completedAt,
    source: { asOf: value.source.asOf },
    preview: {
      status: value.preview.status,
      period: value.preview.period
        ? { startsOn: value.preview.period.startsOn, endsOn: value.preview.period.endsOn }
        : null,
      nextExpectedPaydayOn: value.preview.nextExpectedPaydayOn,
      reserved: value.preview.reserved
        ? { currency: value.preview.reserved.currency, minor: value.preview.reserved.minor }
        : null,
      safeToSpend: value.preview.safeToSpend
        ? { currency: value.preview.safeToSpend.currency, minor: value.preview.safeToSpend.minor }
        : null,
    },
  };
}

function clockDate(clock: () => Date): Date {
  const value = clock();
  if (!(value instanceof Date) || !Number.isFinite(value.getTime()))
    throw new OfflinePlanSessionError("Offline session clock is invalid.");
  return new Date(value.getTime());
}

export class OfflinePlanSession {
  readonly #keyContext: OfflineKeyWrapContext;
  readonly #envelopeContext: OfflineEnvelopeContext;
  readonly #authorizationPublicKey: CryptoKey;
  readonly #now: () => Date;
  #generation = 0;
  #projection: OfflinePlanProjection | undefined;

  constructor(options: OfflinePlanSessionOptions) {
    this.#keyContext = copyOfflineKeyWrapContext(options.keyContext);
    this.#envelopeContext = copyContext(options.envelopeContext);
    this.#authorizationPublicKey = options.authorizationPublicKey;
    this.#now = options.now ?? (() => new Date());
    if (
      this.#keyContext.householdBinding !== this.#envelopeContext.householdBinding ||
      this.#keyContext.deviceId !== this.#envelopeContext.deviceId
    )
      throw new OfflinePlanSessionError("Offline key and envelope bindings do not match.");
  }

  async unlock(input: OfflinePlanUnlockInput): Promise<OfflinePlanProjection> {
    const generation = ++this.#generation;
    this.#projection = undefined;
    validateOfflineEnvelopeRecord(input.envelope);
    // unlockOfflineKey validates and snapshots this record before its first await.
    const wrappedKey = input.wrappedKey;
    const envelope: OfflineEnvelope = {
      ...input.envelope,
      context: { ...input.envelope.context },
      nonce: new Uint8Array(input.envelope.nonce),
      ciphertext: new Uint8Array(input.envelope.ciphertext),
    };
    if (
      wrappedKey.context.householdBinding !== this.#envelopeContext.householdBinding ||
      wrappedKey.context.deviceId !== this.#envelopeContext.deviceId ||
      envelope.context.householdBinding !== this.#envelopeContext.householdBinding ||
      envelope.context.deviceId !== this.#envelopeContext.deviceId
    )
      throw new OfflinePlanSessionError("Offline snapshot binding does not match the session.");

    {
      const key = await unlockOfflineKey(input.unlockMaterial, wrappedKey, this.#keyContext);
      this.#assertCurrent(generation);
      const plaintext = await openOfflineEnvelope(
        envelope,
        key,
        this.#envelopeContext,
        clockDate(this.#now),
      );
      try {
        this.#assertCurrent(generation);
        const bundle = decodeOfflineAuthorizedPlan(plaintext);
        const projection = await verifyOfflineAuthorization(
          bundle,
          this.#authorizationPublicKey,
          this.#envelopeContext,
          clockDate(this.#now),
        );
        this.#assertCurrent(generation);
        this.#assertUnexpired();
        this.#projection = projection;
        return copyProjection(projection);
      } finally {
        plaintext.fill(0);
      }
    }
  }

  read(): OfflinePlanProjection | null {
    if (!this.#projection) return null;
    try {
      this.#assertUnexpired();
    } catch (error) {
      this.lock();
      if (error instanceof OfflinePlanSessionError) return null;
      throw error;
    }
    return copyProjection(this.#projection);
  }

  lock(): void {
    this.#generation += 1;
    this.#projection = undefined;
  }

  #assertCurrent(generation: number): void {
    if (generation !== this.#generation)
      throw new OfflinePlanSessionError("Offline snapshot unlock was superseded.");
  }

  #assertUnexpired(): void {
    const now = clockDate(this.#now).getTime();
    const asOf = Date.parse(this.#envelopeContext.asOf);
    const expiresAt = Date.parse(this.#envelopeContext.expiresAt);
    if (!Number.isFinite(asOf) || !Number.isFinite(expiresAt) || now < asOf || now >= expiresAt)
      throw new OfflinePlanSessionError("Offline snapshot has expired.");
  }
}

export function createOfflinePlanSession(options: OfflinePlanSessionOptions): OfflinePlanSession {
  return new OfflinePlanSession(options);
}
