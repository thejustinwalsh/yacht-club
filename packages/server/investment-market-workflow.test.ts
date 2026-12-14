import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createInvestmentService } from "./investment-service.ts";
import {
  createInvestmentMarketCollector,
  createInvestmentMarketWorkflow,
  enqueueInvestmentMarketCollection,
} from "./investment-market-workflow.ts";
import { createDurableWorkflowRuntime } from "./durable-workflows.ts";
import { openStorage } from "../storage/index.ts";

const householdId = "market-household";
const owner = { issuer: "https://access.example.test", subject: "market-owner" };
const lot = {
  id: "btc-lot",
  assetId: "BTC",
  acquiredOn: "2025-01-15",
  quantity: { atoms: "125000", scale: 3 },
  costBasis: { currency: "USD", minor: "5000000" },
} as const;

function setup(storage: ReturnType<typeof openStorage>) {
  storage.createHousehold({ id: householdId, name: "Synthetic market household" });
  storage.bootstrapMembership({
    householdId,
    issuer: owner.issuer,
    subject: owner.subject,
    role: "owner",
    actor: owner,
  });
  storage.saveInvestmentLot({ householdId, lot, actor: owner, requestId: "btc-lot-save" });
  storage.investmentMarketMappings().save({
    householdId,
    assetId: lot.assetId,
    sourceId: "btc-usd-public-v1",
    currency: "USD",
    enabled: true,
    expectedRevision: 0,
    requestId: "btc-map-save",
    actor: owner,
  });
}

function observation(overrides: Record<string, unknown> = {}) {
  const receivedAt = new Date().toISOString();
  const observedAt = new Date(Date.now() - 60_000).toISOString();
  return {
    sourceId: "btc-usd-public-v1",
    currency: "USD",
    receivedAt,
    quote: {
      unitPrice: { currency: "USD", minorAtoms: "6500000", scale: 2 },
      observedAt,
      source: "Gemini",
      delayed: true,
    },
    ...overrides,
  } as const;
}

function quoteRule() {
  return {
    id: "btc-review-rule",
    lotId: lot.id,
    kind: "price-above" as const,
    threshold: { currency: "USD", minorAtoms: "6000000", scale: 2 },
    sellFractionBps: 2500,
  };
}

