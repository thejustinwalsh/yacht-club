import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { openStorage } from "../../packages/storage/index.ts";
import { ProviderObservationsStore } from "../../packages/storage/provider-observations.ts";
import { ProviderAccountMappingStore } from "../../packages/storage/provider-account-mappings.ts";
import { ProviderAccountBalancesStore } from "../../packages/storage/provider-account-balances.ts";

const fixtureDirectory = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixtureDirectory, "Set YACHT_TEST_FIXTURE_DIR to the private isolated browser fixture.");
const fixtureRoot = realpathSync(resolve(fixtureDirectory));
assert.match(fixtureRoot, /(?:^|\/)yacht-club-auth-test\.[^/]+$/);
const databasePath = resolve(
  process.env.YACHT_TEST_DATABASE_PATH ?? `${fixtureRoot}/household.sqlite`,
);
assert.equal(relative(fixtureRoot, databasePath).startsWith(".."), false);

const householdId = "synthetic-household";
const run = `observed-balance-${randomUUID().slice(0, 8)}`;
let localConnectionId = `local-${run}`;
let providerConnectionId = `institution-${run}`;
let providerAccountId = `provider-account-${run}`;
let accountId = `checking-${run}`;
let snapshotId = `snapshot-${run}`;
let receivedAt = new Date().toISOString();
let balanceDate = Math.floor(Date.parse(receivedAt) / 1000);
let balanceObservedAt = new Date(balanceDate * 1000).toISOString();
let accountName = `Synthetic checking ${run.slice(-8)}`;
const issuer = process.env.YACHT_TEST_ACCESS_ISSUER;
const ownerSubject = process.env.YACHT_TEST_OWNER_SUBJECT ?? "synthetic-owner";
const databaseActor = { issuer, subject: ownerSubject };
const restoreRequestId = `restore-${run}`;
let expectedBalance = { currency: "USD", minor: "120000" };
const manualBalance = { currency: "USD", minor: "130047" };

function readSetup() {
  const storage = openStorage({ path: databasePath });
  try {
    return storage.getSetupDraft(householdId);
  } finally {
    storage.close();
  }
}

function seedObservedChecking() {
  const storage = openStorage({ path: databasePath });
  try {
    storage.forHousehold(householdId).createAccount({
      id: accountId,
      name: accountName,
      kind: "checking",
      currency: "USD",
      actor: databaseActor,
    });
  } finally {
    storage.close();
  }

  const db = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  try {
    db.exec("BEGIN IMMEDIATE");
    db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
      householdId,
      localConnectionId,
      "simplefin",
      createHash("sha256").update(run).digest("hex"),
      "connected",
      "synthetic-fixture-ciphertext",
      receivedAt,
      receivedAt,
      null,
    );
    db.prepare("INSERT INTO provider_sync_attempts VALUES(?,?,?,?,?,?,?,?,?)").run(
      snapshotId,
      householdId,
      localConnectionId,
      run,
      `lease-${run}`,
      balanceDate,
      balanceDate + 3600,
      "succeeded",
      balanceDate,
    );
    db.prepare("INSERT INTO provider_sync_progress VALUES(?,?,?)").run(
      householdId,
      localConnectionId,
      balanceDate,
    );
    db.exec("COMMIT");
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  } finally {
    db.close();
  }

  const observationDb = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  try {
    new ProviderObservationsStore(observationDb).saveSnapshot({
      householdId,
      localConnectionId,
      snapshotId,
      observedAt: receivedAt,
      accounts: {
        connections: [{ connectionId: providerConnectionId, name: "Synthetic institution" }],
        errors: [],
        accounts: [
          {
            id: providerAccountId,
            connectionId: providerConnectionId,
            name: accountName,
            currency: "USD",
            balance: "1250.00",
            availableBalance: "1200.00",
            balanceDate,
            metadata: { fixture: run },
            transactions: [],
          },
        ],
      },
    });
    new ProviderAccountMappingStore(observationDb).saveMapping({
      householdId,
      localConnectionId,
      providerConnectionId,
      providerAccountId,
      ledgerAccountId: accountId,
      currency: "USD",
      sourceSnapshotId: snapshotId,
      observedAt: receivedAt,
      mappedAt: new Date().toISOString(),
      actor: databaseActor,
      expectedRevision: 0,
      requestId: `mapping-${run}`,
    });
  } finally {
    observationDb.close();
  }
}

