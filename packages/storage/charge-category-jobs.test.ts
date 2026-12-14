import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { CHARGE_CATEGORY_JOBS_SCHEMA_SQL, ChargeCategoryJobStore } from "./charge-category-jobs.ts";

function fixture(options: ConstructorParameters<typeof ChargeCategoryJobStore>[1] = {}) {
  const database = new DatabaseSync(":memory:");
  database.exec(CHARGE_CATEGORY_JOBS_SCHEMA_SQL);
  let sequence = 0;
  const store = new ChargeCategoryJobStore(database, {
    ...options,
    createLeaseId: options.createLeaseId ?? (() => `opaque-${++sequence}`),
  });
  return { database, store };
}

const identity = {
  householdId: "household-1",
  sourceId: "ledger-source-1",
  sourceRevision: 1 as const,
  ruleVersion: "rules-4",
  modelVersion: null,
};

test("keeps a permanent receipt keyed by household, canonical source revision, rule and model versions", () => {
  const { database, store } = fixture();
  try {
    const first = store.enqueue(identity, 100);
    const replay = store.enqueue(identity, 200);
    const modelEnabled = store.enqueue({ ...identity, modelVersion: "local-model-v7" }, 200);
    assert.equal(first.jobId, replay.jobId);
    assert.equal(replay.createdAt, 100);
    assert.notEqual(modelEnabled.jobId, first.jobId);
    assert.equal(store.progress(identity.householdId).pending, 2);
    assert.throws(
      () => store.enqueue({ ...identity, sourceRevision: 2 as never }, 300),
      /revision 1/,
    );
    assert.equal(database.prepare("SELECT count(*) AS n FROM charge_category_jobs").get()?.n, 2);
  } finally {
    database.close();
  }
});

test("expired leases are fenced, replayed with a new dispatch generation, and old commits are rejected", () => {
  const { database, store } = fixture();
  try {
    const queued = store.enqueue(identity, 1_000);
    const oldClaim = store.claim(queued.jobId, 1_000, 1_000);
    assert.ok(oldClaim);
    const reclaimed = store.pending(2_000, 10);
    assert.equal(reclaimed.length, 1);
    assert.equal(reclaimed[0]?.state, "retry");
    assert.equal(reclaimed[0]?.dispatchGeneration, 1);
    assert.equal(
      store.withCurrentLease(oldClaim, 2_000, () => "must not commit"),
      null,
    );

    const newClaim = store.claim(queued.jobId, 2_000, 1_000);
    assert.ok(newClaim);
    assert.ok(newClaim.fencingToken > oldClaim.fencingToken);
    assert.equal(
      store.withCurrentLease(oldClaim, 2_001, () => "stale"),
      null,
    );
    assert.equal(
      store.withCurrentLease(newClaim, 2_001, () => "current"),
      "current",
    );
    assert.equal(store.complete(newClaim, "categorized", 2_001), true);
    assert.equal(store.complete(newClaim, "categorized", 2_002), false);
    assert.equal(store.enqueue(identity, 99_000).jobId, queued.jobId);
    assert.equal(store.progress(identity.householdId).completed, 1);
    assert.equal(
      database.prepare("SELECT fencing_token FROM charge_category_jobs").get()?.fencing_token,
      2,
    );
  } finally {
    database.close();
  }
});

test("uses bounded exponential retries and keeps exhausted and abstained work in the review queue", () => {
  const { database, store } = fixture({
    maxAttempts: 2,
    baseRetryDelayMs: 100,
    maxRetryDelayMs: 500,
  });
  try {
    const queued = store.enqueue(identity, 10_000);
    const one = store.claim(queued.jobId, 10_000, 10_000);
    assert.ok(one);
    assert.deepEqual(store.fail(one, "model_unavailable", 10_001), {
      accepted: true,
      state: "retry",
      availableAt: 10_101,
    });
    assert.equal(store.get(queued.jobId)?.dispatchGeneration, 1);
    assert.equal(store.pending(10_100).length, 0);
    const two = store.claim(queued.jobId, 10_101, 10_000);
    assert.ok(two);
    assert.deepEqual(store.fail(two, "model_unavailable", 10_102), {
      accepted: true,
      state: "review",
      availableAt: 10_102,
    });
    assert.equal(store.get(queued.jobId)?.dispatchGeneration, 2);
    const abstention = store.enqueue({ ...identity, sourceId: "ledger-source-2" }, 10_103);
    const claim = store.claim(abstention.jobId, 10_103, 10_000);
    assert.ok(claim);
    assert.equal(store.complete(claim, "abstained", 10_104), true);
    assert.equal(store.listReview(identity.householdId).length, 2);
    assert.deepEqual(store.progress(identity.householdId), {
      pending: 0,
      running: 0,
      retry: 0,
      completed: 0,
      review: 2,
      stale: 0,
    });
    const persisted = JSON.stringify(
      database.prepare("SELECT * FROM charge_category_jobs ORDER BY source_id").all(),
    );
    assert.equal(persisted.includes("model_unavailable"), true);
    assert.equal(persisted.includes("merchant"), false);
    assert.equal(persisted.includes("prompt"), false);
  } finally {
    database.close();
  }
});

