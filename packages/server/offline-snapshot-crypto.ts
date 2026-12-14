import { createHmac, createSecretKey } from "node:crypto";
import { signOfflineAuthorization } from "../security/offline-authorization.ts";
import type { OfflineBindingDeriver, OfflineSnapshotSigner } from "./offline-snapshot-service.ts";

/** Keys are supplied by the operator's private configuration, never browser input. */
export function createOfflineSnapshotCrypto(
  options: Readonly<{
    bindingKey: Uint8Array;
    signingKey: CryptoKey;
    keyId: string;
  }>,
): Readonly<{ bindDevice: OfflineBindingDeriver; signer: OfflineSnapshotSigner }> {
  if (!(options.bindingKey instanceof Uint8Array) || options.bindingKey.byteLength !== 32)
    throw new TypeError("Offline identity binding requires a 32-byte key.");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(options.keyId)) throw new TypeError("Invalid offline key ID.");
  const key = createSecretKey(options.bindingKey);
  const keyId = options.keyId;
  const signingKey = options.signingKey;
  return Object.freeze({
    bindDevice(input) {
      const values = [input.issuer, input.subject, input.householdId, input.role, input.deviceId];
      if (
        values.some(
          (value) => typeof value !== "string" || !value || Buffer.byteLength(value) > 2048,
        )
      )
        throw new TypeError("Invalid offline identity binding input.");
      return createHmac("sha256", key)
        .update(JSON.stringify(["yacht-club-offline-binding-v1", ...values]))
        .digest("base64url");
    },
    signer: Object.freeze({
      sign(input: Parameters<OfflineSnapshotSigner["sign"]>[0]) {
        if (input.keyId !== keyId) throw new Error("Offline signing key ID mismatch.");
        return signOfflineAuthorization(input.context, input.plan, keyId, signingKey);
      },
    }),
  });
}
