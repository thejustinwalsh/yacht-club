# Encrypted offline snapshot contract

Status: signed snapshots, encrypted IndexedDB records, recovery and PRF controls
are integrated. Synthetic browser unlock/lock/expiry/deletion and production
offline-shell checks pass. Authenticated enrollment and native device acceptance
remain open. Research date: 2026-09-30.

The first offline artifact is an encrypted, authorized **plan snapshot**. It is
not an offline API cache, provider cache, ledger mirror, assistant transcript,
credential store, or source of fresh financial truth. A snapshot carries an
explicit `asOf`, source revisions, and expiry. The application requires a fresh
authenticated request before displaying current household records or accepting
writes.

## Existing seams

- `app/components/pwa-registration.tsx` registers `/sw.js` in production and
  reports registration/update state. It does not persist records or call
  `skipWaiting`.
- `scripts/pwa-service-worker.mjs` precaches only public static assets,
  network-fetches navigations, denies API routes, and falls back to the public
  offline shell. It must remain unable to read or decrypt household snapshots.
- `app/api/session/route.ts` currently returns the authorized household and role
  after server verification. It does not expose a raw identity subject to the
  browser; a future snapshot endpoint must return an opaque, non-reversible
  identity/device binding value if the client needs to compare sessions.
- `packages/server/provider-secrets.ts` demonstrates the repository's existing
  AES-GCM envelope and authenticated-context approach for server secrets. Its
  Node key handling is not a browser storage implementation, but its versioned
  context-binding pattern is reusable.
- `docs/engineering/PWA.md` records that authenticated responses and financial
  records are excluded from the service-worker cache. This contract preserves
  that boundary.

## Record and storage contract

Use a versioned IndexedDB database with immutable encrypted envelopes keyed by
opaque household binding, device ID, and snapshot ID. The implemented envelope
contract is `OfflineEnvelope` in `packages/security/offline-envelope.ts`:

```ts
type OfflineEnvelope = {
  format: 1;
  context: {
    format: 1;
    snapshotId: string;
    householdBinding: string;
    deviceId: string;
    asOf: string;
    expiresAt: string;
    sourceRevision: string;
  };
  nonce: Uint8Array;
  ciphertext: Uint8Array;
};
```

IndexedDB serializes the byte fields as ArrayBuffers. Wrapped key enrollment is
separate (`WrappedOfflineKey` in `packages/security/offline-key-wrap.ts`), binding
key version, unlock method, household and device, salt, nonce and ciphertext.
Neither storage boundary receives an operational CryptoKey or plaintext plan.
The Setup controls and standalone offline view use this persistence boundary.

The first implemented plaintext projection contains only setup revision,
completion time, source date, pay-period dates, preview status, reserved amount,
and signed remaining amount. Unknown amounts remain null. It excludes identities,
obligation IDs, raw setup inputs, account details, transaction history, provider
credentials, tax documents, assistant conversations, and mutable write forms.
Future summary projections require their own explicit schema; do not serialize
arbitrary server JSON into the snapshot.

Canonical additional authenticated data binds every envelope context field.
Wrapped-key AAD separately binds the unlock method and key context. Changing both
the stored and expected metadata cannot bypass AES-GCM authentication. Plaintext
is bounded at 256 KiB, ciphertext at that bound plus the 16-byte authentication
tag. Calendar-valid timestamps require an explicit timezone; snapshots issued
in the future or at/past expiry cannot be opened.

Use `crypto.subtle` AES-GCM with a fresh 96-bit random IV for every encryption;
Web Crypto documents AES-GCM as authenticated encryption and requires the IV to
be unique for a key ([SubtleCrypto encrypt](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt),
[AesGcmParams](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams)).
The browser APIs are secure-context APIs, so offline unlock is available only
from the HTTPS PWA origin. IndexedDB may persist encrypted bytes and wrapped
material, but never plaintext financial fields.

## Key lifecycle

### Operator signing-key configuration

