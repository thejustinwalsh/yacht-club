import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { realpathSync } from "node:fs";
import { relative, resolve } from "node:path";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect } from "./form-controls.mjs";
import { openStorage } from "../../packages/storage/index.ts";
import { ProviderObservationsStore } from "../../packages/storage/provider-observations.ts";

const fixtureDirectory = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixtureDirectory, "Set YACHT_TEST_FIXTURE_DIR to the private isolated browser fixture.");
const fixtureRoot = realpathSync(resolve(fixtureDirectory));
assert.match(
  fixtureRoot,
  /(?:^|\/)(?:yacht-club-auth-test\.[A-Za-z0-9]+|yacht-club-staging-fixture-resume-[A-Za-z0-9]+)$/,
);
const databasePath = resolve(
  process.env.YACHT_TEST_DATABASE_PATH ?? `${fixtureRoot}/household.sqlite`,
);
assert.equal(
  relative(fixtureRoot, databasePath).startsWith(".."),
  false,
  "Fixture database must remain inside the isolated fixture.",
);
const householdId = "synthetic-household";
const run = `mapping-${crypto.randomUUID().slice(0, 8)}`;
const localConnectionId = `local-${run}`;
const providerConnectionId = `institution-${run}`;
const providerAccountId = `provider-account-${run}`;
const usdAccountId = `ledger-usd-${run}`;
const eurAccountId = `ledger-eur-${run}`;
const snapshotId = `snapshot-${run}`;
const postedSnapshotId = `snapshot-posted-${run}`;
const observedAt = "2026-09-30T12:00:00.000Z";
const postedObservedAt = "2026-09-30T12:05:00.000Z";
const newProviderAccountId = `new-provider-${run}`;
const newProviderAccountName = `Synthetic imported savings ${run}`;
const providerAccountName = `Synthetic checking ${run.slice(-8)}`;

function seed() {
  const storage = openStorage({ path: databasePath });
  storage.forHousehold(householdId).createAccount({
    id: usdAccountId,
    name: `Synthetic USD ledger ${run}`,
    kind: "depository",
    currency: "USD",
  });
  storage.forHousehold(householdId).createAccount({
    id: eurAccountId,
    name: `Synthetic EUR ledger ${run}`,
    kind: "depository",
    currency: "EUR",
  });
  storage.close();
  const db = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)").run(
      householdId,
      localConnectionId,
      "simplefin",
      createHash("sha256").update(run).digest("hex"),
      "connected",
      "synthetic-credential",
      observedAt,
      observedAt,
      null,
    );
    db.prepare("INSERT INTO provider_sync_attempts VALUES(?,?,?,?,?,?,?,?,?)").run(
      snapshotId,
      householdId,
      localConnectionId,
      run,
      `lease-${run}`,
      1790773200,
      1790776800,
      "succeeded",
      1790773200,
    );
    db.prepare("INSERT INTO provider_sync_progress VALUES(?,?,?)").run(
      householdId,
      localConnectionId,
      1790773200,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }
  db.close();
  const observationDb = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  try {
    new ProviderObservationsStore(observationDb).saveSnapshot({
      householdId,
      localConnectionId,
      snapshotId,
      observedAt,
      accounts: {
        connections: [{ connectionId: providerConnectionId, name: "Synthetic bank" }],
        errors: [],
        accounts: [
          {
            id: providerAccountId,
            connectionId: providerConnectionId,
            name: providerAccountName,
            currency: "USD",
            balance: "1250.00",
            availableBalance: "1200.00",
            balanceDate: 1790773200,
            metadata: { fixture: run },
            transactions: [
              {
                id: `transaction-${run}`,
                amount: "-12.34",
                posted: 1790773200,
                pending: true,
                description: `Synthetic pending purchase ${run}`,
              },
            ],
          },
          {
            id: newProviderAccountId,
            connectionId: providerConnectionId,
            name: newProviderAccountName,
            currency: "GBP",
            balance: "100.00",
            availableBalance: "90.00",
            balanceDate: 1790773200,
            metadata: { fixture: run },
            transactions: [],
          },
        ],
      },
    });
  } finally {
    observationDb.close();
  }
}