test("rejects invalid lease-guarded asynchronous commits and malformed IDs", () => {
  const { database, store } = fixture();
  try {
    const queued = store.enqueue(identity, 1);
    const claim = store.claim(queued.jobId, 1, 1_000);
    assert.ok(claim);
    assert.throws(() => store.withCurrentLease(claim, 2, () => Promise.resolve()), /synchronous/);
    assert.throws(() => store.get("bad\ninput"), /Job id/);
    assert.equal(store.get(queued.jobId)?.state, "running");
  } finally {
    database.close();
  }
});

test("human category resolution completes all open receipts and fences an in-flight classifier", () => {
  const { database, store } = fixture();
  try {
    const pending = store.enqueue(
      { ...identity, sourceId: "human-source", ruleVersion: "rules-1" },
      1_000,
    );
    const retry = store.enqueue(
      { ...identity, sourceId: "human-source", ruleVersion: "rules-2" },
      1_000,
    );
    const running = store.enqueue(
      { ...identity, sourceId: "human-source", ruleVersion: "rules-3" },
      1_000,
    );
    const retryClaim = store.claim(retry.jobId, 1_000, 10_000);
    assert.ok(retryClaim);
    assert.equal(store.fail(retryClaim, "model_unavailable", 1_001).state, "retry");
    const runningClaim = store.claim(running.jobId, 1_001, 10_000);
    assert.ok(runningClaim);

    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "human-source",
          sourceRevision: 1,
          categorized: true,
        },
        1_002,
      ),
      3,
    );
    assert.equal(
      store.withCurrentLease(runningClaim, 1_003, () => "stale model write"),
      null,
    );
    assert.equal(store.complete(runningClaim, "categorized", 1_003), false);
    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "human-source",
          sourceRevision: 1,
          categorized: true,
        },
        1_004,
      ),
      0,
    );
    assert.deepEqual(
      [pending, retry, running].map((job) => store.get(job.jobId)?.state),
      ["completed", "completed", "completed"],
    );
    assert.deepEqual(store.progress(identity.householdId), {
      pending: 0,
      running: 0,
      retry: 0,
      completed: 3,
      review: 0,
      stale: 0,
    });
    assert.equal(
      database.prepare("SELECT SUM(fencing_token) AS n FROM charge_category_jobs").get()?.n,
      5,
    );
  } finally {
    database.close();
  }
});

test("an unassigned human reset parks open work for review and never forces an automatic retry", () => {
  const { database, store } = fixture();
  try {
    const pending = store.enqueue(
      { ...identity, sourceId: "reset-source", ruleVersion: "rules-1" },
      10_000,
    );
    const retry = store.enqueue(
      { ...identity, sourceId: "reset-source", ruleVersion: "rules-2" },
      10_000,
    );
    const running = store.enqueue(
      { ...identity, sourceId: "reset-source", ruleVersion: "rules-3" },
      10_000,
    );
    const retryClaim = store.claim(retry.jobId, 10_000, 10_000);
    assert.ok(retryClaim);
    store.fail(retryClaim, "model_unavailable", 10_001);
    const runningClaim = store.claim(running.jobId, 10_001, 10_000);
    assert.ok(runningClaim);

    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "reset-source",
          sourceRevision: 1,
          categorized: false,
        },
        10_002,
      ),
      3,
    );
    assert.equal(store.pending(99_999).length, 0);
    assert.equal(
      store.withCurrentLease(runningClaim, 10_003, () => "stale model write"),
      null,
    );
    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "reset-source",
          sourceRevision: 1,
          categorized: false,
        },
        10_004,
      ),
      0,
    );
    assert.deepEqual(
      [pending, retry, running].map((job) => store.get(job.jobId)?.state),
      ["review", "review", "review"],
    );
    assert.equal(store.listReview(identity.householdId).length, 3);
    assert.deepEqual(store.progress(identity.householdId), {
      pending: 0,
      running: 0,
      retry: 0,
      completed: 0,
      review: 3,
      stale: 0,
    });
    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "reset-source",
          sourceRevision: 1,
          categorized: true,
        },
        100_000,
      ),
      3,
    );
    assert.equal(store.progress(identity.householdId).review, 0);
    assert.equal(store.progress(identity.householdId).completed, 3);
    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "reset-source",
          sourceRevision: 1,
          categorized: false,
        },
        100_001,
      ),
      3,
    );
    assert.equal(store.pending(200_000).length, 0);
    assert.equal(store.progress(identity.householdId).review, 3);
    assert.equal(
      store.resolveHumanReview(
        {
          householdId: identity.householdId,
          sourceId: "reset-source",
          sourceRevision: 1,
          categorized: false,
        },
        100_002,
      ),
      0,
    );
  } finally {
    database.close();
  }
});