The offline snapshot signer loads one persistent operator configuration from the
absolute path in `YACHT_OFFLINE_KEY_FILE`. Keep that file on a private mounted
volume outside the application directory with mode `0600`; the runtime caches it
until restart. Generate it explicitly during provisioning:

```sh
node scripts/operations/create-offline-key.mjs /private-mounted-path/yacht-offline-signing.json
```

The command creates the file with exclusive creation and never overwrites an
existing key. Its JSON contains only the base64 binding key, a base64url key ID,
and a P-256 signing JWK. It prints the path, never secret material. Rotation
requires retaining the old public key while snapshots signed by it remain
valid, then restarting with the new configuration after the verification set is
updated. The command is never run during application startup.

Generate random 256-bit DEK material during enrollment, wrap it under the selected
KEK, then import the operational AES-GCM key as non-exportable and erase temporary
raw buffers as far as JavaScript permits. Web Crypto cannot wrap a key already
marked non-exportable. An alternative is an extractable enrollment key followed
by non-exportable unwrap; never persist an unwrapped key. The operational DEK is
held only in memory. The implemented controls lock on explicit lock, observed
Access 401/403, offline-grant expiry, runtime binding change, hidden/page-hide
events, and teardown. The central session provider also broadcasts a scoped lock
for explicit 401/403 or an established household/role change; network failures and
503s do not invalidate deliberate offline use. A configurable inactivity timeout
and a product logout action remain acceptance work. Memory-reference clearing
is the enforceable browser guarantee; JavaScript cannot promise immediate physical
RAM zeroization. A page reload therefore
requires an unlock ceremony; the service worker never receives the DEK.

### Passkey PRF path