function stagePostedRevision(correction = false, reissued = false) {
  const observationDb = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  try {
    new ProviderObservationsStore(observationDb).saveSnapshot({
      householdId,
      localConnectionId,
      snapshotId: reissued
        ? `${postedSnapshotId}-reissued`
        : correction
          ? `${postedSnapshotId}-corrected`
          : postedSnapshotId,
      observedAt: reissued
        ? "2026-09-30T12:15:00.000Z"
        : correction
          ? "2026-09-30T12:10:00.000Z"
          : postedObservedAt,
      accounts: {
        connections: [{ connectionId: providerConnectionId, name: "Synthetic bank" }],
        errors: [],
        accounts: [
          {
            id: providerAccountId,
            connectionId: providerConnectionId,
            name: providerAccountName,
            currency: "USD",
            balance: "1237.66",
            availableBalance: "1187.66",
            balanceDate: 1790773500,
            metadata: { fixture: run, correction: true },
            transactions: [
              {
                id: reissued ? `transaction-reissued-${run}` : `transaction-${run}`,
                amount: correction ? "-12.00" : "-13.00",
                posted: 1790773200,
                pending: false,
                description: reissued
                  ? `Synthetic reissued correction ${run}`
                  : `Synthetic posted correction ${run}`,
              },
              ...Array.from({ length: 101 }, (_, index) => ({
                id: `zz-extra-${String(index).padStart(3, "0")}-${run}`,
                amount: "-1.00",
                posted: 1790773200 + index,
                pending: false,
                description: `Synthetic extra ${String(index).padStart(3, "0")} ${run}`,
              })),
            ],
          },
        ],
      },
    });
  } finally {
    observationDb.close();
  }
}

function inspectDatabase(mappingRequestId) {
  const db = new DatabaseSync(databasePath, { readOnly: true });
  const mapping = db
    .prepare(
      "SELECT household_id,local_connection_id,provider_connection_id,provider_account_id,revision,ledger_account_id,currency,source_snapshot_id FROM provider_account_mappings WHERE request_id=?",
    )
    .get(mappingRequestId);
  const audit = db
    .prepare(
      "SELECT action,entity_type,entity_id FROM audit_events WHERE household_id=? AND entity_id=?",
    )
    .get(householdId, mappingRequestId);
  const accounts = db
    .prepare("SELECT id,currency,name FROM accounts WHERE id IN (?,?) ORDER BY id")
    .all(usdAccountId, eurAccountId);
  db.close();
  return {
    mapping: mapping ? Object.fromEntries(Object.entries(mapping)) : mapping,
    audit: audit ? Object.fromEntries(Object.entries(audit)) : audit,
    accounts: accounts.map((account) => Object.fromEntries(Object.entries(account))),
  };
}

