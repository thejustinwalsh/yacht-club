/**
 * Browser-local WebAuthn PRF for the encrypted offline device key.
 *
 * PRF is an optional WebAuthn extension. WebAuthn Level 3 requires relying
 * parties to tolerate an extension being ignored, so create-time output is
 * followed by an assertion when the authenticator did not return a result:
 * https://www.w3.org/TR/webauthn-3/#prf
 */

const FORMAT_VERSION = 1 as const;
const MATERIAL_BYTES = 32;
const SALT_BYTES = 32;
const MAX_CREDENTIAL_ID_BYTES = 1024;

export type OfflinePrfMetadata = Readonly<{
  version: 1;
  rpId: string;
  credentialId: string;
  salt: string;
}>;

export type OfflinePrfErrorCode = "unavailable" | "canceled" | "invalid";

export class OfflinePrfError extends Error {
  override name = "OfflinePrfError";
  readonly code: OfflinePrfErrorCode;

  constructor(code: OfflinePrfErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export type OfflinePrfBrowser = Readonly<{
  credentials: Pick<CredentialsContainer, "create" | "get">;
  crypto: Pick<Crypto, "getRandomValues">;
  isSecureContext: boolean;
  location: Readonly<{ hostname: string; protocol: string }>;
}>;

export type OfflinePrfOperationOptions = Readonly<{
  browser?: OfflinePrfBrowser;
  expectedRpId?: string;
  signal?: AbortSignal;
}>;

export type OfflinePrfEnrollment = Readonly<{
  metadata: OfflinePrfMetadata;
  unlockMaterial: Uint8Array;
}>;

type PublicKeyResponse = Credential & {
  rawId: ArrayBuffer;
  getClientExtensionResults(): AuthenticationExtensionsClientOutputs;
};

function browser(options: OfflinePrfOperationOptions): OfflinePrfBrowser {
  const value = options.browser ?? {
    credentials: navigator.credentials,
    crypto,
    isSecureContext,
    location: { hostname: location.hostname, protocol: location.protocol },
  };
  const expected = options.expectedRpId ?? value.location.hostname;
  if (
    !value.isSecureContext ||
    value.location.protocol !== "https:" ||
    !value.location.hostname ||
    value.location.hostname !== expected ||
    !/^[A-Za-z0-9.-]{1,253}$/.test(expected)
  )
    throw new OfflinePrfError("unavailable", "Passkey encryption requires this secure site.");
  if (
    !value.credentials ||
    typeof value.credentials.create !== "function" ||
    typeof value.credentials.get !== "function"
  )
    throw new OfflinePrfError("unavailable", "Passkey encryption is unavailable in this browser.");
  return value;
}

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) throw new OfflinePrfError("canceled", "Passkey encryption was canceled.");
}

function bytes(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  return new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
}

function encode(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decode(value: string, label: string): Uint8Array {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value))
    throw new OfflinePrfError("invalid", `Invalid ${label}.`);
  try {
    const decodedText = atob(
      value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4),
    );
    const decoded = Uint8Array.from(decodedText, (character) => character.charCodeAt(0));
    if (encode(decoded) !== value) throw new Error();
    return decoded;
  } catch {
    throw new OfflinePrfError("invalid", `Invalid ${label}.`);
  }
}

function random(browserValue: OfflinePrfBrowser, length: number): Uint8Array {
  return browserValue.crypto.getRandomValues(new Uint8Array(length));
}

function publicKeyResponse(value: Credential | null, message: string): PublicKeyResponse {
  if (
    !value ||
    !(value as Partial<PublicKeyResponse>).rawId ||
    typeof (value as Partial<PublicKeyResponse>).getClientExtensionResults !== "function"
  )
    throw new OfflinePrfError("unavailable", message);
  const response = value as PublicKeyResponse;
  const rawId = bytes(response.rawId);
  if (rawId.byteLength === 0 || rawId.byteLength > MAX_CREDENTIAL_ID_BYTES)
    throw new OfflinePrfError("invalid", "The passkey credential identifier is invalid.");
  return response;
}

function classify(error: unknown): never {
  if (error instanceof OfflinePrfError) throw error;
  if (
    error instanceof DOMException &&
    (error.name === "AbortError" || error.name === "NotAllowedError")
  )
    throw new OfflinePrfError("canceled", "Passkey encryption was canceled.");
  throw new OfflinePrfError(
    "unavailable",
    "Passkey encryption is unavailable for this credential.",
  );
}

function prfResult(response: PublicKeyResponse): Uint8Array | null {
  let extensions: AuthenticationExtensionsClientOutputs;
  try {
    extensions = response.getClientExtensionResults();
  } catch {
    throw new OfflinePrfError("unavailable", "This passkey did not return PRF output.");
  }
  const first = (
    extensions as AuthenticationExtensionsClientOutputs & {
      prf?: { results?: { first?: ArrayBuffer | ArrayBufferView } };
    }
  ).prf?.results?.first;
  if (first === undefined) return null;
  const material = bytes(first);
  if (material.byteLength !== MATERIAL_BYTES)
    throw new OfflinePrfError("unavailable", "This passkey returned unsupported PRF output.");
  return material;
}

function publicKeyOptions(
  challenge: Uint8Array,
  rpId: string,
  salt: Uint8Array,
  signal: AbortSignal | undefined,
  allowCredentials?: Array<{ id: ArrayBuffer; type: "public-key" }>,
) {
  return {
    publicKey: {
      challenge,
      rpId,
      userVerification: "required",
      allowCredentials,
      extensions: { prf: { eval: { first: salt } } },
    },
    signal,
  } as unknown as CredentialRequestOptions;
}

