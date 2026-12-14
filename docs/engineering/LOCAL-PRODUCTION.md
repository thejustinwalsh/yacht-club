# Local production and synthetic staging

The household installation runs a separate **production build** at the Portless
`yacht-club-live` origin. Development and automated browser tests use synthetic
databases and independent identities. Never import personal records into the
authenticated test launcher: it removes its database when stopped.

## Start and update the household installation

```sh
node scripts/operations/run-local-production.mjs
```

The default data directory is `~/.local/share/yacht-club/local-live`, outside the
repository and image context, with owner-only permissions. An absolute private
directory may be supplied as the first argument. Provisioning creates stable
household and owner IDs, a JWT signing key, a one-use enrollment code, provider
encryption key, backup key, and offline signing configuration. Restarting keeps
these keys and the database; it never seeds demo records or rotates identity.
The launcher copies only application source, builds a separate release with the
pinned shared dependencies, and starts `scripts/start-server.mjs` through
Portless. That entrypoint starts durable workers before HTTP.

Open the reported HTTPS URL. On first sign-in, enter the code from the private
`enrollment.code` file and create your device passkey. Enrollment requires that
operator capability; the first visitor is not granted ownership. Subsequent
sign-ins use the persistent passkey store. This explicit localhost identity
adapter signs assertions verified by the same JWT/membership boundary as
Cloudflare Access. It is for the local installation only; remote production
still requires Cloudflare Access and Tunnel.

Keep the server running during use. Stop its launcher with Ctrl-C before updating
it or starting a second process against the same database. Re-running builds the
latest source and retains household state. Production has no HMR. Code changes
are exercised on staging before updating this installation. Build releases are
kept under the private installation, separate from the active development cache.
Successful updates retain the current release and one rollback, pruning older
generated releases. Failed builds remove their new incomplete release. Household
data, credentials, keys and backups live outside this retention directory.

To rebuild without starting HTTP, use `--build-only`. To start the currently
published build without rebuilding, use `--start-existing`. The launcher prevents
two of its own processes from running against the same installation. A stale PID
that now belongs to an unrelated process is cleared without stopping that process. Builds skip
pnpm's automatic dependency reinstallation; dependency changes remain a coordinated
workspace operation.

## Patch model

Open **Setup → Patch model** as the household owner. Enter the OpenAI-compatible
base URL and API key, choose **Find models**, then select a model and save. Model
IDs can also be entered manually. Reasoning effort lists advertised values and
defaults to `minimal` when supported; a saved supported choice is preserved.
Absent advertised efforts use the endpoint default. Changes apply to the next turn.
All authorized members use this connection; their conversations remain separate.
The launcher keeps the managed `patch-model.json` beside the private installation's
keys, outside release directories. Updating the app preserves it. The browser
never reads the saved API key. See [private inference](PRIVATE-INFERENCE.md) for
endpoint requirements, permissions and the current live-endpoint hold.

## Connect real data

### Load an existing setup draft

Setup's **Load saved setup** action reads a local version-1 preparation file into
an unsaved preview. Review its values, resolve missing inputs, and choose **Save
draft** or complete setup explicitly. Explicit Setup saves retain prepared
budget, reserve and investment-condition reviews in the private database. Setup
completion opens Budget review; reserve review appears on Plan and imported
conditions appear in Investments.
Loading a file does not activate a strategy, import other financial sections,
or establish an observed account balance.
Read-only users cannot load files. Invalid files preserve the current draft.
Missing prepared Setup answers preserve established inputs; estimates do not
replace known values. Income sources and commitments merge by stable ID, keeping
unrelated saved entries. An explicitly acknowledged known-empty commitment list
clears commitments. Imported balance evidence is never accepted; existing evidence
is retained only while its amount, date, currency and timezone remain unchanged.
Files that omit budget, reserve or investment-condition review sections preserve
those pending reviews. Present review sections still replace their own preview
only; an explicit save is required to persist them.
Unresolved income candidates retain their original gross amount and estimate
status. The Pay step asks for missing schedule details with blank required date
fields; **Add to setup** creates a new internal income ID only after those details
are valid. Gross income has an explicit payroll-deductions input: blank is unknown,
zero is a deliberate answer, and deductions are subtracted only once. Imported
previews bypass ordinary first-use step autosaves until an explicit save or completion.

Initial setup requires at least one manual or connected account. With no accounts,
the last step saves the draft and continues to Accounts; **Finish setup** returns
to the saved draft for completion. Existing completed plans remain accessible.
If a legacy plan shows **Set your household time zone**, open Setup, choose
**Use device time zone** (or enter a supported zone), and apply the changes.
Historical snapshots remain readable without rewriting their source or using an
invalid zone to infer the current pay period.