The WebAuthn `prf` extension can produce a 32-byte credential-associated output
for an input. The W3C specification defines registration and authentication
inputs/outputs, but also requires relying parties to tolerate an extension being
ignored. MDN documents that registration may report `enabled: false` and that
an authentication result can be an empty `prf` object when unsupported
([WebAuthn extensions](https://developer.mozilla.org/en-US/docs/Web/API/Web_Authentication_API/WebAuthn_extensions),
[WebAuthn Level 3 PRF](https://www.w3.org/TR/webauthn-3/#prf)).

The implemented flow creates a separate resident local encryption credential
with required user verification and a random PRF salt. If creation yields no PRF
output, it requests an assertion pinned to that credential. Unlock requires the
same credential, origin, salt and exactly 32 output bytes. HKDF derives the KEK
used to wrap/unwrap the DEK. Persist only the wrapped DEK, salt version, public
credential identifier, RP ID, and binding metadata; these fields are authenticated
with the wrapped key. Never persist the PRF output,
raw credential assertion, or a passkey private key. The server must not receive
PRF output; if a WebAuthn response is sent for normal sign-in, omit local PRF
extension results from serialized authentication data where possible.

WebKit announced WebAuthn PRF support in Safari 18 ([WebKit Safari 18](https://webkit.org/blog/15865/webkit-features-in-safari-18-0/)),
but support remains credential/authenticator dependent. The WebAuthn standard
allows extensions to be ignored, and current WebKit issue tracking shows
credential-specific PRF failures ([WebKit issue 314934](https://bugs.webkit.org/show_bug.cgi?id=314934)).
Do not claim universal Safari, iOS, Android, browser, or platform-authenticator
support. Capability is a per-credential runtime result and must be shown as
unavailable when the result is absent or malformed.

### Explicit recovery fallback

If PRF is unavailable, do not silently derive a key from the Access token,
passkey identifier, device fingerprint, or household ID. Offer an explicit
recovery enrollment step that generates a high-entropy recovery secret, shows it
once for the user to store offline, and requires confirmation before enabling
recovery. Derive a KEK from the entered recovery secret with a versioned,
salted,
bounded KDF supported by Web Crypto; use it only to wrap/unwrap the DEK. Store
the KDF parameters, salt, and wrapped DEK, never the recovery secret or a
plaintext DEK. Recovery is a deliberate user action and can be revoked locally
by deleting the wrapped key. The current record uses either PRF or recovery,
not two interchangeable wrappers. Losing its unlock method requires reconnecting
and enrolling a fresh snapshot. The recovery secret contains 256 random bits;
the current local controls do not claim a persistent attempt-rate limiter.

A future implementation may use `wrapKey`/`unwrapKey` rather than exporting raw
key bytes. MDN describes IndexedDB as suitable for serializable `CryptoKey`
objects and recommends wrapping sensitive keys when they must be stored
([SubtleCrypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto),
[wrapKey](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/wrapKey)).
The first slice should persist wrapped material only and keep the active DEK in
memory, even though browsers can serialize `CryptoKey` objects.

## Identity, device, and session behavior

The server creates an opaque household/session binding from the verified Access
identity and household membership. The browser stores only the binding and a
random device ID. It must never store the raw subject, email, Access cookie, or
provider identity in the offline record. During enrollment and online refresh, the binding must match the authenticated
session. Offline unlock uses the previously authorized binding and a bounded,
server-issued offline expiry, plus explicit local key unlock. It does not require
a network session check, which would make offline use impossible. New data and
writes always require current server authorization. An explicit 401/403,
observed role or household change, or expiry clears the DEK and locks the view;
a transport failure locks the online view but can offer deliberate offline unlock.
Remote revocation cannot be learned while disconnected: expiry limits that
exposure, and reconnect must verify authorization before fresh access.

On logout or explicit lock:

1. clear the in-memory DEK and any decrypted projection/state;
2. close or abort pending IndexedDB transactions;
3. remove temporary plaintext blobs and object URLs;
4. leave only encrypted records and wrapped key material if the user has not
   chosen to delete them;
5. offer “delete this device's encrypted snapshot” as a separate destructive
   action.

On expiry or a failed identity check, show a locked/offline state and link to
normal sign-in. Never retry fresh API requests in the background or treat an
expired snapshot as current. A successful online sign-in must re-check the server
binding before decrypting. Local offline unlock verifies the prior binding and
offline expiry instead; it never claims current server authorization. Read-only users may view an authorized snapshot but
cannot mutate records, queue writes, or use offline data to bypass current role
checks.

Cross-tab lock/logout should use a bounded same-origin signal such as
`BroadcastChannel`; the message carries only a versioned lock event and binding
fingerprint, never financial data or keys. The receiver clears memory and does
not automatically reload or send a network mutation.

## First implementation slice and gates

Implement the client store and crypto adapter behind a small interface:

```ts
interface OfflinePlanStore {
  putAuthorizedSnapshot(input: AuthorizedPlanSnapshot): Promise<void>;
  unlock(input: UnlockMaterial): Promise<DecryptedPlanSnapshot>;
  lock(): void;
  readView(): DecryptedPlanSnapshot | null;
  deleteDeviceSnapshot(): Promise<void>;
}
```

The adapter must reject unknown formats, oversized records, wrong bindings,
invalid timestamps, expired snapshots, malformed ciphertext/IV/tag, duplicate
snapshot IDs, and unsupported PRF output. Tests should use synthetic plans and
Web Crypto, and prove tamper/AAD failure, wrong-household failure, lock memory
clearing, expiry, logout/401 handling, recovery unwrap, and no plaintext in
IndexedDB. Do not put this store in the service worker or add a generic fetch
cache.

Acceptance requires a real authenticated desktop and iPad/phone run showing:
server snapshot -> encrypt -> offline lock -> explicit unlock -> as-of plan
render, with fresh API requests denied while offline and no current-data claim.
It also requires an explicit PRF-unavailable path and recovery flow. A desktop
unit test, browser storage inspection, or successful passkey sign-in alone does
not establish this gate.

Threat boundary: encryption protects persisted bytes from casual device-storage
inspection. It cannot protect an unlocked view from same-origin script compromise,
a malicious browser extension, or an already-compromised device. Offline revocation
is bounded by the signed enrollment lifetime, not instant server contact.