function reuseMappedChecking(id) {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const mapping = db
      .prepare(
        `SELECT a.name,m.local_connection_id,m.provider_connection_id,m.provider_account_id,
                m.source_snapshot_id,m.observed_at
         FROM accounts a JOIN provider_account_mappings m
           ON m.household_id=a.household_id AND m.ledger_account_id=a.id
         WHERE a.household_id=? AND a.id=?
         ORDER BY m.revision DESC LIMIT 1`,
      )
      .get(householdId, id);
    assert.ok(mapping, "Requested reusable synthetic mapped checking account was not found.");
    const projection = new ProviderAccountBalancesStore(db).read(householdId);
    const balance = projection.accounts.find((candidate) => candidate.accountId === id);
    assert.ok(
      balance && balance.freshness === "fresh" && balance.reasons.length === 0,
      "Reusable mapped account must have a fresh, complete observation.",
    );
    const provenance = balance.provenance[0];
    assert.ok(provenance?.snapshotId);
    localConnectionId = provenance.localConnectionId;
    providerConnectionId = provenance.providerConnectionId;
    providerAccountId = provenance.providerAccountId;
    accountId = id;
    snapshotId = provenance.snapshotId;
    accountName = String(mapping.name);
    receivedAt = balance.receivedAt;
    balanceObservedAt = balance.balanceObservedAt;
    balanceDate = Math.floor(Date.parse(balanceObservedAt) / 1000);
    expectedBalance = balance.availableBalance;
    assert.deepEqual(expectedBalance, { currency: "USD", minor: "120000" });
  } finally {
    db.close();
  }
}

function localDateInZone(iso, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date(iso))
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

const original = readSetup();
assert.ok(original, "The synthetic household needs a saved setup to restore after this check.");
assert.equal(original.draft.baseCurrency.status, "known");
assert.equal(original.draft.baseCurrency.value, "USD");
assert.equal(original.draft.householdTimeZone.status, "known");
assert.ok(issuer, "Source the isolated fixture browser.env first.");

let owned = { revision: original.revision, draft: original.draft };
let pendingExpected = null;
let establishedMode = false;
function recordExpectedPersist(draft) {
  pendingExpected = { revision: owned.revision + 1, draft };
}
function captureOwnedPersist(label) {
  const current = readSetup();
  assert.ok(current, `${label}: saved setup disappeared.`);
  assert.equal(current.revision, pendingExpected.revision, `${label}: unexpected revision change.`);
  assert.deepEqual(
    current.draft,
    pendingExpected.draft,
    `${label}: unexpected saved setup contents.`,
  );
  owned = { revision: current.revision, draft: current.draft };
  pendingExpected = null;
}
async function waitForSetupLanding() {
  await h.page.getByRole("heading", { name: /^(Household setup|Edit plan basics)$/ }).waitFor();
  establishedMode =
    (await h.page.getByRole("heading", { name: "Edit plan basics", exact: true }).count()) > 0;
  if (establishedMode)
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
}
async function navigateToStep(label) {
  if (establishedMode) {
    await h.page.getByRole("button", { name: label, exact: true }).click();
    await h.page.getByRole("heading", { name: label, exact: true }).waitFor();
    const current = readSetup();
    assert.equal(current.revision, owned.revision, `Navigating to ${label} must not save a draft.`);
    assert.deepEqual(
      current.draft,
      owned.draft,
      `Navigating to ${label} must preserve the saved draft.`,
    );
    return;
  }
  recordExpectedPersist(owned.draft);
  await h.page.getByRole("button", { name: "Continue", exact: true }).click();
  await h.page.getByRole("heading", { name: label, exact: true }).waitFor();
  captureOwnedPersist(`open ${label}`);
}