seed();
const h = await openHarness({ viewport: { width: 1180, height: 900 }, gpu: true });
h.page.setDefaultTimeout(20_000);
let before;
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  before = inspectDatabase("__no-mapping-request-before-run__");
  assert.equal(before.mapping, undefined);
  assert.deepEqual(
    before.accounts.map(({ id, currency }) => ({ id, currency })),
    [
      { id: eurAccountId, currency: "EUR" },
      { id: usdAccountId, currency: "USD" },
    ],
  );
  await h.visit("/accounts#connections");
  await h.page.getByRole("heading", { name: "Accounts", exact: true }).waitFor();
  await h.page.getByRole("heading", { name: "Provider accounts", exact: true }).first().waitFor();
  await h.page.getByRole("heading", { name: providerAccountName, exact: true }).waitFor();
  const mappingPost = [];
  const transactionPost = [];
  h.page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.url().includes("/api/connections/simplefin/accounts")
    )
      if (request.postDataJSON().providerAccountId === providerAccountId)
        mappingPost.push(request.postDataJSON());
    if (
      request.method() === "POST" &&
      request.url().includes("/api/connections/simplefin/transactions")
    )
      transactionPost.push(request.postDataJSON());
  });
  const panel = h.page.locator("article").filter({ hasText: providerAccountName }).first();
  const chooser = panel.getByRole("button", { name: /Choose an account/ });
  await chooser.click();
  await h.page.getByRole("option", { name: new RegExp(`Synthetic USD ledger ${run}`) }).click();
  await panel.getByRole("button", { name: "Map account", exact: true }).click();
  await panel.getByText("Mapped", { exact: true }).waitFor();
  assert.equal(mappingPost.length, 1);
  assert.deepEqual(mappingPost[0], {
    localConnectionId,
    providerConnectionId,
    providerAccountId,
    snapshotId,
    ledgerAccountId: usdAccountId,
    expectedRevision: 0,
    requestId: mappingPost[0].requestId,
  });
  assert.equal(typeof mappingPost[0].requestId, "string");
  assert.notEqual(mappingPost[0].requestId, "");
  const canonicalAccount = h.page.getByRole("listitem").filter({
    has: h.page.getByText(`Synthetic USD ledger ${run}`, { exact: true }),
  });
  await canonicalAccount.getByText("USD 1,250.00", { exact: true }).waitFor();
  await canonicalAccount.locator("summary").click();
  await canonicalAccount.getByText("Available USD 1,200.00", { exact: true }).waitFor();
  assert.equal(
    await canonicalAccount.locator("time").first().getAttribute("datetime"),
    new Date(1790773200 * 1000).toISOString(),
  );
  const balanceScreenshot = await h.outputPath(`provider-balance-owner-${run}.png`);
  await canonicalAccount.screenshot({ path: balanceScreenshot, animations: "disabled" });
  await h.page.reload();
  await h.page
    .locator("article")
    .filter({ hasText: providerAccountName })
    .first()
    .getByText("Mapped", { exact: true })
    .waitFor();
  const after = inspectDatabase(mappingPost[0].requestId);
  assert.deepEqual(after.mapping, {
    household_id: householdId,
    local_connection_id: localConnectionId,
    provider_connection_id: providerConnectionId,
    provider_account_id: providerAccountId,
    revision: 1,
    ledger_account_id: usdAccountId,
    currency: "USD",
    source_snapshot_id: snapshotId,
  });
  assert.deepEqual(after.audit, {
    action: "provider.account-mapped",
    entity_type: "provider_account_mapping",
    entity_id: mappingPost[0].requestId,
  });
  assert.deepEqual(after.accounts, before.accounts);
  const newPanel = h.page
    .locator("article")
    .filter({ has: h.page.getByRole("heading", { name: newProviderAccountName, exact: true }) })
    .last();
  assert.equal(await newPanel.getByRole("button", { name: "No matching account" }).count(), 0);
  await newPanel.getByRole("button", { name: "Add account", exact: true }).click();
  assert.equal(
    await newPanel.getByLabel("Account name", { exact: false }).inputValue(),
    newProviderAccountName,
  );
  assert.equal(await newPanel.getByLabel("Currency", { exact: false }).inputValue(), "GBP");
  await chooseSelect(h.page, "Account kind", "savings");
  for (const [width, colorScheme] of [
    [1180, "light"],
    [820, "dark"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await newPanel.screenshot({
      path: await h.outputPath(`provider-create-account-${width}-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  const newMappingRequests = [];
  const mappingFailure = async (route) => {
    const request = route.request();
    if (
      request.method() !== "POST" ||
      request.postDataJSON().providerAccountId !== newProviderAccountId
    )
      return route.continue();
    newMappingRequests.push(request.postDataJSON());
    await route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Mapping could not be saved. Try again." }),
    });
  };
  await h.page.route("**/api/connections/simplefin/accounts", mappingFailure);
  await h.expectRejectedRequests(async () => {
    await newPanel.getByRole("button", { name: "Add account", exact: true }).click();
    await newPanel.getByRole("button", { name: "Retry account mapping", exact: true }).waitFor();
    await h.page
      .getByRole("alert")
      .filter({ hasText: "Mapping could not be saved. Try again." })
      .waitFor();
  }, [{ status: 503, path: "/api/connections/simplefin/accounts" }]);
  const retryDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    assert.equal(
      retryDb
        .prepare("SELECT count(*) AS count FROM accounts WHERE household_id=? AND name=?")
        .get(householdId, newProviderAccountName).count,
      1,
      "A failed mapping preserves one created account.",
    );
    assert.equal(
      retryDb
        .prepare(
          "SELECT count(*) AS count FROM provider_account_mappings WHERE household_id=? AND local_connection_id=? AND provider_account_id=?",
        )
        .get(householdId, localConnectionId, newProviderAccountId).count,
      0,
      "Mapping failure does not masquerade as a saved link.",
    );
  } finally {
    retryDb.close();
  }
  assert.equal(newMappingRequests.length, 1);
  await newPanel.screenshot({
    path: await h.outputPath("provider-account-mapping-retry-390.png"),
    animations: "disabled",
  });
  await h.page.unroute("**/api/connections/simplefin/accounts", mappingFailure);
  const retryResponse = h.page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/connections/simplefin/accounts",
  );
  await newPanel.getByRole("button", { name: "Retry account mapping", exact: true }).click();
  const retry = await retryResponse;
  assert.equal(retry.status(), 201);
  assert.deepEqual(
    retry.request().postDataJSON(),
    newMappingRequests[0],
    "Retry retains the account, request receipt, snapshot and expected mapping revision.",
  );
  await newPanel.getByText("Mapped", { exact: true }).waitFor();
  assert.equal(
    await newPanel.getByRole("button", { name: "Retry account mapping", exact: true }).count(),
    0,
  );
  await h.page.reload();
  await newPanel.getByText("Mapped", { exact: true }).waitFor();
  const createdDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const created = createdDb
      .prepare(
        `SELECT a.name,a.kind,a.currency FROM provider_account_mappings m JOIN accounts a ON a.household_id=m.household_id AND a.id=m.ledger_account_id WHERE m.household_id=? AND m.local_connection_id=? AND m.provider_account_id=?`,
      )
      .get(householdId, localConnectionId, newProviderAccountId);
    assert.deepEqual(
      { ...created },
      { name: newProviderAccountName, kind: "savings", currency: "GBP" },
    );
    assert.equal(
      createdDb
        .prepare("SELECT count(*) AS count FROM accounts WHERE household_id=? AND name=?")
        .get(householdId, newProviderAccountName).count,
      1,
    );
  } finally {
    createdDb.close();
  }
  await h.page.setViewportSize({ width: 1180, height: 900 });
  await h.page.emulateMedia({ colorScheme: "light" });
  const ownerScreenshot = await h.outputPath(`provider-mapping-owner-${run}.png`);
  await panel.screenshot({ path: ownerScreenshot, animations: "disabled" });
  await h.page
    .getByRole("button", {
      name: `Review transactions for ${providerAccountName}`,
      exact: true,
    })
    .click();
  await h.page
    .getByRole("button", {
      name: new RegExp(`Classification for Synthetic pending purchase ${run}`),
    })
    .click();
  await h.page.getByRole("option", { name: "Purchase", exact: true }).click();
  const refreshedLedger = h.page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/ledger" && response.request().method() === "POST",
  );
  const importResponse = h.page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/connections/simplefin/transactions"),
  );
  await h.page.getByRole("button", { name: "Confirm 1 transaction", exact: true }).click();
  assert.equal((await importResponse).status(), 201);
  assert.equal((await refreshedLedger).status(), 200);
  await h.page
    .getByRole("list", { name: "Recorded activity" })
    .getByText(`Synthetic USD ledger ${run}`, { exact: false })
    .first()
    .waitFor();
  await h.page.getByText("Already imported", { exact: true }).waitFor();
  assert.equal(transactionPost.length, 1);
  assert.deepEqual(transactionPost[0].approvals, [
    {
      providerTransactionId: `transaction-${run}`,
      revision: 1,
      classification: "purchase",
    },
  ]);
  const pendingImportDb = new DatabaseSync(databasePath, { readOnly: true });
  const pendingImport = pendingImportDb
    .prepare(
      `SELECT p.source_id,l.posting_status,l.supersedes_source_id
       FROM provider_ledger_import_provenance p
       JOIN ledger_source_observations l ON l.household_id=p.household_id AND l.source_id=p.source_id
       WHERE p.household_id=? AND p.local_connection_id=? AND p.provider_transaction_id=?`,
    )
    .get(householdId, localConnectionId, `transaction-${run}`);
  pendingImportDb.close();
  assert.equal(pendingImport.posting_status, "pending");
  assert.equal(pendingImport.supersedes_source_id, null);
  const pendingSourceId = pendingImport.source_id;
  const review = h.page
    .getByRole("list", { name: "Transactions to review", exact: true })
    .locator("..");
  stagePostedRevision();
  await review.getByRole("button", { name: "Refresh", exact: true }).click();
  await h.page.getByText(`Synthetic posted correction ${run}`, { exact: true }).waitFor();
  const replacementChooser = review.getByRole("button", { name: "Choose imported entry" });
  await replacementChooser.waitFor();
  assert.match((await replacementChooser.innerText()).trim(), /^Choose imported entry/);
  await h.page
    .getByRole("button", {
      name: new RegExp(`Classification for Synthetic posted correction ${run}`),
    })
    .click();
  await h.page.getByRole("option", { name: "Purchase", exact: true }).click();
  await replacementChooser.click();
  await h.page.getByRole("option", { name: "Pending imported entry 1", exact: true }).click();
  const replacementResponse = h.page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/connections/simplefin/transactions"),
  );
  await h.page.getByRole("button", { name: "Confirm 1 transaction", exact: true }).click();
  assert.equal((await replacementResponse).status(), 201);
  assert.equal(transactionPost.length, 2);
  assert.deepEqual(transactionPost[1].approvals, [
    {
      providerTransactionId: `transaction-${run}`,
      revision: 2,
      classification: "purchase",
      replacesSourceId: pendingSourceId,
    },
  ]);
  await h.page.getByText("Already imported", { exact: true }).waitFor();
  const extraClassification = review.getByRole("button", {
    name: new RegExp(`Classification for Synthetic extra 000 ${run}`),
  });
  await extraClassification.click();
  await h.page.getByRole("option", { name: "Purchase", exact: true }).click();
  await h.page.getByRole("button", { name: "Next transactions", exact: true }).click();
  await h.page.getByRole("button", { name: "Next transactions", exact: true }).click();
  assert.equal(
    await h.page.getByRole("button", { name: "Next transactions", exact: true }).count(),
    0,
  );
  await h.page.getByRole("button", { name: "Previous transactions", exact: true }).click();
  await h.page.getByRole("button", { name: "Previous transactions", exact: true }).click();
  await extraClassification.waitFor();
  assert.match((await extraClassification.innerText()).trim(), /Purchase/);
  assert.equal(transactionPost.length, 2);
  for (const width of [1180, 820, 390]) {
    await h.page.setViewportSize({ width, height: 900 });
    await review.scrollIntoViewIfNeeded();
    assert.equal(
      await review.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
      true,
      `Transaction review overflows at ${width}px`,
    );
    for (const colorScheme of ["dark", "light"]) {
      await h.page.emulateMedia({ colorScheme });
      await review.screenshot({
        path: await h.outputPath(`provider-review-${run}-${width}-${colorScheme}.png`),
        animations: "disabled",
      });
    }
  }
  await h.page.reload();
  await h.page
    .getByRole("button", {
      name: `Review transactions for ${providerAccountName}`,
      exact: true,
    })
    .click();
  await h.page.getByText("Already imported", { exact: true }).waitFor();
  const importedDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const facts = importedDb
      .prepare(`
      SELECT l.amount_minor,l.classification,l.account_id,p.observation_revision,p.mapping_revision
      FROM provider_ledger_import_provenance p
      JOIN ledger_source_observations l ON l.household_id=p.household_id AND l.source_id=p.source_id
      WHERE p.household_id=? AND p.local_connection_id=?
      ORDER BY p.observation_revision
    `)
      .all(householdId, localConnectionId);
    assert.deepEqual(
      facts.map((row) => ({ ...row })),
      [
        {
          amount_minor: "-1234",
          classification: "purchase",
          account_id: usdAccountId,
          observation_revision: 1,
          mapping_revision: 1,
        },
        {
          amount_minor: "-1300",
          classification: "purchase",
          account_id: usdAccountId,
          observation_revision: 2,
          mapping_revision: 1,
        },
      ],
    );
    const replacement = importedDb
      .prepare(
        `SELECT l.supersedes_source_id,l.posting_status,
                (SELECT count(*) FROM ledger_source_observations WHERE household_id=? AND posting_status='posted' AND account_id=?) AS posted_count,
                (SELECT sum(CAST(amount_minor AS INTEGER)) FROM ledger_source_observations WHERE household_id=? AND posting_status='posted' AND account_id=?) AS posted_total
         FROM provider_ledger_import_provenance p
         JOIN ledger_source_observations l ON l.household_id=p.household_id AND l.source_id=p.source_id
         WHERE p.household_id=? AND p.local_connection_id=? AND p.observation_revision=2`,
      )
      .get(householdId, usdAccountId, householdId, usdAccountId, householdId, localConnectionId);
    assert.deepEqual(Object.fromEntries(Object.entries(replacement)), {
      supersedes_source_id: pendingSourceId,
      posting_status: "posted",
      posted_count: 1,
      posted_total: -1300,
    });
  } finally {
    importedDb.close();
  }
  stagePostedRevision(true);
  await review.getByRole("button", { name: "Refresh", exact: true }).click();
  await review
    .getByRole("button", {
      name: new RegExp(`Classification for Synthetic posted correction ${run}`),
    })
    .click();
  await h.page.getByRole("option", { name: "Purchase", exact: true }).click();
  await review.getByRole("button", { name: "Choose imported entry" }).click();
  await h.page.getByRole("option", { name: "Posted imported entry 1", exact: true }).click();
  const correctionResponse = h.page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/connections/simplefin/transactions"),
  );
  await h.page.getByRole("button", { name: "Confirm 1 transaction", exact: true }).click();
  assert.equal((await correctionResponse).status(), 201);
  await h.page.getByText("Already imported", { exact: true }).waitFor();
  await review
    .getByRole("listitem")
    .filter({ hasText: `Synthetic posted correction ${run}` })
    .screenshot({ path: await h.outputPath("provider-posted-correction-390.png") });
  const correctionDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const rows = correctionDb
      .prepare(
        `SELECT s.amount_minor,s.supersedes_source_id FROM ledger_source_observations s WHERE s.household_id=? AND s.account_id=? AND NOT EXISTS (SELECT 1 FROM ledger_source_observations successor WHERE successor.household_id=s.household_id AND successor.supersedes_source_id=s.source_id)`,
      )
      .all(householdId, usdAccountId);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount_minor, "-1200");
    assert.ok(rows[0].supersedes_source_id);
  } finally {
    correctionDb.close();
  }
  stagePostedRevision(true, true);
  await review.getByRole("button", { name: "Refresh", exact: true }).click();
  const reissuedRow = review
    .getByRole("listitem")
    .filter({ hasText: `Synthetic reissued correction ${run}` });
  await reissuedRow.getByRole("button", { name: /Classification for/ }).click();
  await h.page.getByRole("option", { name: "Purchase", exact: true }).click();
  assert.equal(
    await h.page.getByRole("button", { name: "Confirm transactions", exact: true }).isDisabled(),
    true,
  );
  const separateChoice = reissuedRow.getByRole("button", {
    name: "Separate transaction",
    exact: true,
  });
  assert.equal(await separateChoice.getAttribute("aria-pressed"), "false");
  await separateChoice.click();
  assert.equal(
    await h.page.getByRole("button", { name: "Confirm 1 transaction", exact: true }).isEnabled(),
    true,
  );
  await separateChoice.click();
  assert.equal(
    await h.page.getByRole("button", { name: "Confirm transactions", exact: true }).isDisabled(),
    true,
  );
  for (const [width, colorScheme] of [
    [1180, "light"],
    [820, "dark"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 900 });
    await h.page.emulateMedia({ colorScheme });
    await reissuedRow.screenshot({
      path: await h.outputPath(`provider-entry-choice-${width}-${colorScheme}.png`),
      animations: "disabled",
    });
  }
  await reissuedRow.getByRole("button", { name: "Match an imported entry", exact: true }).click();
  await h.page.getByRole("heading", { name: "Match an imported entry", exact: true }).waitFor();
  await h.page.getByLabel("Search imported entries").fill(`Synthetic posted correction ${run}`);
  await h.page.getByRole("button", { name: "Search", exact: true }).click();
  const candidates = h.page.getByRole("list", { name: "Candidate entries", exact: true });
  await candidates.getByRole("button", { name: "Use this entry", exact: true }).waitFor();
  assert.equal(await candidates.getByRole("listitem").count(), 1);
  await candidates.scrollIntoViewIfNeeded();
  await h.page.screenshot({ path: await h.outputPath("provider-reissued-match-390.png") });
  await candidates.getByRole("button", { name: "Use this entry", exact: true }).click();
  await reissuedRow.getByText(/Replaces Synthetic posted correction/).waitFor();
  const reissuedResponse = h.page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/connections/simplefin/transactions"),
  );
  await h.page.getByRole("button", { name: "Confirm 1 transaction", exact: true }).click();
  assert.equal((await reissuedResponse).status(), 201);
  await reissuedRow.getByText("Already imported", { exact: true }).waitFor();
  const reissuedDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const effective = reissuedDb
      .prepare(
        `SELECT p.provider_transaction_id FROM provider_ledger_import_provenance p JOIN ledger_source_observations s ON s.household_id=p.household_id AND s.source_id=p.source_id WHERE p.household_id=? AND p.local_connection_id=? AND NOT EXISTS (SELECT 1 FROM ledger_source_observations newer WHERE newer.household_id=s.household_id AND newer.supersedes_source_id=s.source_id)`,
      )
      .all(householdId, localConnectionId);
    assert.deepEqual(
      effective.map((row) => row.provider_transaction_id),
      [`transaction-reissued-${run}`],
    );
  } finally {
    reissuedDb.close();
  }
  // A deliberately separate entry must carry that decision through the real save.
  const separateRow = review
    .getByRole("listitem")
    .filter({ hasText: `Synthetic extra 000 ${run}` });
  await separateRow.getByRole("button", { name: /Classification for/ }).click();
  await h.page.getByRole("option", { name: "Purchase", exact: true }).click();
  assert.equal(
    await h.page.getByRole("button", { name: "Confirm transactions", exact: true }).isDisabled(),
    true,
  );
  await separateRow
    .getByRole("button", { name: "Separate transaction", exact: true })
    .press("Space");
  const separateResponse = h.page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/api/connections/simplefin/transactions"),
  );
  await h.page.getByRole("button", { name: "Confirm 1 transaction", exact: true }).click();
  assert.equal((await separateResponse).status(), 201);
  assert.equal(transactionPost.at(-1).approvals[0].confirmedSeparateEntry, true);
  assert.equal(transactionPost.at(-1).approvals[0].replacesSourceId, undefined);
  await separateRow.getByText("Already imported", { exact: true }).waitFor();
  await h.page.reload();
  await h.page
    .getByRole("button", { name: `Review transactions for ${providerAccountName}`, exact: true })
    .click();
  await separateRow.getByText("Already imported", { exact: true }).waitFor();
  const separateDb = new DatabaseSync(databasePath, { readOnly: true });
  try {
    const effective = separateDb
      .prepare(
        `SELECT s.amount_minor,s.supersedes_source_id FROM provider_ledger_import_provenance p JOIN ledger_source_observations s ON s.household_id=p.household_id AND s.source_id=p.source_id WHERE p.household_id=? AND p.local_connection_id=? AND NOT EXISTS (SELECT 1 FROM ledger_source_observations newer WHERE newer.household_id=s.household_id AND newer.supersedes_source_id=s.source_id)`,
      )
      .all(householdId, localConnectionId);
    assert.equal(effective.length, 2);
    assert.equal(
      effective.reduce((total, row) => total + BigInt(row.amount_minor), 0n),
      -1300n,
    );
    assert.equal(effective.filter((row) => row.supersedes_source_id === null).length, 1);
  } finally {
    separateDb.close();
  }
  await h.page.context().clearCookies();
  const unauthorized = await h.page.evaluate(
    async (path) => {
      const response = await fetch(path, { headers: { "cache-control": "no-store" } });
      return response.status;
    },
    `/api/connections/simplefin/accounts?localConnectionId=${encodeURIComponent(localConnectionId)}`,
  );
  assert.equal(unauthorized, 401);
  const transactionPath = `/api/connections/simplefin/transactions?${new URLSearchParams({ localConnectionId, providerConnectionId, providerAccountId })}`;
  assert.equal(
    await h.page.evaluate(async (path) => (await fetch(path)).status, transactionPath),
    401,
  );
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  const denied = await h.page.evaluate(
    async (path) => {
      const response = await fetch(path, { headers: { "cache-control": "no-store" } });
      return { status: response.status, body: await response.json() };
    },
    `/api/connections/simplefin/accounts?localConnectionId=${encodeURIComponent(localConnectionId)}`,
  );
  assert.equal(denied.status, 403);
  assert.equal(
    await h.page.evaluate(async (path) => (await fetch(path)).status, transactionPath),
    403,
  );
  await h.visit("/accounts");
  await h.page
    .getByText("You can review these records. An owner or editor can add accounts and entries.", {
      exact: true,
    })
    .waitFor();
  await canonicalAccount.getByText("USD 1,237.66", { exact: true }).waitFor();
  await canonicalAccount.locator("summary").click();
  await canonicalAccount.getByText("Available USD 1,187.66", { exact: true }).waitFor();
  assert.equal(await h.page.getByRole("button", { name: "Map account", exact: true }).count(), 0);
  const unexpectedErrors = h.errors.filter(
    (message) =>
      !/^console: Failed to load resource: the server responded with a status of (401|403)\b/.test(
        message,
      ),
  );
  assert.deepEqual(unexpectedErrors, []);
  console.log(
    `Provider mapping/import UI: explicit mapping, one-step account add/link, failed-link retry without duplicate account, exact ledger import, reload persistence, provenance, responsive review, missing-session 401, and read-only 403 passed. Screenshot: ${ownerScreenshot}`,
  );
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("provider-mapping-failure.png"),
    animations: "disabled",
  });
  console.error((await h.page.locator("form").allTextContents()).join("\n").slice(0, 2000));
  throw error;
} finally {
  await h.close();
}
