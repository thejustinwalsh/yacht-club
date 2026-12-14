import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  openSync,
  closeSync,
  fstatSync,
  readSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export type ProviderSecretIdentity = Readonly<{
  householdId: string;
  connectionId: string;
  provider: "simplefin";
}>;
const MAX_SECRET_BYTES = 16_384;
const FAILURE = "Provider credential could not be opened.";
function context(identity: ProviderSecretIdentity): Buffer {
  if (
    identity.provider !== "simplefin" ||
    ![identity.householdId, identity.connectionId].every(
      (id) =>
        typeof id === "string" &&
        id.length > 0 &&
        id.length <= 128 &&
        !/[\u0000-\u001f]/.test(id),
    )
  )
    throw new TypeError("Invalid provider credential identity.");
  return Buffer.from(
    JSON.stringify([
      "yacht-provider-secret",
      1,
      identity.provider,
      identity.householdId,
      identity.connectionId,
    ]),
  );
}
function keyBytes(key: Uint8Array): Buffer {
  if (!(key instanceof Uint8Array) || key.byteLength !== 32)
    throw new TypeError("Provider encryption requires a 32-byte key.");
  return Buffer.from(key);
}
function decode(value: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error(FAILURE);
  const bytes = Buffer.from(value, "base64url");
  if (bytes.toString("base64url") !== value) throw new Error(FAILURE);
  return bytes;
}
/** AES-GCM binds credentials to one household/provider/connection, including envelope version. */
export function sealProviderSecret(
  secret: string,
  identity: ProviderSecretIdentity,
  key: Uint8Array,
): string {
  if (
    typeof secret !== "string" ||
    !secret.length ||
    Buffer.byteLength(secret) > MAX_SECRET_BYTES
  )
    throw new TypeError("Invalid provider credential size.");
  const bytes = keyBytes(key),
    iv = randomBytes(12);
  try {
    const cipher = createCipheriv("aes-256-gcm", bytes, iv);
    cipher.setAAD(context(identity));
    const ciphertext = Buffer.concat([
      cipher.update(secret, "utf8"),
      cipher.final(),
    ]);
    return [
      "yc1",
      iv.toString("base64url"),
      ciphertext.toString("base64url"),
      cipher.getAuthTag().toString("base64url"),
    ].join(".");
  } finally {
    bytes.fill(0);
  }
}
export function openProviderSecret(
  envelope: string,
  identity: ProviderSecretIdentity,
  key: Uint8Array,
): string {
  const bytes = keyBytes(key);
  try {
    if (typeof envelope !== "string" || envelope.length > 23_000)
      throw new Error();
    const parts = envelope.split(".");
    if (parts.length !== 4 || parts[0] !== "yc1") throw new Error();
    const iv = decode(parts[1]),
      ciphertext = decode(parts[2]),
      tag = decode(parts[3]);
    if (
      iv.length !== 12 ||
      tag.length !== 16 ||
      !ciphertext.length ||
      ciphertext.length > MAX_SECRET_BYTES
    )
      throw new Error();
    const cipher = createDecipheriv("aes-256-gcm", bytes, iv);
    cipher.setAAD(context(identity));
    cipher.setAuthTag(tag);
    return Buffer.concat([cipher.update(ciphertext), cipher.final()]).toString(
      "utf8",
    );
  } catch {
    throw new Error(FAILURE);
  } finally {
    bytes.fill(0);
  }
}
/** Load only an operator-mounted base64 key, never a generated/recoverable default. */
export function readProviderSecretKey(
  file: string,
  repositoryRoot = process.cwd(),
): Buffer {
  try {
    if (!isAbsolute(file)) throw new Error();
    const canonical = realpathSync(file),
      root = realpathSync(resolve(repositoryRoot));
    const within = relative(root, canonical);
    if (!within || (!within.startsWith(".." + sep) && !isAbsolute(within)))
      throw new Error();
    const descriptor = openSync(canonical, "r");
    let raw: Buffer;
    try {
      const stat = fstatSync(descriptor);
      if (!stat.isFile() || stat.size > 128) throw new Error();
      const bounded = Buffer.alloc(129);
      const count = readSync(descriptor, bounded, 0, bounded.length, 0);
      if (count > 128) throw new Error();
      raw = bounded.subarray(0, count);
    } finally {
      closeSync(descriptor);
    }
    const text = raw.toString("utf8").trim();
    const key = Buffer.from(text, "base64");
    if (key.length !== 32 || key.toString("base64") !== text) throw new Error();
    return key;
  } catch {
    throw new Error(
      "Provider encryption key must be a valid private mounted file outside the application directory.",
    );
  }
}
