import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { PushCredentialCrypto } from "../storage/push-subscriptions.ts";

type Identity = Readonly<{ householdId: string; deviceId: string }>;
type Credentials = Readonly<{ endpoint: string; p256dh: string; auth: string }>;
const failure = "Push credential could not be opened.";
function context(identity: Identity): Buffer {
  if (
    ![identity.householdId, identity.deviceId].every(
      (value) =>
        typeof value === "string" &&
        value.length > 0 &&
        value.length <= 128 &&
        !/[\u0000-\u001f\u007f]/.test(value),
    )
  )
    throw new TypeError("Invalid push credential identity.");
  return Buffer.from(
    JSON.stringify(["yacht-push-subscription", 1, identity.householdId, identity.deviceId]),
  );
}
function keyBytes(key: Uint8Array): Buffer {
  if (!(key instanceof Uint8Array) || key.byteLength !== 32)
    throw new TypeError("Push encryption requires a 32-byte key.");
  return Buffer.from(key);
}
function encoded(value: string): Buffer {
  const bytes = Buffer.from(value, "base64url");
  if (!value || bytes.toString("base64url") !== value) throw new Error(failure);
  return bytes;
}
export function createPushCredentialCrypto(key: Uint8Array): PushCredentialCrypto {
  const stableKey = keyBytes(key);
  return Object.freeze({
    seal(credentials: Credentials, identity: Identity) {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", stableKey, iv);
      cipher.setAAD(context(identity));
      const ciphertext = Buffer.concat([
        cipher.update(JSON.stringify(credentials), "utf8"),
        cipher.final(),
      ]);
      return [
        "yc1",
        iv.toString("base64url"),
        ciphertext.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
      ].join(".");
    },
    open(envelope: string, identity: Identity): Credentials {
      try {
        const parts = envelope.split(".");
        if (parts.length !== 4 || parts[0] !== "yc1") throw new Error();
        const iv = encoded(parts[1]!);
        const ciphertext = encoded(parts[2]!);
        const tag = encoded(parts[3]!);
        if (iv.length !== 12 || !ciphertext.length || ciphertext.length > 8192 || tag.length !== 16)
          throw new Error();
        const decipher = createDecipheriv("aes-256-gcm", stableKey, iv);
        decipher.setAAD(context(identity));
        decipher.setAuthTag(tag);
        const value: unknown = JSON.parse(
          Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8"),
        );
        if (
          !value ||
          typeof value !== "object" ||
          typeof (value as Credentials).endpoint !== "string" ||
          typeof (value as Credentials).p256dh !== "string" ||
          typeof (value as Credentials).auth !== "string"
        )
          throw new Error();
        return value as Credentials;
      } catch {
        throw new Error(failure);
      }
    },
  });
}