test("market dispatch deduplicates a mapping generation and schedules a revision in the same slot", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-market-generation-"));
  const databasePath = join(directory, "app.sqlite");
  const storage = openStorage({ path: databasePath });
  let runtime: ReturnType<typeof createDurableWorkflowRuntime> | undefined;
  try {
    const workflow = createInvestmentMarketWorkflow(async () => ({
      collected: 0,
      failed: 0,
      skipped: 0,
    }));
    runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
    await runtime.start();

    const slot = Math.floor(Date.now() / 300_000) * 300_000 + 1_000;
    const mapping = { householdId: "household-a", assetId: "asset-a", revision: 4 };
    const otherMapping = { householdId: "household-b", assetId: "asset-b", revision: 2 };
    const first = await enqueueInvestmentMarketCollection(runtime, workflow, slot, [
      mapping,
      otherMapping,
    ]);
    const sameGeneration = await enqueueInvestmentMarketCollection(
      runtime,
      workflow,
      slot + 1_000,
      [otherMapping, mapping],
    );
    assert.equal(first.workflowRun.id, sameGeneration.workflowRun.id);

    const changedRevision = await enqueueInvestmentMarketCollection(
      runtime,
      workflow,
      slot + 2_000,
      [{ ...mapping, revision: 5 }, otherMapping],
    );
    assert.notEqual(first.workflowRun.id, changedRevision.workflowRun.id);
    assert.deepEqual(await first.result(), { collected: 0, failed: 0, skipped: 0 });
    assert.deepEqual(await changedRevision.result(), { collected: 0, failed: 0, skipped: 0 });
  } finally {
    await runtime?.stop();
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("OpenWorkflow collector stores a quote once, exposes rule evaluation, and persists across reopen", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-market-workflow-"));
  const databasePath = join(directory, "app.sqlite");
  let storage = openStorage({ path: databasePath });
  let runtime: ReturnType<typeof createDurableWorkflowRuntime> | undefined;
  let inspection: DatabaseSync | undefined;
  let sourceReads = 0;
  try {
    setup(storage);
    storage.saveSellRule({
      householdId,
      rule: quoteRule(),
      expectedRevision: 0,
      actor: owner,
      requestId: "btc-rule-save",
    });
    const fixedObservation = observation();
    const collector = createInvestmentMarketCollector({
      storage,
      reader: {
        async read(sourceId: string) {
          sourceReads++;
          assert.equal(sourceId, "btc-usd-public-v1");
          return fixedObservation;
        },
      } as never,
    });
    const workflow = createInvestmentMarketWorkflow(collector);
    runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
    await runtime.start();

    const slot = Date.now();
    const first = await enqueueInvestmentMarketCollection(runtime, workflow, slot);
    const sameSlot = await enqueueInvestmentMarketCollection(runtime, workflow, slot + 1000);
    assert.equal(first.workflowRun.id, sameSlot.workflowRun.id);
    const firstResult = await first.result();
    assert.deepEqual(firstResult, { collected: 1, failed: 0, skipped: 0 });
    const successfulStatus = storage
      .investmentMarketMappings()
      .collectionStatus(householdId, lot.assetId);
    assert.equal(successfulStatus?.outcome, "succeeded");
    assert.equal(successfulStatus?.mappingRevision, 1);
    assert.equal(successfulStatus?.lastSucceededAt, successfulStatus?.attemptedAt);
    const laterSlot = await enqueueInvestmentMarketCollection(
      runtime,
      workflow,
      slot + 25 * 60 * 60 * 1000,
    );
    assert.notEqual(first.workflowRun.id, laterSlot.workflowRun.id);
    const laterResult = await laterSlot.result();
    assert.deepEqual(laterResult, { collected: 0, failed: 0, skipped: 1 });
    assert.equal(sourceReads, 2);
    assert.equal(storage.getInvestmentBook(householdId).quotes.length, 1);
    const service = createInvestmentService({
      verifier: { authenticate: async () => owner },
      store: storage,
      clock: () => new Date().toISOString(),
    });
    const evaluated = await service.getBook({ householdId, accessToken: "owner-token" });
    assert.equal(evaluated.book.quotes.length, 1);
    assert.equal(evaluated.ruleEvaluations[0]?.evaluation.status, "met");

    await runtime.stop();
    runtime = undefined;
    inspection = new DatabaseSync(databasePath, { readOnly: true });
    const storedQuote = inspection
      .prepare(
        `SELECT source,delayed,currency FROM investment_quotes
         WHERE household_id=? AND asset_id=?`,
      )
      .get(householdId, lot.assetId) as
      | { source: string; delayed: number; currency: string }
      | undefined;
    assert.deepEqual({ ...storedQuote }, { source: "Gemini", delayed: 1, currency: "USD" });
    const quoteReceipt = inspection
      .prepare(
        `SELECT asset_id,mapping_revision,source_id FROM investment_market_quote_receipts
         WHERE household_id=?`,
      )
      .get(householdId) as
      | { asset_id: string; mapping_revision: number; source_id: string }
      | undefined;
    assert.deepEqual(
      { ...quoteReceipt },
      {
        asset_id: lot.assetId,
        mapping_revision: 1,
        source_id: "btc-usd-public-v1",
      },
    );
    assert.equal(
      Number(
        inspection
          .prepare(
            `SELECT COUNT(*) AS count FROM audit_events
             WHERE household_id=? AND action='investment-quote.appended'`,
          )
          .get(householdId)!.count,
      ),
      1,
    );
    const workflowTables = inspection
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table'
         AND (name LIKE '%workflow%' OR name='step_attempts')`,
      )
      .all() as { name: string }[];
    const persistedWorkflowData = workflowTables
      .map(({ name }) => {
        const table = name.replaceAll('"', '""');
        return JSON.stringify(inspection!.prepare(`SELECT * FROM "${table}"`).all());
      })
      .join("\n");
    assert.ok(workflowTables.length > 0);
    assert.equal(persistedWorkflowData.includes("6500000"), false);
    assert.equal(persistedWorkflowData.includes("65000.00"), false);
    inspection.close();
    inspection = undefined;
    storage.close();
    storage = openStorage({ path: databasePath });
    assert.equal(storage.getInvestmentBook(householdId).quotes.length, 1);
    const receipt = storage.investmentMarketMappings().get(householdId, lot.assetId);
    assert.equal(receipt?.revision, 1);
  } finally {
    inspection?.close();
    await runtime?.stop();
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("collector fences a mapping edited during fetch and restore hold prevents fetch", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-market-fence-"));
  const databasePath = join(directory, "app.sqlite");
  const storage = openStorage({ path: databasePath });
  let control: DatabaseSync | undefined;
  try {
    setup(storage);
    let markEntered!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => (markEntered = resolve));
    const blocked = new Promise<void>((resolve) => (release = resolve));
    let reads = 0;
    const collector = createInvestmentMarketCollector({
      storage,
      reader: {
        async read() {
          reads++;
          markEntered();
          await blocked;
          return observation();
        },
      } as never,
    });
    const collecting = collector();
    await entered;
    storage.investmentMarketMappings().save({
      householdId,
      assetId: lot.assetId,
      sourceId: "btc-usd-public-v1",
      currency: "USD",
      enabled: false,
      expectedRevision: 1,
      requestId: "btc-map-disable",
      actor: owner,
    });
    release();
    assert.deepEqual(await collecting, { collected: 0, failed: 0, skipped: 1 });
    assert.equal(storage.getInvestmentBook(householdId).quotes.length, 0);
    assert.equal(
      storage.investmentMarketMappings().collectionStatus(householdId, lot.assetId),
      null,
    );

    control = new DatabaseSync(databasePath);
    control
      .prepare("INSERT OR REPLACE INTO durable_runtime_state(key,blocked_until_ms) VALUES(?,?)")
      .run("restore-hold", Date.now() + 60_000);
    const heldCollector = createInvestmentMarketCollector({
      storage,
      reader: {
        async read() {
          reads++;
          return observation();
        },
      } as never,
    });
    assert.deepEqual(await heldCollector(), { collected: 0, failed: 0, skipped: 0 });
    assert.equal(reads, 1);
    assert.equal(storage.getInvestmentBook(householdId).quotes.length, 0);
  } finally {
    control?.close();
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test("failed market reads are sanitized in OpenWorkflow and do not create quote facts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yc-market-failure-"));
  const databasePath = join(directory, "app.sqlite");
  const storage = openStorage({ path: databasePath });
  let runtime: ReturnType<typeof createDurableWorkflowRuntime> | undefined;
  let inspection: DatabaseSync | undefined;
  try {
    setup(storage);
    const priorSuccess = new Date(Date.now() - 10_000).toISOString();
    storage.investmentMarketMappings().recordCollectionOutcome({
      householdId,
      assetId: lot.assetId,
      mappingRevision: 1,
      outcome: "succeeded",
      attemptedAt: priorSuccess,
    });
    const collector = createInvestmentMarketCollector({
      storage,
      reader: {
        async read() {
          throw new Error("private quote 65000.00 from https://internal.example/secret");
        },
      } as never,
    });
    const workflow = createInvestmentMarketWorkflow(collector);
    runtime = createDurableWorkflowRuntime({ databasePath, workflows: [workflow] });
    await runtime.start();
    const run = await enqueueInvestmentMarketCollection(runtime, workflow, Date.now());
    assert.deepEqual(await run.result(), { collected: 0, failed: 1, skipped: 0 });
    assert.equal(storage.getInvestmentBook(householdId).quotes.length, 0);
    const status = storage.investmentMarketMappings().collectionStatus(householdId, lot.assetId);
    assert.equal(status?.outcome, "failed");
    assert.equal(status?.lastSucceededAt, priorSuccess);
    assert.equal(status?.attemptedAt.includes("private quote"), false);
    assert.equal(workflow.spec.retryPolicy?.maximumAttempts, 1);
    await runtime.stop();
    runtime = undefined;
    inspection = new DatabaseSync(databasePath, { readOnly: true });
    const workflowTables = inspection
      .prepare(
        `SELECT name FROM sqlite_master WHERE type='table'
         AND (name LIKE '%workflow%' OR name='step_attempts')`,
      )
      .all() as { name: string }[];
    const persistedWorkflowData = workflowTables
      .map(({ name }) => {
        const table = name.replaceAll('"', '""');
        return JSON.stringify(inspection!.prepare(`SELECT * FROM "${table}"`).all());
      })
      .join("\n");
    assert.equal(persistedWorkflowData.includes("private quote"), false);
    assert.equal(persistedWorkflowData.includes("internal.example"), false);
    inspection.close();
    inspection = undefined;
  } finally {
    inspection?.close();
    await runtime?.stop();
    storage.close();
    await rm(directory, { recursive: true, force: true });
  }
});
