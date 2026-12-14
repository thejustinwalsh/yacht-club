import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";
import test from "node:test";
import { openStorage } from "./index.ts";
import { migrations } from "./migrations.ts";
import { PatchPlanningConflictError } from "./patch-planning.ts";
import type { PatchPlanningProposal } from "./patch-planning.ts";

const owner = { issuer: "https://access.example.test", subject: "synthetic-owner" };
const readOnly = { issuer: "https://access.example.test", subject: "synthetic-reader" };
const revisions = { goalPolicy: 3, householdStrategy: 8, setup: 4 } as const;

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-patch-planning-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  storage.createHousehold({ id: "household-a", name: "Synthetic household" });
  storage.createHousehold({ id: "household-b", name: "Other synthetic household" });
  const store = storage.patchPlanning();
  return { directory, storage, store, cleanup() { storage.close(); rmSync(directory, { recursive: true, force: true }); } };
}

function proposal(overrides: Record<string, unknown> = {}) {
  return {
    proposalId: "proposal-1", requestId: "create-request-1", householdId: "household-a",
    proposer: readOnly, sessionId: "session-1", sourceRevisions: revisions,
    action: { kind: "goal", operation: "create", resourceId: "goal-rainy-day", record: { id: "goal-rainy-day", label: "Emergency reserve", target: { currency: "USD", minor: "100000" }, targetOn: null, priority: 1, source: "household-proposal" } },
    createdAt: "2026-10-12T12:00:00.000Z", ...overrides,
  } as const;
}

test("persists immutable proposals from read-only members with household and session binding", () => {
  const f = fixture();
  try {
    assert.deepEqual(f.storage.migrationVersions(), migrations.map(({ version }) => version));
    const saved = f.store.createProposal(proposal());
    assert.equal(saved.proposal.status, "pending");
    assert.deepEqual(saved.proposal.proposer, readOnly);
    assert.equal(saved.proposal.sessionId, "session-1");
    assert.equal(f.store.createProposal(proposal({ proposalId: "new-random-retry-id" })).proposal.id, "proposal-1");
    assert.equal(f.store.createProposal(proposal({ proposalId: "new-random-retry-id" })).replayed, true);
    assert.throws(() => f.store.createProposal(proposal({ action: { ...proposal().action, record: { ...proposal().action.record, targetMinor: "200000" } } })), PatchPlanningConflictError);
    assert.equal(f.store.getProposal("household-b", "proposal-1"), null);
    assert.equal(f.store.listProposals("household-a", "pending").length, 1);
    assert.throws(() => f.store.decideProposal({
      householdId: "household-a", proposalId: "proposal-1", requestId: "apply-1", decision: "apply",
      reviewer: owner, decidedAt: "2026-10-12T12:01:00.000Z", expectedSourceRevisions: { ...revisions, setup: 5 },
      apply: () => ({ saved: true }),
    }), /source revisions changed/);
    const database = new DatabaseSync(join(f.directory, "household.sqlite"));
    try {
      assert.throws(() => database.prepare("UPDATE patch_planning_proposals SET payload_json='{}' WHERE id='proposal-1'").run(), /immutable/);
    assert.throws(() => database.prepare("DELETE FROM patch_planning_proposals WHERE id='proposal-1'").run(), /permanent/);
    } finally { database.close(); }
    const reopened = openStorage({ path: join(f.directory, "household.sqlite") });
    try {
      assert.deepEqual(reopened.patchPlanning().getProposal("household-a", "proposal-1"), saved.proposal);
      assert.deepEqual(reopened.patchPlanning().listProposals("household-b"), []);
    } finally { reopened.close(); }
  } finally { f.cleanup(); }
});

test("apply callback, decision status, audit, and permanent replay receipt commit atomically", () => {
  const f = fixture();
  try {
    f.store.createProposal(proposal());
    const decide = (requestId: string, apply: (record: PatchPlanningProposal) => unknown) => f.store.decideProposal({
      householdId: "household-a", proposalId: "proposal-1", requestId, decision: "apply", reviewer: owner,
      decidedAt: "2026-10-12T12:02:00.000Z", expectedSourceRevisions: revisions,
      apply: (record) => apply(record),
    });
    assert.throws(() => decide("apply-failed", () => { throw new Error("synthetic save failure"); }), /synthetic save failure/);
    assert.equal(f.store.getProposal("household-a", "proposal-1")?.status, "pending");
    let writes = 0;
    const applied = decide("apply-success", (savedProposal) => { writes += 1; return { id: savedProposal.action.resourceId, revision: 9 }; });
    assert.equal(applied.proposal.status, "applied");
    assert.deepEqual(applied.result, { id: "goal-rainy-day", revision: 9 });
    const replay = decide("apply-success", () => { writes += 1; return {}; });
    assert.equal(replay.replayed, true);
    assert.equal(writes, 1);
    assert.throws(() => f.store.decideProposal({
      householdId: "household-a", proposalId: "proposal-1", requestId: "apply-success", decision: "reject", reviewer: owner,
      decidedAt: "2026-10-12T12:02:01.000Z", expectedSourceRevisions: revisions,
    }), PatchPlanningConflictError);
    assert.equal(f.store.listProposals("household-a", "applied").length, 1);
    assert.equal(f.storage.forHousehold("household-a").listAuditEvents().filter((event) => event.entityType === "patch_planning_proposal").length, 2);
  } finally { f.cleanup(); }
});

