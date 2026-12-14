import { isMillisecondInstant } from "../domain/src/instant.ts";
const MAX_PLAINTEXT_BYTES = 256 * 1024;
const GCM_NONCE_BYTES = 12;
const GCM_TAG_BYTES = 16;
const MAX_CONTEXT_PART_BYTES = 256;

export type OfflineEnvelopeContext = Readonly<{
  format: 1;
  snapshotId: string;
  householdBinding: string;
  deviceId: string;
  asOf: string;
  expiresAt: string;
  sourceRevision: string;
}>;

export type OfflineEnvelope = Readonly<{
  format: 1;
  context: OfflineEnvelopeContext;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}>;

export class OfflineEnvelopeError extends Error {
  override name = "OfflineEnvelopeError";
}

function contextText(context: OfflineEnvelopeContext): string {
  validateOfflineEnvelopeContext(context);
  return JSON.stringify([
    "yacht-club-offline",
    context.format,
    context.snapshotId,
    context.householdBinding,
    context.deviceId,
    context.asOf,
    context.expiresAt,
    context.sourceRevision,
  ]);
}

export function validateOfflineEnvelopeContext(context: OfflineEnvelopeContext): void {
  if (!context || context.format !== 1)
    throw new OfflineEnvelopeError("Unsupported offline envelope format.");
  if (
    Object.keys(context).sort().join(",") !==
    "asOf,deviceId,expiresAt,format,householdBinding,snapshotId,sourceRevision"
  )
    throw new OfflineEnvelopeError("Invalid offline envelope context.");
  for (const value of [
    context.snapshotId,
    context.householdBinding,
    context.deviceId,
    context.asOf,
    context.expiresAt,
    context.sourceRevision,
  ]) {
    if (
      typeof value !== "string" ||
      value.length === 0 ||
      new TextEncoder().encode(value).byteLength > MAX_CONTEXT_PART_BYTES ||
      [...value].some((character) => {
        const code = character.codePointAt(0) ?? 0;
        return code < 32 || code === 127;
      })
    )
      throw new OfflineEnvelopeError("Invalid offline envelope context.");
  }
  if (!isMillisecondInstant(context.asOf) || !isMillisecondInstant(context.expiresAt))
    throw new OfflineEnvelopeError("Invalid offline envelope dates.");
  const asOf = Date.parse(context.asOf);
  const expiresAt = Date.parse(context.expiresAt);
  if (!Number.isFinite(asOf) || !Number.isFinite(expiresAt) || expiresAt <= asOf)
    throw new OfflineEnvelopeError("Invalid offline envelope dates.");
}

function validateKey(key: CryptoKey): void {
  if (
    !(key instanceof CryptoKey) ||
    key.type !== "secret" ||
    key.extractable ||
    !key.usages.includes("encrypt") ||
    !key.usages.includes("decrypt") ||
    key.algorithm.name !== "AES-GCM" ||
    !("length" in key.algorithm) ||
    key.algorithm.length !== 256 ||
    key.usages.slice().sort().join(",") !== "decrypt,encrypt"
  )
    throw new OfflineEnvelopeError("Offline envelope requires a non-exportable AES-256-GCM key.");
}

function validateNow(now: Date): number {
  const time = now.getTime();
  if (!Number.isFinite(time)) throw new OfflineEnvelopeError("Invalid offline envelope clock.");
  return time;
}

function bytes(value: Uint8Array, label: string, max: number): Uint8Array {
  if (!(value instanceof Uint8Array) || value.byteLength === 0 || value.byteLength > max)
    throw new OfflineEnvelopeError(`Invalid offline envelope ${label}.`);
  return value;
}

function equalContext(left: OfflineEnvelopeContext, right: OfflineEnvelopeContext): boolean {
  return contextText(left) === contextText(right);
}

function bufferSource(value: Uint8Array): ArrayBuffer {
  return value.slice().buffer as ArrayBuffer;
}

