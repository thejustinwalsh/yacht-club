/** A generated 256-bit secret, not a password-derived key. Never persist this text. */
export function createOfflineRecoverySecret(): string {
  const material = crypto.getRandomValues(new Uint8Array(32));
  try {
    const hex = Array.from(material, (byte) => byte.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    return `YC1-${hex.match(/.{8}/g)!.join("-")}`;
  } finally {
    material.fill(0);
  }
}

/** The caller owns the returned buffer and clears it when its operation finishes. */
export function decodeOfflineRecoverySecret(value: string): Uint8Array {
  if (typeof value !== "string" || value.length > 100)
    throw new TypeError("Check the recovery key.");
  const normalized = value.trim().toUpperCase();
  if (!/^YC1-(?:[0-9A-F]{8}-){7}[0-9A-F]{8}$/.test(normalized))
    throw new TypeError("Check the recovery key.");
  const hex = normalized.slice(4).replaceAll("-", "");
  return Uint8Array.from(hex.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
}
