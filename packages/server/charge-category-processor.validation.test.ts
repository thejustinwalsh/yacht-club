import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import type { PatchModelConfig } from "../agent/pi-durable-runtime.ts";
import { ProviderObservationsStore } from "../storage/provider-observations.ts";
import { openStorage } from "../storage/index.ts";
import { createChargeCategoryProcessor } from "./charge-category-processor.ts";
import { createSpendingService } from "./spending-service.ts";

const issuer = "https://synthetic.example";
const owner = { issuer, subject: "owner" };
const observationTime = "2026-10-14T12:00:00.000Z";
type MerchantInput = Readonly<{ id: string; description: string; amount?: string }>;

function fixture(transactions: readonly MerchantInput[]) {
  const directory = mkdtempSync(join(tmpdir(), "yc-category-processor-validation-"));
  const path = join(directory, "shared.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: "home", name: "Synthetic household" });
  storage.bootstrapMembership({ householdId: "home", ...owner, role: "owner", actor: owner });
  storage.forHousehold("home").createAccount({
    id: "card",
    name: "Synthetic card",
    kind: "credit",
    currency: "USD",
    actor: owner,
  });
  storage.householdStrategy().saveSnapshot({
    householdId: "home",
    currency: "USD",
    allocations: [],
    categories: [
      { id: "food", label: "Food" },
      { id: "home", label: "Home" },
    ],
    expectedRevision: 0,
    requestId: "strategy-1",
    actor: { ...owner, role: "owner" },
  });
  const database = (storage as unknown as { database: DatabaseSync }).database;
  database
    .prepare("INSERT INTO provider_connections VALUES(?,?,?,?,?,?,?,?,?)")
    .run(
      "home",
      "local",
      "simplefin",
      "a".repeat(64),
      "connected",
      "synthetic",
      observationTime,
      observationTime,
      null,
    );
  const provider = new ProviderObservationsStore(database);
  const epoch = (value: string) => Math.floor(Date.parse(value) / 1000);
  provider.saveSnapshot({
    householdId: "home",
    localConnectionId: "local",
    snapshotId: "snapshot-1",
    observedAt: observationTime,
    accounts: {
      connections: [{ connectionId: "institution", name: "Synthetic institution" }],
      errors: [],
      accounts: [
        {
          id: "provider-card",
          connectionId: "institution",
          name: "Synthetic card",
          currency: "USD",
          balance: "0.00",
          balanceDate: epoch(observationTime),
          metadata: {},
          transactions: transactions.map((item, index) => ({
            id: item.id,
            amount: item.amount ?? "-12.00",
            posted: epoch(`2026-10-${String(index + 1).padStart(2, "0")}T12:00:00Z`),
            pending: false,
            description: item.description,
          })),
        },
      ],
    },
  });
  storage.providerAccountMappings(owner).saveMapping({
    householdId: "home",
    localConnectionId: "local",
    providerConnectionId: "institution",
    providerAccountId: "provider-card",
    ledgerAccountId: "card",
    currency: "USD",
    sourceSnapshotId: "snapshot-1",
    observedAt: observationTime,
    mappedAt: observationTime,
    expectedRevision: 0,
    requestId: "mapping-1",
  });
  const imported = storage.commitProviderLedgerImport(
    {
      householdId: "home",
      localConnectionId: "local",
      providerConnectionId: "institution",
      providerAccountId: "provider-card",
      snapshotId: "snapshot-1",
      mappingRevision: 1,
      requestId: "import-1",
      approvals: transactions.map((item) => ({
        providerTransactionId: item.id,
        revision: 1,
        classification: "purchase" as const,
      })),
    },
    owner,
  );
  const sourceIds = imported.importedSourceIds;
  const verifier = {
    authenticate: async (token: string) => {
      if (token !== "owner") throw new Error("invalid synthetic access token");
      return owner;
    },
  };
  const spending = createSpendingService({
    storage,
    verifier,
    now: () => new Date(observationTime),
  });
  return {
    directory,
    path,
    storage,
    database,
    spending,
    sourceIds,
    async enableAutomation() {
      await spending.automation("owner", "home", true);
    },
    jobs() {
      return storage.chargeCategoryJobs();
    },
    close() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function claimed(f: ReturnType<typeof fixture>, sourceId: string) {
  const jobs = f.jobs();
  const job = jobs.enqueue({
    householdId: "home",
    sourceId,
    sourceRevision: 1,
    ruleVersion: "rules-v1",
    modelVersion: "model-v1",
  });
  const claim = jobs.claim(job.jobId);
  assert.ok(claim);
  return { jobs, job, claim: claim! };
}

function leaseContext(jobs: ReturnType<ReturnType<typeof fixture>["jobs"]>) {
  return {
    withCurrentLease: <T>(claim: Parameters<typeof jobs.withCurrentLease>[0], commit: () => T) =>
      jobs.withCurrentLease(claim, Date.now(), commit),
  };
}

const model: PatchModelConfig = {
  baseUrl: "https://model.invalid/v1",
  model: "synthetic-classifier",
  apiKey: "synthetic-key",
  maxTokens: 256,
};
function response(content: unknown) {
  return new Response(
    JSON.stringify({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

test("confirmed merchant learning is atomic and deterministic matches avoid model calls", async () => {
  const f = fixture([
    { id: "known", description: "Cafe*Market #14" },
    { id: "repeat", description: "CAFÉ MARKET 14" },
  ]);
  try {
    await f.spending.assign("owner", "home", {
      action: "assign",
      sourceId: f.sourceIds[0]!,
      sourceRevision: 1,
      expectedRevision: null,
      categoryId: "food",
      requestId: "learn-cafe",
      learnMerchantRule: true,
    });
    const rules = f.storage.chargeCategories().listMerchantRules("home");
    assert.equal(rules.length, 1);
    assert.equal(rules[0]?.merchantKey, "cafe market 14");
    assert.equal(
      f.database
        .prepare(
          "SELECT count(*) AS count FROM charge_category_assignment_requests WHERE request_id=?",
        )
        .get("learn-cafe")?.count,
      1,
    );

    await f.enableAutomation();
    const { claim, jobs } = claimed(f, f.sourceIds[1]!);
    let modelCalls = 0;
    const process = createChargeCategoryProcessor({
      storage: f.storage,
      readModel: () => model,
      fetch: async () => {
        modelCalls++;
        return response([]);
      },
    });
    const decisions = await process([claim], leaseContext(jobs));
    assert.deepEqual(decisions, [{ jobId: claim.jobId, outcome: "categorized" }]);
    assert.equal(modelCalls, 0);
    assert.equal(
      f.storage
        .chargeCategories()
        .getCurrent({ householdId: "home", sourceId: f.sourceIds[1]!, sourceRevision: 1 })
        ?.provenance,
      "rule",
    );
  } finally {
    f.close();
  }
});

test("unresolved purchases reach one bounded model batch and strict output assigns only allowed categories", async () => {
  const f = fixture([
    { id: "one", description: "Synthetic Merchant One" },
    { id: "two", description: "Synthetic Merchant Two" },
  ]);
  try {
    await f.enableAutomation();
    const first = claimed(f, f.sourceIds[0]!);
    const second = claimed(f, f.sourceIds[1]!);
    let calls = 0;
    let requestBody: any;
    const process = createChargeCategoryProcessor({
      storage: f.storage,
      readModel: () => model,
      fetch: async (_url, init) => {
        calls++;
        requestBody = JSON.parse(String(init?.body));
        return response([
          { sourceId: first.claim.sourceId, sourceRevision: 1, categoryId: "food" },
          { sourceId: second.claim.sourceId, sourceRevision: 1, categoryId: "home" },
        ]);
      },
    });
    const result = await process([first.claim, second.claim], leaseContext(first.jobs));
    assert.equal(calls, 1);
    assert.equal(requestBody.messages[1].content.includes("Synthetic Merchant One"), true);
    assert.equal(requestBody.messages[1].content.includes('"categories"'), true);
    assert.ok(result.every((item) => "outcome" in item && item.outcome === "categorized"));
    assert.deepEqual(
      f.sourceIds.map(
        (sourceId) =>
          f.storage
            .chargeCategories()
            .getCurrent({ householdId: "home", sourceId, sourceRevision: 1 })?.provenance,
      ),
      ["model", "model"],
    );
  } finally {
    f.close();
  }
});

test("malformed and unknown-category model output fails closed without creating assignments", async () => {
  for (const output of [
    [{ sourceId: "one", sourceRevision: 1, categoryId: "food", extra: "not permitted" }],
    [{ sourceId: "one", sourceRevision: 1, categoryId: "not-a-household-category" }],
  ]) {
    const f = fixture([{ id: "one", description: "Synthetic Unresolved Merchant" }]);
    try {
      await f.enableAutomation();
      const { claim, jobs } = claimed(f, f.sourceIds[0]!);
      const process = createChargeCategoryProcessor({
        storage: f.storage,
        readModel: () => model,
        fetch: async () => response(output),
      });
      const result = await process([claim], leaseContext(jobs));
      assert.deepEqual(result, [{ jobId: claim.jobId, failureCode: "model_unavailable" }]);
      assert.equal(
        f.storage
          .chargeCategories()
          .getCurrent({ householdId: "home", sourceId: f.sourceIds[0]!, sourceRevision: 1 }),
        null,
      );
    } finally {
      f.close();
    }
  }
});

test("revoking opt-in during a model request prevents the suggestion from applying", async () => {
  const f = fixture([{ id: "one", description: "Synthetic Unresolved Merchant" }]);
  try {
    await f.enableAutomation();
    const { claim, jobs } = claimed(f, f.sourceIds[0]!);
    let finish!: (result: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const process = createChargeCategoryProcessor({
      storage: f.storage,
      readModel: () => model,
      fetch: async () => pendingResponse,
    });
    const running = process([claim], leaseContext(jobs));
    await new Promise((resolve) => setImmediate(resolve));
    await f.spending.automation("owner", "home", false);
    finish(response([{ sourceId: claim.sourceId, sourceRevision: 1, categoryId: "food" }]));
    assert.deepEqual(await running, [{ jobId: claim.jobId, outcome: "abstained" }]);
    assert.equal(
      f.storage
        .chargeCategories()
        .getCurrent({ householdId: "home", sourceId: claim.sourceId, sourceRevision: 1 }),
      null,
    );
  } finally {
    f.close();
  }
});

test("a human correction made while classification is pending remains authoritative", async () => {
  const f = fixture([{ id: "one", description: "Synthetic Unresolved Merchant" }]);
  try {
    await f.enableAutomation();
    const { claim, jobs } = claimed(f, f.sourceIds[0]!);
    let finish!: (result: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const process = createChargeCategoryProcessor({
      storage: f.storage,
      readModel: () => model,
      fetch: async () => pendingResponse,
    });
    const running = process([claim], leaseContext(jobs));
    await new Promise((resolve) => setImmediate(resolve));
    await f.spending.assign("owner", "home", {
      action: "assign",
      sourceId: claim.sourceId,
      sourceRevision: 1,
      expectedRevision: null,
      categoryId: "home",
      requestId: "human-during-model",
      learnMerchantRule: false,
    });
    finish(response([{ sourceId: claim.sourceId, sourceRevision: 1, categoryId: "food" }]));
    assert.deepEqual(await running, [{ jobId: claim.jobId, outcome: "stale" }]);
    const assignment = f.storage
      .chargeCategories()
      .getCurrent({ householdId: "home", sourceId: claim.sourceId, sourceRevision: 1 });
    assert.equal(assignment?.categoryId, "home");
    assert.equal(assignment?.provenance, "human");
  } finally {
    f.close();
  }
});

test("a provider source superseded during classification cannot receive a stale assignment", async () => {
  const f = fixture([{ id: "one", description: "Synthetic Unresolved Merchant" }]);
  try {
    await f.enableAutomation();
    const { claim, jobs } = claimed(f, f.sourceIds[0]!);
    let finish!: (result: Response) => void;
    const pendingResponse = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const process = createChargeCategoryProcessor({
      storage: f.storage,
      readModel: () => model,
      fetch: async () => pendingResponse,
    });
    const running = process([claim], leaseContext(jobs));
    await new Promise((resolve) => setImmediate(resolve));
    f.storage.importLedger({
      householdId: "home",
      actor: owner,
      pairs: [],
      transactions: [
        {
          sourceId: "replacement",
          accountId: "card",
          postedAt: observationTime,
          amount: { currency: "USD", minor: "-1200" },
          status: "posted",
          classification: "purchase",
          supersedesSourceId: claim.sourceId,
        },
      ],
    });
    finish(response([{ sourceId: claim.sourceId, sourceRevision: 1, categoryId: "food" }]));
    assert.deepEqual(await running, [{ jobId: claim.jobId, outcome: "stale" }]);
    assert.equal(
      f.storage
        .chargeCategories()
        .getCurrent({ householdId: "home", sourceId: claim.sourceId, sourceRevision: 1 }),
      null,
    );
  } finally {
    f.close();
  }
});