export async function sealOfflineEnvelope(
  plaintext: Uint8Array,
  key: CryptoKey,
  context: OfflineEnvelopeContext,
  now = new Date(),
): Promise<OfflineEnvelope> {
  validateKey(key);
  const data = bytes(plaintext, "plaintext", MAX_PLAINTEXT_BYTES);
  const storedContext = Object.freeze({ ...context });
  validateOfflineEnvelopeContext(storedContext);
  const currentTime = validateNow(now);
  if (
    currentTime < Date.parse(storedContext.asOf) ||
    currentTime >= Date.parse(storedContext.expiresAt)
  )
    throw new OfflineEnvelopeError("Offline envelope has expired.");
  const nonce = crypto.getRandomValues(new Uint8Array(GCM_NONCE_BYTES));
  // Own the buffer passed to Web Crypto so caller changes cannot race encryption,
  // and erase our temporary plaintext copy once Web Crypto has consumed it.
  const plaintextCopy = new Uint8Array(data);
  try {
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: bufferSource(nonce),
          additionalData: bufferSource(new TextEncoder().encode(contextText(storedContext))),
        },
        key,
        plaintextCopy.buffer,
      ),
    );
    return { format: 1, context: storedContext, nonce, ciphertext };
  } finally {
    plaintextCopy.fill(0);
  }
}

/** Structural persistence boundary; deliberately needs neither plaintext nor a key. */
export function validateOfflineEnvelopeRecord(envelope: OfflineEnvelope): void {
  if (
    !envelope ||
    envelope.format !== 1 ||
    Object.keys(envelope).sort().join(",") !== "ciphertext,context,format,nonce"
  )
    throw new OfflineEnvelopeError("Invalid offline envelope record.");
  validateOfflineEnvelopeContext(envelope.context);
  if (bytes(envelope.nonce, "nonce", GCM_NONCE_BYTES).byteLength !== GCM_NONCE_BYTES)
    throw new OfflineEnvelopeError("Invalid offline envelope nonce.");
  if (
    bytes(envelope.ciphertext, "ciphertext", MAX_PLAINTEXT_BYTES + GCM_TAG_BYTES).byteLength <=
    GCM_TAG_BYTES
  )
    throw new OfflineEnvelopeError("Invalid offline envelope ciphertext.");
}

export async function openOfflineEnvelope(
  envelope: OfflineEnvelope,
  key: CryptoKey,
  expectedContext: OfflineEnvelopeContext,
  now = new Date(),
): Promise<Uint8Array> {
  validateKey(key);
  validateOfflineEnvelopeRecord(envelope);
  if (
    !envelope ||
    envelope.format !== 1 ||
    Object.keys(envelope).sort().join(",") !== "ciphertext,context,format,nonce" ||
    !equalContext(envelope.context, expectedContext)
  )
    throw new OfflineEnvelopeError("Offline envelope context mismatch.");
  validateOfflineEnvelopeContext(expectedContext);
  const nonce = bytes(envelope.nonce, "nonce", GCM_NONCE_BYTES);
  if (nonce.byteLength !== GCM_NONCE_BYTES)
    throw new OfflineEnvelopeError("Invalid offline envelope nonce.");
  const ciphertext = bytes(envelope.ciphertext, "ciphertext", MAX_PLAINTEXT_BYTES + GCM_TAG_BYTES);
  const currentTime = validateNow(now);
  if (
    currentTime < Date.parse(expectedContext.asOf) ||
    currentTime >= Date.parse(expectedContext.expiresAt)
  )
    throw new OfflineEnvelopeError("Offline envelope has expired.");
  try {
    return new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: bufferSource(nonce),
          additionalData: bufferSource(new TextEncoder().encode(contextText(expectedContext))),
        },
        key,
        bufferSource(ciphertext),
      ),
    );
  } catch {
    throw new OfflineEnvelopeError("Offline envelope authentication failed.");
  }
}
