import { validateOfflinePrfMetadata, type OfflinePrfMetadata } from "./offline-prf.ts";

const WRAP_FORMAT = 1 as const;
const KEY_VERSION = 1 as const;
const MATERIAL_BYTES = 32;
const SALT_BYTES = 32;
const NONCE_BYTES = 12;
const DEK_BYTES = 32;
const TAG_BYTES = 16;
const MAX_CONTEXT_BYTES = 256;
const METHOD_VALUES = ["prf", "recovery"] as const;

export type OfflineKeyMethod = (typeof METHOD_VALUES)[number];

export type OfflineKeyWrapContext = Readonly<{
  householdBinding: string;
  deviceId: string;
  keyVersion: 1;
  keyMethod: OfflineKeyMethod;
  prf?: OfflinePrfMetadata;
}>;

export type WrappedOfflineKey = Readonly<{
  format: 1;
  context: OfflineKeyWrapContext;
  salt: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}>;

export class OfflineKeyWrapError extends Error {
  override name = "OfflineKeyWrapError";
}

function source(value: Uint8Array): BufferSource {
  return value as unknown as BufferSource;
}

export function validateOfflineKeyWrapContext(context: OfflineKeyWrapContext): void {
  if (
    !context ||
    context.keyVersion !== KEY_VERSION ||
    !METHOD_VALUES.includes(context.keyMethod) ||
    Object.keys(context).sort().join(",") !==
      (context.keyMethod === "prf"
        ? "deviceId,householdBinding,keyMethod,keyVersion,prf"
        : "deviceId,householdBinding,keyMethod,keyVersion")
  )
    throw new OfflineKeyWrapError("Invalid offline key context.");
  if (context.keyMethod === "prf") validateOfflinePrfMetadata(context.prf);
  for (const value of [context.householdBinding, context.deviceId]) {
    if (
      typeof value !== "string" ||
      value.length === 0 ||
      new TextEncoder().encode(value).byteLength > MAX_CONTEXT_BYTES ||
      [...value].some((character) => {
        const code = character.codePointAt(0) ?? 0;
        return code < 32 || code === 127;
      })
    )
      throw new OfflineKeyWrapError("Invalid offline key context.");
  }
}

export function copyOfflineKeyWrapContext(context: OfflineKeyWrapContext): OfflineKeyWrapContext {
  validateOfflineKeyWrapContext(context);
  return Object.freeze({
    ...context,
    ...(context.prf ? { prf: Object.freeze({ ...context.prf }) } : {}),
  });
}

function contextText(context: OfflineKeyWrapContext): string {
  validateOfflineKeyWrapContext(context);
  return JSON.stringify([
    "yacht-club-offline-key-wrap",
    context.keyVersion,
    context.keyMethod,
    context.householdBinding,
    context.deviceId,
    ...(context.prf
      ? [[context.prf.version, context.prf.rpId, context.prf.credentialId, context.prf.salt]]
      : []),
  ]);
}

function associatedData(
  context: OfflineKeyWrapContext,
  salt: Uint8Array,
  nonce: Uint8Array,
): BufferSource {
  return source(
    new TextEncoder().encode(
      JSON.stringify([
        "yacht-club-offline-key-wrap-aad",
        WRAP_FORMAT,
        contextText(context),
        Array.from(salt),
        Array.from(nonce),
      ]),
    ),
  );
}

function materialCopy(material: Uint8Array): Uint8Array {
  if (!(material instanceof Uint8Array) || material.byteLength !== MATERIAL_BYTES)
    throw new OfflineKeyWrapError("Offline unlock material must be exactly 32 bytes.");
  return new Uint8Array(material);
}

function validateOperationalKey(key: CryptoKey): void {
  if (
    !(key instanceof CryptoKey) ||
    key.type !== "secret" ||
    key.extractable ||
    key.algorithm.name !== "AES-GCM" ||
    !("length" in key.algorithm) ||
    key.algorithm.length !== 256 ||
    key.usages.slice().sort().join(",") !== "decrypt,encrypt"
  )
    throw new OfflineKeyWrapError("Offline key is not a non-exportable AES-256-GCM key.");
}

