# SQLite backup and restore

Restoring an encrypted backup adds a persisted 24-hour outbound-workflow hold.
This protects provider request limits when an older backup lacks recent attempt
receipts. Financial records and queued work remain intact; the worker resumes
after the hold. The dispatcher and provider reservation/commit boundary both
enforce it. Do not remove this hold to force an immediate provider refresh.

Run production through `pnpm start` (the container uses
`node scripts/start-server.mjs`), which starts the shared worker before HTTP.
The generated vinext standalone server alone does not start durable jobs. Run
one application worker against the persistent local SQLite volume and allow at
least 45 seconds of container shutdown grace for active work to drain.

Run the operator utility with Node 24 or newer, outside the public application
boundary. Use a dedicated owner-only key file outside the repository and image.
The key must contain at least 16 UTF-8 bytes; a randomly generated high-entropy
secret is preferable. Store a separate recoverable copy of the key: losing it
means losing access to the encrypted backup. Never put it into shell history.

```sh
node --experimental-strip-types scripts/operations/encrypted-sqlite-backup.ts \
  backup --source /private/data/household.sqlite \
  --output /private/backups/household.ycbak \
  --key-file /private/secrets/backup-key

node --experimental-strip-types scripts/operations/encrypted-sqlite-backup.ts \
  restore --input /private/backups/household.ycbak \
  --destination /private/restore/household.sqlite \
  --key-file /private/secrets/backup-key
```

Backups use SQLite's online snapshot API, including committed WAL data. Do not
copy a live `.sqlite` file alone. A short-lived plaintext snapshot is created with
0600 permissions in the destination directory and removed on completion. Use
encrypted local storage for that directory; filesystem deletion is not secure
erasure. Encrypted artifacts use a versioned scrypt/AES-256-GCM envelope with
authenticated headers. Output and restored files are published without replacing
existing paths. Integrity, foreign keys, and the identifying application tables
are checked before publication. This does not replace version-specific application
migration and authorized-workflow checks.

Validation also checks durable-dispatch and push tables implied by the recorded
application migration versions. When OpenWorkflow has been initialized, its
recorded version must have the corresponding workflow/step/signal tables. Older
application snapshots and an uninitialized workflow engine remain valid; restore
does not demand tables from migrations that have not run yet. This is a bounded
structural check, not a complete column/index schema equivalence check.

Restore into a new private directory. Keep the running database untouched until
the restored copy passes integrity and application checks. Stop the app before
switching its configured data volume; preserve the old volume for rollback. Never
replace a running SQLite database or mix its WAL/SHM files with a restored file.
The utility deliberately does not make this deployment switch for you.

## Local evidence and remaining gate

The Apple container verification uses a dedicated synthetic data directory and
`scripts/testing/run-persistent-container.sh` through Portless. The image serves
successfully under a non-root UID matching the mount owner. Initial evidence:
25 tables / 427 rows from the authenticated synthetic browser fixture survived
container recreation and encrypted backup/restore with matching canonical content
fingerprints and passing integrity/foreign-key checks. Both the original mounted
database and restored copy were read inside the recreated Linux container; its
Portless application endpoint returned HTTP 200. The key and data remain outside
the repository. Future images include the operator utility at
`/app/operations/encrypted-sqlite-backup.ts`; it is never an HTTP endpoint.

The authenticated container gate now has stronger evidence: image
`yacht-club:authenticated-current` passed the shared mortgage browser journey,
including persisted edits, read-only access and real TypeGPU rendering. Its
33 tables / 1,141 synthetic records retained identical canonical fingerprints
and passing integrity/foreign-key checks after container recreation and encrypted
backup/restore. The recovery browser check passed on both recreated storage and
a separately launched restored copy: the saved statement, exact balance difference,
owner/reader controls, production styles, anonymous denial and dev-login 404.

The test issuer now runs on guest loopback behind its own Portless HTTPS proxy.
The app uses a short-lived test certificate through `NODE_EXTRA_CA_CERTS`; normal
issuer/audience/signature/membership validation remains enabled. Only public JWT
verification keys enter the container. This tests application authentication, not
a real Cloudflare Access deployment. Real Access/Tunnel setup, real-device
acceptance and unattended backup retention/recovery remain release gates.

## Repeating the authenticated container drill

Use a synthetic fixture from `run-authenticated-app.sh`, never personal storage.
Snapshot its populated database with SQLite's online backup API into a private
`/tmp/yacht-persistence-NAME/data/household.sqlite`. Keep JWT signing keys and
`browser.env` outside that data directory. Prepare the guest issuer separately:

```sh
node scripts/testing/prepare-container-identity.mjs \
  "$YACHT_TEST_FIXTURE/jwks.json" /tmp/yacht-persistence-NAME/identity
YACHT_VERIFY_DATA=/tmp/yacht-persistence-NAME/data \
YACHT_VERIFY_IDENTITY=/tmp/yacht-persistence-NAME/identity \
YACHT_VERIFY_IMAGE=yacht-club:authenticated-current \
  ./node_modules/.bin/portless run --name yacht-club-auth-container \
  sh scripts/testing/run-persistent-container.sh
```

The launcher reports its allocated port; the container is named
`yacht-persistence-PORT`. In a separate session, append the fixture's single
loopback hostname to that container's `/etc/hosts` with `container exec --user
root ... sh -c 'cat /verification/hosts >> /etc/hosts'`, then run
`container exec ... sh /verification/run.sh`. This helper uses mounted Portless
code; it is not included in the production image. Root is used only for the
isolated guest's hosts entry; the app and issuer run under the mount owner's UID.
The fixture certificate expires after two days. Never disable TLS validation.

Refresh/source the host-only browser assertions. Set `YACHT_TEST_URL` to the
reported HTTPS application URL, then run the existing `verify-mortgages.mjs`.
Record the newly created synthetic statement source. Use
`verify-container-recovery.mjs` with `YACHT_TEST_PERSISTED_TEXT` set to that source
after recreation and again against a separate restored data volume. This small
check reuses the browser harness and does not duplicate the editor journey.
Use `sqlite-fingerprint.mjs` to record/compare canonical contents around each
operation. Stop only these verification containers afterward; preserve the main
development app and unrelated container services.

### Production image recovery verification — September 30, 2026

The `yacht-club:provider-review` image was recreated against its populated,
isolated synthetic bind mount. Canonical row hashes matched across all 53 tables
and 693 rows. The authenticated shared recovery browser harness passed on the
recreated container and on a second container using an independently decrypted
restore: persisted statement/revision, owner/read-only controls, anonymous denial,
dev-login denial, and compiled StyleX/font checks.

The encrypted restore preserved every existing row and added only the `restore`
recovery hold (694 total rows). `sqlite-fingerprint.mjs compare-restored` compares
all table contents except that single hold row and separately requires a fresh
hold exceeding 23 hours. Integrity and foreign-key checks passed. Screenshot:
`previews/container-recovery-tablet.png` (synthetic data).

This validates the named image, not later source changes to push delivery or Fate.
A new production image must be built and checked before release.