The original source plan is a different schema from a service request. Prepare
it locally with explicit mappings, keeping all three files outside the repository:

```sh
node scripts/operations/prepare-household-application.mjs \
  --source /absolute/private/source-plan.json \
  --mapping /absolute/private/plan-mapping.json \
  --output /absolute/private/prepared-plan.json
```

Inputs must be regular owner-only `0600` files; the output is created exclusively
with the same permissions. The command prints only readiness and bounded missing
field codes. It neither calls application APIs nor writes the database. Source
estimates remain estimates. Missing pay dates, current balances, obligation and
account references remain unresolved; a monthly target cannot silently become a
per-paycheck amount. The prepared strategy is not activated by the setup loader.
Income schedules can now be resolved in-app. After explicit setup completion,
mapped budget allocations enter the existing Budget editor alongside unresolved
budget candidates. Existing allocations and investment coverage are preserved;
currency, identifier and destination conflicts block saving. Resolve or discard
remaining candidates, then choose **Save budget** to activate the reviewed policy.
Imported categories offer the same schedules as other targets. To budget per
paycheck, explicitly choose **Per paycheck** and its **Schedule income source**.
The amount stays unchanged; dates follow that configured income schedule.
Loading remains preview-only. **Save setup** or **Save & continue to Accounts**
stages the normalized budget review in the private SQLite database. After accounts
are added and the saved setup is applied, Setup resumes that review across reloads
without loading the preparation file again. **Cancel** leaves it pending;
**Discard import** removes the pending review without changing the active budget.
**Save budget** activates the reviewed allocations and consumes that exact stage
atomically. Partially resolved candidate edits remain in browser memory until
Budget save; reloading restarts from the staged source. Other source sections and
account mappings still need their own review integration; this does not complete
whole-plan onboarding.

The preparation file can also contain `reserveDraft`. Its months-of-essentials
basis is retained without inventing monthly spending, a minimum, or a balance.
On Plan, choose **Review reserve**, supply missing inputs, then **Save reserve**.
The target derives exactly from monthly essentials and whole months; a reported
balance requires its date and source. Unknown balance or target stays unknown
in the meter. Saving consumes that exact pending review and preserves other
goals, coverage inputs and budget allocations. **Cancel** retains the pending
review; **Discard import** leaves the active policy intact. Reopening a source
with missing evidence preserves subsequently saved basis and balance evidence.
Reported balances are owner-entered evidence, not automatic account mappings.

The preparation file can also contain `investmentRuleCandidates`. Explicit Setup
save keeps this owner-only review across Accounts navigation and reloads. In
Investments, expand **Imported review conditions**, choose the actual holding,
and confirm the remaining-position fraction basis before **Use threshold**
opens the existing condition editor. Only **Add review condition** saves a rule.
Exact cost-basis thresholds and fractions are preserved; event conditions,
retained intent and unresolved source details remain visible for review. This
does not activate a full sale ladder or infer a holding from a source group.
**Discard imported conditions** removes only the pending review; independently
saved conditions remain. Older preparation files without this field preserve it.
If Setup saves but a review request fails, the preview remains available for an
explicit retry rather than claiming that all reviews were saved.

The same version-1 preparation file now retains unresolved budget allocations
and monthly category amounts in `budgetCandidates`. In Plan's Budget section,
choose **Edit budget**, then **Import budget**. Review one allocation at a time, choose its actual
household destination and schedule, and add it to the unsaved budget draft.
Monthly category amounts retain their monthly cadence; pay-linked percentages
require an explicit income source. Existing allocations stay in the draft.
Resolve or explicitly discard remaining candidates before **Save budget**.
Cancel leaves the saved strategy intact. Other source sections, including tax
assumptions and sell rules, are not imported by this budget action.

### Link banks and market observations