test("two independent SQLite connections can only apply one pending proposal", async () => {
  const f = fixture();
  const workers: Worker[] = [];
  try {
    f.store.createProposal({ ...proposal(), proposalId: "proposal-race", requestId: "race-create" });
    for (const workerId of ["a", "b"]) {
      workers.push(new Worker(new URL("./patch-planning-race-worker.ts", import.meta.url), {
        workerData: { path: join(f.directory, "household.sqlite"), workerId },
      }));
    }
    const message = (worker: Worker) => new Promise<Record<string, unknown>>((resolve, reject) => {
      worker.once("message", (value) => resolve(value as Record<string, unknown>));
      worker.once("error", reject);
    });
    const ready = await Promise.all(workers.map(message));
    assert.deepEqual(ready, [{ ready: true }, { ready: true }]);
    const results = Promise.all(workers.map(message));
    for (const worker of workers) worker.postMessage("decide");
    const decisions = await results;
    assert.equal(decisions.filter((item) => item.status === "applied").length, 1);
    assert.equal(decisions.filter((item) => item.error === "PatchPlanningConflictError").length, 1);
    assert.equal(f.store.getProposal("household-a", "proposal-race")?.status, "applied");
    assert.equal(f.storage.forHousehold("household-a").listAuditEvents().filter((event) => event.entityType === "patch_planning_proposal" && event.entityId === "proposal-race").length, 2);
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
    f.cleanup();
  }
});

test("Patch edit grants are exact, session-bound, expiring, revocable, and household isolated", () => {
  const f = fixture();
  try {
    const issue = f.store.issueGrant({
      grantId: "grant-1", requestId: "grant-request", householdId: "household-a", user: owner,
      sessionId: "session-1", resourceKeys: ["goal:goal-rainy-day:update", "goal:goal-rainy-day:update"],
      createdAt: "2026-10-12T12:00:00.000Z", expiresAt: "2026-10-12T12:30:00.000Z",
    });
    assert.equal(issue.grant.resourceKeys.length, 1);
    assert.equal(f.store.issueGrant({
      grantId: "new-random-retry-id", requestId: "grant-request", householdId: "household-a", user: owner,
      sessionId: "session-1", resourceKeys: ["goal:goal-rainy-day:update"],
      createdAt: "2026-10-12T12:00:00.000Z", expiresAt: "2026-10-12T12:30:00.000Z",
    }).replayed, true);
    const query = { householdId: "household-a", user: owner, sessionId: "session-1", resourceKey: "goal:goal-rainy-day:update", now: "2026-10-12T12:29:59.000Z" };
    assert.ok(f.store.findActiveGrant(query));
    assert.equal(f.store.findActiveGrant({ ...query, sessionId: "different-session" }), null);
    assert.equal(f.store.findActiveGrant({ ...query, householdId: "household-b" }), null);
    assert.equal(f.store.findActiveGrant({ ...query, resourceKey: "goal:goal-other:update" }), null);
    assert.equal(f.store.findActiveGrant({ ...query, now: "2026-10-12T12:30:00.000Z" }), null);
    assert.throws(() => f.store.issueGrant({
      grantId: "too-long", requestId: "too-long-request", householdId: "household-a", user: owner,
      sessionId: "session-1", resourceKeys: ["goal:*:update"],
      createdAt: "2026-10-12T12:00:00.000Z", expiresAt: "2026-10-12T12:30:00.000Z",
    }), /resource key/);
    assert.throws(() => f.store.issueGrant({
      grantId: "too-late", requestId: "too-late-request", householdId: "household-a", user: owner,
      sessionId: "session-1", resourceKeys: ["goal:goal-rainy-day:update"],
      createdAt: "2026-10-12T12:00:00.000Z", expiresAt: "2026-10-12T14:01:00.000Z",
    }), /30-minute/);
    const revoked = f.store.revokeGrant({ grantId: "grant-1", requestId: "revoke-request", householdId: "household-a", user: owner, sessionId: "session-1", revokedAt: "2026-10-12T12:10:00.000Z" });
    assert.equal(revoked.revokedAt, "2026-10-12T12:10:00.000Z");
    assert.equal(f.store.revokeGrant({ grantId: "grant-1", requestId: "revoke-request", householdId: "household-a", user: owner, sessionId: "session-1", revokedAt: "2026-10-12T12:11:00.000Z" }).revokedAt, "2026-10-12T12:10:00.000Z");
    assert.equal(f.store.findActiveGrant(query), null);
  } finally { f.cleanup(); }
});