let h;
let failure;
let lastFateResult = null;
try {
  const reusableAccount = process.env.YACHT_REUSE_OBSERVED_ACCOUNT_ID;
  if (reusableAccount) reuseMappedChecking(reusableAccount);
  else seedObservedChecking();
  h = await openHarness({ viewport: { width: 1180, height: 900 }, gpu: true });
  h.page.setDefaultTimeout(20_000);
  h.page.on("response", async (response) => {
    if (response.request().method() !== "POST" || new URL(response.url()).pathname !== "/api/fate")
      return;
    try {
      const body = await response.json();
      lastFateResult = Array.isArray(body?.results)
        ? body.results.map((item) => ({ id: item?.id, ok: item?.ok, error: item?.error }))
        : { keys: Object.keys(body ?? {}) };
    } catch {
      lastFateResult = { status: response.status() };
    }
  });
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/setup");
  await waitForSetupLanding();
  if (establishedMode) await navigateToStep("Money today");
  else {
    await navigateToStep("Pay");
    await navigateToStep("Money today");
  }

  const balancePicker = h.page.getByRole("button", { name: /Select an option/ });
  await balancePicker.waitFor();
  assert.equal(
    (await balancePicker.innerText()).trim(),
    "Select an option",
    "No balance should be selected by default.",
  );
  await balancePicker.click();
  const availableOption = h.page.getByRole("option", {
    name: new RegExp(
      `${accountName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} · Available balance · USD 1,200\\.00`,
    ),
    exact: true,
  });
  await availableOption.waitFor();
  await availableOption.click();
  await h.page.getByRole("button", { name: "Use observed balance", exact: true }).click();
  await h.page
    .getByText(
      establishedMode
        ? "Observed balance saved to draft. Review Changes preview and apply it to your plan."
        : "Observed balance saved to setup. Continue to First plan and complete setup to apply it to your plan.",
      { exact: true },
    )
    .waitFor()
    .catch(() => {
      console.error("Adoption Fate result:", JSON.stringify(lastFateResult));
      throw new Error("Observed balance adoption did not return its saved confirmation.");
    });

  let adopted = readSetup();
  assert.equal(
    adopted.revision,
    owned.revision + 1,
    "Adoption should write one guarded setup revision.",
  );
  assert.equal(adopted.draft.availableFunds.value.minor, expectedBalance.minor);
  assert.equal(adopted.draft.availableFunds.value.currency, "USD");
  assert.deepEqual(adopted.draft.availableFundsEvidence, {
    kind: "provider-account-balance",
    accountId,
    balanceKind: "available-balance",
    amount: expectedBalance,
    observedAt: balanceObservedAt,
    receivedAt,
    snapshotId,
    localConnectionId,
    providerConnectionId,
    providerAccountId,
  });
  owned = { revision: adopted.revision, draft: adopted.draft };
  const adoptedDate = localDateInZone(
    adopted.draft.availableFundsEvidence.observedAt,
    "America/Detroit",
  );
  assert.equal(adopted.draft.asOfOn.value, adoptedDate);
  assert.equal(await h.page.getByLabel("Available funds").inputValue(), "1200.00");
  assert.deepEqual(
    await h.page
      .getByRole("group", { name: "As-of date" })
      .getByRole("spinbutton")
      .evaluateAll((items) => items.map((item) => item.getAttribute("aria-valuenow"))),
    adoptedDate
      .split("-")
      .slice(1)
      .concat(adoptedDate.split("-")[0])
      .map((part) => String(Number(part))),
  );
  await h.page.getByText(/Saved from a connected account · Available balance/).waitFor();
  const screenshot = await h.outputPath(`setup-observed-balance-${run}.png`);
  await h.page.screenshot({ path: screenshot, fullPage: true, animations: "disabled" });

  await h.page.reload();
  await waitForSetupLanding();
  if (establishedMode) await navigateToStep("Money today");
  else {
    await navigateToStep("Pay");
    await navigateToStep("Money today");
  }
  assert.equal(await h.page.getByLabel("Available funds").inputValue(), "1200.00");
  assert.deepEqual(
    await h.page
      .getByRole("group", { name: "As-of date" })
      .getByRole("spinbutton")
      .evaluateAll((items) => items.map((item) => item.getAttribute("aria-valuenow"))),
    adoptedDate
      .split("-")
      .slice(1)
      .concat(adoptedDate.split("-")[0])
      .map((part) => String(Number(part))),
  );
  await h.page.getByText(/Saved from a connected account · Available balance/).waitFor();
  adopted = readSetup();
  assert.equal(adopted.draft.availableFundsEvidence?.accountId, accountId);
  assert.equal(adopted.draft.availableFundsEvidence?.snapshotId, snapshotId);

  const manualExpected = { ...adopted.draft };
  delete manualExpected.availableFundsEvidence;
  manualExpected.availableFunds = { status: "known", value: manualBalance };
  await h.page.getByLabel("Available funds").fill("1300.47");
  await h.page.getByText(/Saved from a connected account/).waitFor({ state: "detached" });
  if (establishedMode) {
    await h.page.getByRole("button", { name: "Changes preview", exact: true }).click();
    await h.page.getByRole("heading", { name: "Changes preview", exact: true }).waitFor();
    const beforeSaveDraft = readSetup();
    assert.equal(
      beforeSaveDraft.revision,
      owned.revision,
      "Section navigation must not save edits.",
    );
    assert.deepEqual(
      beforeSaveDraft.draft,
      owned.draft,
      "Section navigation must keep edits local.",
    );
    recordExpectedPersist(manualExpected);
    await h.page.getByRole("button", { name: "Save draft", exact: true }).click();
    await h.page.getByText("Draft saved. No plan changes were applied.", { exact: true }).waitFor();
    captureOwnedPersist("save manual amount edit from Changes preview");
  } else {
    recordExpectedPersist(manualExpected);
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Commitments", exact: true }).waitFor();
    captureOwnedPersist("save manual amount edit");
  }
  assert.equal(owned.draft.availableFunds.value.minor, manualBalance.minor);
  assert.equal(owned.draft.availableFundsEvidence, undefined);

  await h.page.reload();
  await waitForSetupLanding();
  if (establishedMode) await navigateToStep("Money today");
  else {
    await navigateToStep("Pay");
    await navigateToStep("Money today");
  }
  assert.equal(await h.page.getByLabel("Available funds").inputValue(), "1300.47");
  assert.equal(await h.page.getByText(/Saved from a connected account/).count(), 0);
  assert.equal(readSetup().draft.availableFundsEvidence, undefined);

  const readOnlyCookie = process.env.YACHT_TEST_READ_ONLY_COOKIE;
  assert.ok(readOnlyCookie, "Read-only fixture cookie is required.");
  await setAccessCookie(h.page, h.url, readOnlyCookie);
  await h.page.reload();
  await waitForSetupLanding();
  await h.page
    .getByText(
      establishedMode
        ? "You can review these plan basics, but an owner or editor can make changes."
        : "You can review this setup, but an owner or editor can make changes.",
      { exact: true },
    )
    .waitFor();
  if (establishedMode) {
    await h.page.getByRole("button", { name: "Money today", exact: true }).click();
    await h.page.getByRole("heading", { name: "Money today", exact: true }).waitFor();
  } else {
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Pay", exact: true }).waitFor();
    await h.page.getByRole("button", { name: "Continue", exact: true }).click();
    await h.page.getByRole("heading", { name: "Money today", exact: true }).waitFor();
  }
  assert.equal(await h.page.getByText("Use a connected account", { exact: true }).count(), 0);
  assert.ok(await h.page.getByLabel("Available funds").isDisabled());

  const beforeDeniedMutation = readSetup();
  const denied = await h.page.evaluate(
    async (input) => {
      const { createSetupFateClient, setupView } =
        await import("/packages/data/src/setup-client.ts");
      const client = createSetupFateClient();
      try {
        const response = await client.mutations.setup["adopt-observed-balance"]({
          input,
          view: setupView,
        });
        return { result: Boolean(response.result), errorCode: response.error?.code ?? null };
      } catch (error) {
        return { result: false, errorCode: error?.code ?? error?.name ?? "thrown" };
      }
    },
    {
      householdId,
      accountId,
      balanceKind: "available-balance",
      expectedSnapshotId: snapshotId,
      expectedRevision: beforeDeniedMutation.revision,
      requestId: `readonly-${run}`,
    },
  );
  assert.equal(denied.result, false, "Read-only adoption mutation unexpectedly succeeded.");
  assert.equal(
    denied.errorCode,
    "FORBIDDEN",
    "Read-only adoption should fail at server authorization.",
  );
  const afterDeniedMutation = readSetup();
  assert.equal(afterDeniedMutation.revision, beforeDeniedMutation.revision);
  assert.deepEqual(afterDeniedMutation.draft, beforeDeniedMutation.draft);

  h.assertNoErrors();
  console.log(
    `Observed balance Setup journey passed for synthetic account ${accountId}; screenshot ${screenshot}.`,
  );
} catch (error) {
  failure = error;
  if (h) {
    console.error("Last Fate result:", JSON.stringify(lastFateResult));
    console.error(
      await h.page
        .locator("main")
        .innerText({ timeout: 2000 })
        .catch(() => "Setup page unavailable."),
    );
    const diagnostic = await h.outputPath(`setup-observed-balance-${run}.png`);
    await h.page.screenshot({ path: diagnostic, fullPage: true, timeout: 5000 }).catch(() => {});
    console.error(`Diagnostic screenshot: ${diagnostic}`);
  }
} finally {
  if (h) await h.close();

  const current = readSetup();
  if (
    pendingExpected &&
    current?.revision === pendingExpected.revision &&
    JSON.stringify(current.draft) === JSON.stringify(pendingExpected.draft)
  ) {
    owned = { revision: current.revision, draft: current.draft };
    pendingExpected = null;
  } else if (
    current &&
    current.revision === owned.revision + 1 &&
    current.draft.availableFundsEvidence?.accountId === accountId &&
    current.draft.availableFunds?.value?.minor === expectedBalance.minor
  ) {
    owned = { revision: current.revision, draft: current.draft };
  }

  if (current && current.revision !== original.revision) {
    assert.equal(
      current.revision,
      owned.revision,
      "Setup revision changed outside this verifier; refusing restoration.",
    );
    assert.deepEqual(
      current.draft,
      owned.draft,
      "Setup changed outside this verifier; refusing restoration.",
    );
    const storage = openStorage({ path: databasePath });
    try {
      const restored = storage.saveSetupDraft({
        householdId,
        expectedRevision: owned.revision,
        draft: original.draft,
        actor: databaseActor,
        requestId: restoreRequestId,
      });
      assert.deepEqual(restored.draft, original.draft);
      console.log(`Restored original synthetic setup at guarded revision ${restored.revision}.`);
    } finally {
      storage.close();
    }
  }
}

if (failure) {
  console.error(failure);
  process.exitCode = 1;
}