Add or manage bank institutions and complete their sign-in/MFA in
[SimpleFIN Bridge](https://bridge.simplefin.org/). Use its
[setup-token flow](https://bridge.simplefin.org/simplefin/create) when a new app
token is needed. Yacht Club's connection form links to both; bank credentials
are not entered into Yacht Club.

In Accounts & activity, connect SimpleFIN by entering its setup token in the
application. The server encrypts the resulting access credential using
`provider.key`; the token and credential never enter repository configuration.
For an imported account without a local counterpart, choose **Add account**.
Its name and currency are filled from the source; choose its kind and confirm
**Add account** to create and link it. If linking fails after creation, **Retry
account mapping** reuses that account and the captured source receipt.
This associates the bank record with an account in the current household; it
does not ask the user to choose another household.
Map observed accounts explicitly, then reconcile transactions. When an earlier
import could be replaced, choose its matching entry or confirm **Separate
transaction** before importing. Daily workers run independently of an open page. A timeout during the one-use claim requires
checking the uncertain/relink state, not automatically submitting the token again.

The transport requests protocol v2 account data. Normal scheduling is once daily
after a completed sync; durable attempts also enforce a rolling 24-request ceiling.
Requests use at most a 90-day window with five days of overlap. The Bridge's
[developer guide](https://beta-bridge.simplefin.org/info/developers) describes the
provider's quota and institution-dependent history. Stored provider observations
are normalized snapshots with immutable revisions, not byte-for-byte HTTP archives.
Mapping, classification and reviewed ledger corrections are separate records.

Stock and ETF prices are independent of account linking. The Alpaca integration
uses its market-data API with an explicit IEX feed and symbol mapping. It does not
call trading endpoints. Configure the key pair in the application; its configured
private `alpaca.json` file is never included in the image or browser responses.
IEX is one exchange, not consolidated US market coverage. Observation timestamps
remain visible and stale data does not become current merely because it was read.
No credentials means no automatic stock observations.

Account imports do not recreate the household's saved budget, mortgage intent,
tax lots or sell rules. Those remain explicit setup/import and reconciliation work;
do not infer them from account balances or seed the private database with demo values.

### Robinhood investments

In Investments, choose **Review Robinhood CSV**, load the report, select its USD
investment account, then choose **Save report**. Create the investment account in
Accounts & activity first if none exists. Account selection is explicit; the app
never assigns the report to an arbitrary provider account.

Before Save, file contents stay in browser memory. Save preserves the exact source
in the private installation's existing SQLite database, with household authorization,
immutable source records and permanent request receipts. **Saved reports** reopens
the review after reload. Reuploading the same bytes to the same account preserves
one source record; a changed report creates another immutable source, not a silent
correction. Original source files remain unchanged. Unknown event rows remain
reviewable. Sticky-header CSV icons copy/export all parsed rows, with spreadsheet
formula protection; malformed omitted rows remain in the saved original source.

Saving a report does not activate holdings. In **Activate holdings**, confirm the
asset symbols, assign each sale to its actual purchase lots and allocated basis,
then explicitly confirm purchase debits as acquisition basis. **Activate holdings**
persists original purchases and reviewed sale allocations together. Remaining
shares and basis feed the shared investment book used by signals, sale estimates
and coverage. Fully sold lots remain source evidence but leave current holdings.
Saved reports show the confirmed result after reload. Tax profile starts unknown;
set the account's actual tax treatment before relying on an after-tax estimate.

Start with a complete report for an account without existing attributed lots.
Later reports can overlap prior imports: choose whether exact candidates reuse
previous activity or represent separate events. Ambiguous matches require a row
choice. Confirmed matches preserve their original source identity; only new
activity changes holdings. New sales can allocate against remaining purchase lots
from earlier reports. Existing adjusted-basis differences block sale activation
rather than overwriting that evidence. Saved report results describe the holdings
when that report was applied; current holdings come from the investment book.

Unknown rows require an explicit assertion that they do not affect shares or basis. Transferred opening positions, splits, wash-sale basis
adjustments and missing purchase/sale allocations remain unresolved; do not ignore
them to force activation. Malformed omitted rows block activation. The generic
Accounts CSV importer imports cash ledger records, not investment lots.

Robinhood's [account activity report](https://robinhood.com/us/en/support/articles/reports-and-statements/)
exports brokerage and retirement transactions as CSV. Generate a report for the
full available history and retain it outside the repository. Futures, crypto and
spending activity are excluded by Robinhood. A reviewed brokerage importer must
preserve source rows and receipts, distinguish buys/sales/reinvestments/fees/
corporate actions, and reconcile current quantities and basis before activation.
Missing lot allocations and basis must remain unresolved, not guessed.

After activation, **Review imported holdings** opens a remaining lot from that
report, or a holding from the same brokerage account if those source lots are
already disposed. The same action is available when reopening a saved report.
Review **Tax details** before adding the holding to after-tax mortgage coverage.
In **Market source**, choose the stock/ETF source and confirm its ticker. A valid
asset identifier is suggested for an unmapped USD holding; saved symbols and
manual edits take precedence. Alpaca IEX collection requires its market-data
credentials, entered in the application. Importing Robinhood activity does not
create a Robinhood login or provide market-data credentials.

A paper-account key ID and secret support the current basic IEX feed. In
**Market source**, choose **US stock or ETF · Alpaca IEX**, enter the keys, confirm
the ticker, and save the source link. Saving credentials confirms storage only;
the collection status separately shows waiting, a successful response, or a failed
request, with the last attempt and last successful collection. A later failure
does not erase prior observations or the last success. Collection runs every
five minutes; IEX is one exchange, not consolidated US-market coverage.

The holding card keeps **Add observed price**, **Market source**, and an explicit
**Add review condition** nearby. A rule is not inferred from the import.
The review editor opens beside the holding with focus. Saved investment signals
also appear on Plan while pay-period setup is incomplete; missing paycheck data
still leaves available spending unavailable. A signal opens its exact lot and
rule in Investments. Reviewing tax details or saving a rule preserves the imported
remaining quantity and acquisition basis.
For a mapped Alpaca instrument, **Recorded prices** shows at most 300 saved
collector observations from the last 24 hours. It starts accumulating after the
source is connected; this is not historical market-data backfill. A single
observation remains a point, and gaps over 15 minutes remain disconnected.
Inspect a point for its exact observation/receipt timestamps and price; the
observation table has sticky-header copy/export CSV actions. Pausing collection
retains recorded observations in this window. Changing the source or symbol
shows only matching observations; manual quotes are not mixed into this history.

The launcher intentionally strips inherited model configuration, test assertions,
and provider settings. The inference validation hold remains in effect. Do not
enable model-backed Patch while importing records without the user's separate
authorization for that model endpoint.

## Synthetic staging and tests

```sh
YACHT_TEST_APP_NAME=yacht-club-staging \
YACHT_TEST_ACCESS_NAME=yacht-staging-access \
  bash scripts/testing/run-authenticated-app.sh
```

This creates disposable synthetic identities and SQLite storage, disables real
SimpleFIN claims, and clears operator provider/model credential paths. Automated
tests default to the dedicated `yacht-club-test` URL; use the staging URL explicitly
when testing that instance. The shared browser harness checks `/api/environment`
before creating a browser and accepts only `kind: "synthetic"`. It cannot run its
mutable journeys or public screenshot exports against the private installation.
For a production-build synthetic rehearsal, set `YACHT_TEST_APP_MODE=production`
with a separate built source root; never use the private live database or identity.

## Back up and move to Linux production

Use [the encrypted online SQLite backup utility](BACKUP-RESTORE.md); do not copy a
live SQLite file without its WAL/online-snapshot procedure. Keep the encryption
keys and an independent recovery copy outside both source control and the image.
The local installation's `backup.key` is available to the operator utility using
`--key-file`; it is distinct from the credential encryption key.

Stop the local writer before cutting over. Restore into a **new** persistent Linux
volume with the encrypted restore tool and verify it before starting the image.
Mount the same provider encryption key and any configured offline/push/market
keys separately. Configure the new application origin and Cloudflare issuer,
audience, and explicitly verified bootstrap owner subject. The household ID must
remain the installation's stable ID so financial records and credential context
remain valid. The new Access membership is explicit; local passkeys/JWT assertions
are not remote Cloudflare identities. Preserve historical audit identities.

The restore tool enforces a 24-hour provider hold to protect against replaying
external effects or a stale request budget. Inspect/reconcile job receipts and
quota state before lifting that hold. Rehearse restoration with synthetic data
first. A local build and a synthetic smoke test are not Cloudflare deployment,
real-provider, or native-device acceptance.

## Plan overview pass — October 3, 2026

Current local release: `d46fab55-b41a-4bb0-93fd-c167ca4b64c4`. Plan has a compact hero, left mortgage outcome rail and supporting GPU charts. Detail tables/editors remain on Budget and Mortgage. The latest synthetic browser checks passed saved projection/what-if parity, persistence, CSV, responsive TypeGPU/Koota behavior and fallback. Captures `plan-density-{1456-dark,820-light,390-dark}.png` were inspected against board 05. Desktop hero measured 130px; mortgage 338px; supporting chart row 269px in the populated fixture. Full visual parity and native iPad remain outstanding.

The verified prepared-review Save-draft fix is also published (20 focused tests, actual staged-review/reload regression). The original private Setup import remains an unsaved preview; this pass changed no household financial records. Live metadata confirms Plan → Budget → Plan, no Plan tables/editor, and no alert. The release retains one rollback; owned synthetic server and temporary source are removed after verification.