function creationOptions(
  challenge: Uint8Array,
  rpId: string,
  salt: Uint8Array,
  userId: Uint8Array,
  signal: AbortSignal | undefined,
) {
  return {
    publicKey: {
      challenge,
      rp: { id: rpId, name: "Yacht Club" },
      user: { id: userId, name: "Yacht Club offline", displayName: "Yacht Club offline" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
      attestation: "none",
      extensions: { prf: { eval: { first: salt } } },
    },
    signal,
  } as unknown as CredentialCreationOptions;
}

function validateRp(rpId: string, expected?: string): void {
  if (
    typeof rpId !== "string" ||
    !rpId ||
    !/^[A-Za-z0-9.-]{1,253}$/.test(rpId) ||
    (expected !== undefined && rpId !== expected)
  )
    throw new OfflinePrfError("invalid", "The passkey relying party is invalid.");
}

export function validateOfflinePrfMetadata(value: unknown): asserts value is OfflinePrfMetadata {
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).sort().join(",") !== "credentialId,rpId,salt,version"
  )
    throw new OfflinePrfError("invalid", "Invalid passkey encryption metadata.");
  const metadata = value as OfflinePrfMetadata;
  if (
    typeof metadata.rpId !== "string" ||
    typeof metadata.credentialId !== "string" ||
    typeof metadata.salt !== "string" ||
    metadata.credentialId.length === 0 ||
    metadata.credentialId.length > 1366 ||
    metadata.salt.length !== 43
  )
    throw new OfflinePrfError("invalid", "Invalid passkey encryption metadata.");
  validateRp(metadata.rpId);
  const credentialId = decode(metadata.credentialId, "passkey credential ID");
  if (credentialId.byteLength === 0 || credentialId.byteLength > MAX_CREDENTIAL_ID_BYTES)
    throw new OfflinePrfError("invalid", "Invalid passkey credential ID.");
  const salt = decode(metadata.salt, "passkey PRF salt");
  if (metadata.version !== FORMAT_VERSION || salt.byteLength !== SALT_BYTES)
    throw new OfflinePrfError("invalid", "Invalid passkey encryption metadata.");
}

export async function enrollOfflinePrf(
  options: OfflinePrfOperationOptions = {},
): Promise<OfflinePrfEnrollment> {
  const value = browser(options);
  const rpId = options.expectedRpId ?? value.location.hostname;
  const signal = options.signal;
  abortIfNeeded(signal);
  const salt = random(value, SALT_BYTES);
  const challenge = random(value, SALT_BYTES);
  const userId = random(value, SALT_BYTES);
  let material: Uint8Array | null = null;
  try {
    const createdValue = await value.credentials.create(
      creationOptions(challenge, rpId, salt, userId, signal),
    );
    abortIfNeeded(signal);
    const created = publicKeyResponse(createdValue, "Passkey encryption could not be created.");
    const credentialId = bytes(created.rawId);
    material = prfResult(created);
    if (!material) {
      abortIfNeeded(signal);
      const assertionValue = await value.credentials.get(
        publicKeyOptions(random(value, SALT_BYTES), rpId, salt, signal, [
          { id: credentialId.buffer as ArrayBuffer, type: "public-key" },
        ]),
      );
      abortIfNeeded(signal);
      const assertion = publicKeyResponse(
        assertionValue,
        "This passkey did not return PRF output.",
      );
      if (encode(bytes(assertion.rawId)) !== encode(credentialId))
        throw new OfflinePrfError("invalid", "The passkey credential changed during enrollment.");
      material = prfResult(assertion);
      if (!material)
        throw new OfflinePrfError("unavailable", "This passkey did not return PRF output.");
    }
    const metadata = {
      version: FORMAT_VERSION,
      rpId,
      credentialId: encode(credentialId),
      salt: encode(salt),
    } as const;
    validateOfflinePrfMetadata(metadata);
    return { metadata, unlockMaterial: new Uint8Array(material) };
  } catch (error) {
    return classify(error);
  } finally {
    material?.fill(0);
    salt.fill(0);
    challenge.fill(0);
    userId.fill(0);
  }
}

export async function unlockOfflinePrf(
  metadata: OfflinePrfMetadata,
  options: OfflinePrfOperationOptions = {},
): Promise<Uint8Array> {
  validateOfflinePrfMetadata(metadata);
  const storedMetadata = Object.freeze({ ...metadata });
  const value = browser({
    ...options,
    expectedRpId: options.expectedRpId ?? storedMetadata.rpId,
  });
  if (options.expectedRpId !== undefined && options.expectedRpId !== storedMetadata.rpId)
    throw new OfflinePrfError("invalid", "The passkey relying party changed.");
  const salt = decode(storedMetadata.salt, "passkey PRF salt");
  const credentialId = decode(storedMetadata.credentialId, "passkey credential ID");
  const signal = options.signal;
  abortIfNeeded(signal);
  let material: Uint8Array | null = null;
  try {
    const assertionValue = await value.credentials.get(
      publicKeyOptions(random(value, SALT_BYTES), storedMetadata.rpId, salt, signal, [
        { id: credentialId.buffer as ArrayBuffer, type: "public-key" },
      ]),
    );
    abortIfNeeded(signal);
    const assertion = publicKeyResponse(
      assertionValue,
      "Passkey encryption could not be unlocked.",
    );
    if (encode(bytes(assertion.rawId)) !== storedMetadata.credentialId)
      throw new OfflinePrfError("invalid", "The selected passkey does not match this device.");
    material = prfResult(assertion);
    if (!material)
      throw new OfflinePrfError("unavailable", "This passkey did not return PRF output.");
    return new Uint8Array(material);
  } catch (error) {
    return classify(error);
  } finally {
    material?.fill(0);
    salt.fill(0);
    credentialId.fill(0);
  }
}
