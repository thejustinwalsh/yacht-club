# PWA foundation

`pnpm run build` first generates `public/sw.js` and the local Workbox runtime,
then runs vinext. They must exist before vinext compiles its public-file
allowlist; adding them to `dist` afterwards returns 404 in production.
Vinext copies these generated assets into both client and standalone output.
The precache is an explicit
allowlist of the manifest, offline shell, favicon/icons, and self-hosted fonts.
Patch model files, API/RSC responses, financial records, and authenticated
responses are excluded. Navigation uses network-only delivery and falls back to
`/offline.html` only after an ordinary document navigation fails.

`PwaRegistration` is intentionally a small production-only client component.
It is mounted from the application root. It does
not call `skipWaiting`, subscribe to push, persist financial data, or provide
passkey behavior; consumers can listen for `yacht-club:pwa-update` to present a
meaningful update state without interrupting an active workflow.

## Verified foundation

`tools/patch-preview/verify-pwa.mjs` uses the shared browser harness against a
production build, with a short-lived synthetic Access cookie. Set `YACHT_TEST_URL`
and `YACHT_TEST_OWNER_COOKIE` through the private test fixture; do not print tokens.
The September 29 standalone-browser run verified registration/activation and
page control, 14 public-only cache entries, authenticated session access,
production workshop exclusion, offline API/RSC failure, and public navigation
fallback with no financial records. It also exercised the plan's View data control.

This does not establish encrypted financial snapshots, passkey unlock, push
subscriptions/delivery, install UX, update consent UI, real Cloudflare behavior,
or real iPad Safari/PWA support. Those remain production-plan requirements.

## Push delivery in progress

Push is a dedicated implementation lane. The worker accepts a bounded version1
payload (`notificationId`, `title`, `body`, `path`) and displays a visible
notification without fetching financial data in the background. Notification
clicks navigate only to allowlisted in-app review destinations; normal Access
and household authorization still apply. Actions never approve, trade or
transfer. Unsupported or malformed payloads display a generic review hint.
The notification tag deduplicates visible hints by logical event ID; this is
not a promise of exactly-once delivery.

`scripts/operations/push-worker.test.ts` executes the worker's actual handlers
with controlled browser APIs to verify bounded display, unsafe destination
fallbacks and click/focus behavior. These tests do not prove device push delivery.
Subscription storage, authorized per-device controls, VAPID configuration, and
the shared-worker outbox are implemented. Receipt retry, lease fencing, restore
holds, and revocation have synthetic tests. Review producers and real device
delivery remain acceptance work. Keep private keys outside the repository and
build context.

On iPad/iPhone, onboarding must explain Home Screen installation and request
permission only after a direct user action. A denied permission remains a
truthful state with a recovery path; do not repeatedly prompt. Verify actual
lock-screen delivery and authenticated deep links on a physical iPad before
acceptance. See [WebKit's platform contract](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

### Operator configuration

Device registration uses `YACHT_PUSH_KEY_FILE`: an external mounted file containing
one base64-encoded 32-byte encryption key. Subscription endpoint and encryption
keys are stored in an authenticated encrypted envelope scoped to household/device.

VAPID uses `YACHT_PUSH_VAPID_FILE`: an external, owner-only JSON file containing
`subject` (operator `mailto:` or HTTPS contact), `publicKey`, and `privateKey` in
base64url. The P-256 key pair must match. Preserve this identity across container
restarts; startup never silently generates replacement keys. Include both mounted
secrets in the operator's independent secure recovery procedure, never the image.
`GET /api/push/config` verifies household access and exposes only the public key.
An absent configuration disables notification setup without preventing the rest
of the application from starting.

The pinned `web-push` sender supplies VAPID per request and encrypts notification
payloads. See the [sender's API contract](https://github.com/web-push-libs/web-push).
No real notifications have been sent as part of the current synthetic checks.

### Shared worker and review intents

The production bootstrap registers push delivery with the same OpenWorkflow
worker as synchronization. The existing dispatcher reconciles pending paycheck
reviews with enabled, currently authorized device subscriptions before enqueueing
a bounded delivery sweep. Stable per-review/recipient/device IDs survive engine
dedup expiry. Before send, delivery rechecks membership, lease, current device
preferences, and whether the referenced review is still pending. A notification
never completes the review.

Normal unconfigured discovery returns `200 { publicKey: null }`; this is a
supported capability state rather than a server failure. Authentication failures
and genuine server/configuration errors retain error statuses. The UI does not
request notification permission during discovery.