function validateWrapped(value: WrappedOfflineKey): void {
  if (
    !value ||
    value.format !== WRAP_FORMAT ||
    Object.keys(value).sort().join(",") !== "ciphertext,context,format,nonce,salt"
  )
    throw new OfflineKeyWrapError("Invalid offline wrapped key.");
  validateOfflineKeyWrapContext(value.context);
  if (!(value.salt instanceof Uint8Array) || value.salt.byteLength !== SALT_BYTES)
    throw new OfflineKeyWrapError("Invalid offline key salt.");
  if (!(value.nonce instanceof Uint8Array) || value.nonce.byteLength !== NONCE_BYTES)
    throw new OfflineKeyWrapError("Invalid offline key nonce.");
  if (
    !(value.ciphertext instanceof Uint8Array) ||
    value.ciphertext.byteLength !== DEK_BYTES + TAG_BYTES
  )
    throw new OfflineKeyWrapError("Invalid offline key ciphertext.");
}

async function wrappingKey(
  material: Uint8Array,
  salt: Uint8Array,
  context: OfflineKeyWrapContext,
): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", source(material), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: source(salt),
      info: new TextEncoder().encode(contextText(context)),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function enrollOfflineKey(
  unlockMaterial: Uint8Array,
  context: OfflineKeyWrapContext,
): Promise<Readonly<{ key: CryptoKey; wrapped: WrappedOfflineKey }>> {
  const storedContext = copyOfflineKeyWrapContext(context);
  const material = materialCopy(unlockMaterial);
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  const rawDek = crypto.getRandomValues(new Uint8Array(DEK_BYTES));
  try {
    const kek = await wrappingKey(material, salt, storedContext);
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        {
          name: "AES-GCM",
          iv: source(nonce),
          additionalData: associatedData(storedContext, salt, nonce),
        },
        kek,
        source(rawDek),
      ),
    );
    const key = await crypto.subtle.importKey("raw", source(rawDek), { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
    validateOperationalKey(key);
    return {
      key,
      wrapped: Object.freeze({
        format: WRAP_FORMAT,
        context: storedContext,
        salt: new Uint8Array(salt),
        nonce: new Uint8Array(nonce),
        ciphertext: new Uint8Array(ciphertext),
      }),
    };
  } finally {
    material.fill(0);
    rawDek.fill(0);
  }
}

export async function unlockOfflineKey(
  unlockMaterial: Uint8Array,
  wrapped: WrappedOfflineKey,
  expectedContext: OfflineKeyWrapContext,
): Promise<CryptoKey> {
  validateWrapped(wrapped);
  const storedWrapped: WrappedOfflineKey = Object.freeze({
    format: WRAP_FORMAT,
    context: copyOfflineKeyWrapContext(wrapped.context),
    salt: new Uint8Array(wrapped.salt),
    nonce: new Uint8Array(wrapped.nonce),
    ciphertext: new Uint8Array(wrapped.ciphertext),
  });
  const storedContext = copyOfflineKeyWrapContext(expectedContext);
  if (contextText(storedWrapped.context) !== contextText(storedContext))
    throw new OfflineKeyWrapError("Offline key context mismatch.");
  const material = materialCopy(unlockMaterial);
  let rawDek: Uint8Array | undefined;
  try {
    const kek = await wrappingKey(material, storedWrapped.salt, storedContext);
    rawDek = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: "AES-GCM",
          iv: source(storedWrapped.nonce),
          additionalData: associatedData(storedContext, storedWrapped.salt, storedWrapped.nonce),
        },
        kek,
        source(storedWrapped.ciphertext),
      ),
    );
    if (rawDek.byteLength !== DEK_BYTES) throw new Error();
    const key = await crypto.subtle.importKey("raw", source(rawDek), { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
    validateOperationalKey(key);
    return key;
  } catch {
    throw new OfflineKeyWrapError("Offline key unlock failed.");
  } finally {
    material.fill(0);
    rawDek?.fill(0);
  }
}
