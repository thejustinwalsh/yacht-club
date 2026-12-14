import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { createPatchPlanningHandler } from "./patch-planning-handler.ts";
import {
  createPatchPlanningService,
  PatchPlanningAuthorizationError,
} from "../server/patch-planning-service.ts";
import { createPatchPlanningSources } from "../server/patch-planning-sources.ts";
import { createSetupService } from "../server/setup-service.ts";
import { createHouseholdStrategyService } from "../server/household-strategy-service.ts";
import { createGoalPolicyService } from "../server/goal-policy-service.ts";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import { openStorage } from "../storage/index.ts";
import type { VerifiedAccessIdentity } from "../security/access.ts";
import type { PatchPlanningSourceRevisions } from "../agent/patch-planning-contract.ts";

const origin = "https://yacht.example";
const householdId = "synthetic-http-planning";
const issuer = "https://access.example.test";
const owner = { issuer, subject: "synthetic-owner" } as const;
const reader = { issuer, subject: "synthetic-reader" } as const;
const editor = { issuer, subject: "synthetic-editor" } as const;
const initialRevisions = { goalPolicy: 1, householdStrategy: null, setup: 1 } as const;
function goal(id: string, label: string) {
  return {
    id,
    label,
    target: { currency: "USD", minor: "250000" },
    targetOn: "2027-06-01",
    priority: 1,
    source: "household-proposal",
  };
}

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-patch-http-validation-"));
  const path = join(directory, "synthetic.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: householdId, name: "Synthetic household" });
  for (const [identity, role] of [
    [owner, "owner"],
    [reader, "read-only"],
    [editor, "editor"],
  ] as const)
    storage.bootstrapMembership({ householdId, ...identity, role, actor: owner });
  storage.saveSetupDraft({
    householdId,
    draft: parseSetupDraft({
      baseCurrency: { status: "known", value: "USD" },
      householdTimeZone: { status: "known", value: "Etc/UTC" },
      asOfOn: { status: "known", value: "2026-10-12" },
      availableFunds: { status: "not-entered" },
      incomeSources: { status: "not-entered" },
      obligations: {
        status: "known",
        value: [
          {
            id: "obligation-rent",
            label: "Housing payment",
            amount: { status: "known", value: { currency: "USD", minor: "120000" } },
            schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
            nextDueOn: "2026-11-01",
            essential: true,
          },
        ],
      },
      emptyObligationsAcknowledged: false,
    }),
    expectedRevision: 0,
    requestId: "seed-setup",
    actor: owner,
  });
  storage.goalPolicies().saveSnapshot({
    householdId,
    asOfOn: "2026-10-12",
    goals: [],
    reserves: [],
    coverageInputs: [],
    expectedRevision: 0,
    requestId: "seed-goals",
    actor: { ...owner, role: "owner" },
  });
  const identities = new Map<string, VerifiedAccessIdentity>([
    ["owner-token", owner],
    ["reader-token", reader],
    ["editor-token", editor],
  ]);
  const verifier = {
    async authenticate(token: string) {
      const identity = identities.get(token);
      if (!identity) throw new Error("Unknown synthetic token.");
      return identity;
    },
  };
  const setupService = createSetupService({ verifier, store: storage });
  const householdStrategyService = createHouseholdStrategyService({
    verifier,
    store: storage.householdStrategy(),
    references: () => ({ targetExists: () => true, incomeSourceExists: () => true }),
  });
  const goalPolicyService = createGoalPolicyService({ verifier, store: storage.goalPolicies() });
  const sources = createPatchPlanningSources({
    storage,
    setupService,
    householdStrategyService,
    goalPolicyService,
    now: () => new Date("2026-10-12T12:00:00.000Z"),
  });
  const sessions = new Map([
    [
      "101",
      {
        id: "101",
        householdId,
        issuer,
        subject: owner.subject,
        startedAt: Date.parse("2026-10-12T12:00:00Z"),
        lastActivityAt: Date.parse("2026-10-12T12:00:00Z"),
        ended: false,
      },
    ],
    [
      "102",
      {
        id: "102",
        householdId,
        issuer,
        subject: reader.subject,
        startedAt: Date.parse("2026-10-12T12:00:00Z"),
        lastActivityAt: Date.parse("2026-10-12T12:00:00Z"),
        ended: false,
      },
    ],
    [
      "103",
      {
        id: "103",
        householdId,
        issuer,
        subject: editor.subject,
        startedAt: Date.parse("2026-10-12T12:00:00Z"),
        lastActivityAt: Date.parse("2026-10-12T12:00:00Z"),
        ended: false,
      },
    ],
  ]);
  const humanControls = new WeakSet<object>();
  const service = createPatchPlanningService({
    verifier,
    storage,
    sources,
    sessions: {
      resume: (id, identity) => {
        const session = sessions.get(id);
        return session && session.issuer === identity.issuer && session.subject === identity.subject
          ? session
          : null;
      },
      isActive: (id, identity, targetHousehold) => {
        const session = sessions.get(id);
        return Boolean(
          session &&
          !session.ended &&
          session.householdId === targetHousehold &&
          session.issuer === identity.issuer &&
          session.subject === identity.subject,
        );
      },
    },
    now: () => new Date("2026-10-12T12:00:00.000Z"),
    verifyHumanControl: (auth) => humanControls.has(auth),
  });
  return {
    directory,
    path,
    storage,
    service,
    humanControls,
    handler: createPatchPlanningHandler({
      service,
      householdId,
      applicationOrigin: origin,
      humanControls,
    }),
    close() {
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function request(
  token: string,
  body: unknown,
  options: { origin?: string; contentType?: string; raw?: string } = {},
) {
  return new Request(`${origin}/api/assistant/planning`, {
    method: "POST",
    headers: {
      origin: options.origin ?? origin,
      "content-type": options.contentType ?? "application/json",
      "cf-access-jwt-assertion": token,
    },
    body: options.raw ?? JSON.stringify(body),
  });
}

async function propose(f: ReturnType<typeof fixture>, requestId: string, resourceId: string) {
  return f.service.propose({
    accessToken: "reader-token",
    conversationId: "102",
    input: {
      requestId,
      expectedSourceRevisions: currentRevisions(f.storage),
      action: {
        kind: "goal",
        operation: "create",
        resourceId,
        record: goal(resourceId, "Synthetic goal"),
      },
    },
  });
}
function currentRevisions(storage: ReturnType<typeof openStorage>) {
  return {
    goalPolicy: storage.goalPolicies().latestSnapshot(householdId)?.revision ?? null,
    householdStrategy: storage.householdStrategy().latestSnapshot(householdId)?.revision ?? null,
    setup: storage.getSetupDraft(householdId)?.revision ?? null,
  };
}
function applyBody(
  requestId: string,
  proposalId: string,
  revisions: PatchPlanningSourceRevisions = currentRevisionsForInitial(),
) {
  return { action: "apply", input: { requestId, proposalId, expectedSourceRevisions: revisions } };
}
function currentRevisionsForInitial() {
  return initialRevisions;
}

test("HTTP boundary rejects wrong origin, media type, oversized bodies, unknown authority fields and actions", async () => {
  const f = fixture();
  try {
    assert.equal(
      (
        await f.handler(
          request("owner-token", { action: "context" }, { origin: "https://attacker.example" }),
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await f.handler(
          request("owner-token", { action: "context" }, { contentType: "text/plain" }),
        )
      ).status,
      415,
    );
    assert.equal(
      (
        await f.handler(
          request(
            "owner-token",
            {},
            { raw: JSON.stringify({ action: "context", padding: "x".repeat(33_000) }) },
          ),
        )
      ).status,
      413,
    );
    for (const body of [
      { action: "context", householdId: "household-b" },
      { action: "context", role: "owner" },
      { action: "context", capabilities: ["write"] },
      {
        action: "elevate",
        conversationId: "101",
        input: { requestId: "x", resources: [], householdId },
      },
      { action: "rewrite-record", householdId, record: goal("goal-forged", "Forged") },
    ])
      assert.equal((await f.handler(request("owner-token", body))).status, 422);
    await assert.rejects(
      f.service.apply({
        accessToken: "owner-token",
        householdId,
        input: {
          requestId: "forged",
          proposalId: "anything",
          expectedSourceRevisions: initialRevisions,
        },
      }),
      PatchPlanningAuthorizationError,
      "a caller cannot manufacture the handler's WeakSet control object from token fields",
    );
    assert.equal(f.storage.goalPolicies().latestSnapshot(householdId)?.goals.length, 0);
  } finally {
    f.close();
  }
});

test("review-count returns only proposals actionable by the current household role", async () => {
  const f = fixture();
  try {
    await propose(f, "count-goal-proposal", "goal-count");
    const ownerResponse = await f.handler(request("owner-token", { action: "review-count" }));
    assert.equal(ownerResponse.status, 200);
    assert.deepEqual(await ownerResponse.json(), { count: 1 });

    const editorResponse = await f.handler(request("editor-token", { action: "review-count" }));
    assert.equal(editorResponse.status, 200);
    assert.deepEqual(await editorResponse.json(), { count: 0 });

    const readerResponse = await f.handler(request("reader-token", { action: "review-count" }));
    assert.equal(readerResponse.status, 200);
    assert.deepEqual(await readerResponse.json(), { count: 0 });
  } finally {
    f.close();
  }
});

test("human HTTP review persists once, while stale sources and revoked roles cannot write", async () => {
  const f = fixture();
  try {
    const editorContext = await f.service.context({
      accessToken: "editor-token",
      conversationId: "103",
    });
    assert.equal(editorContext.canReview.goal, false, "editors cannot approve goal policy changes");
    assert.equal(
      editorContext.canReview.obligation,
      true,
      "editors retain current obligation rights",
    );
    const first = await propose(f, "proposal-one", "goal-saved");
    assert.equal(
      await f
        .handler(request("editor-token", applyBody("editor-goal-denied", first.proposal.id)))
        .then((response) => response.status),
      403,
    );
    const response = await f.handler(
      request("owner-token", applyBody("human-apply-one", first.proposal.id)),
    );
    assert.equal(response.status, 200);
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, first.proposal.id)?.status,
      "applied",
    );
    const appliedSnapshot = f.storage.goalPolicies().latestSnapshot(householdId)!;
    assert.deepEqual(
      appliedSnapshot.goals.map((item) => item.id),
      ["goal-saved"],
    );
    const replay = await f.handler(
      request("owner-token", applyBody("human-apply-one", first.proposal.id)),
    );
    assert.equal(replay.status, 200);
    assert.equal(
      f.storage.goalPolicies().latestSnapshot(householdId)?.revision,
      appliedSnapshot.revision,
    );
    assert.deepEqual(
      f.storage
        .goalPolicies()
        .latestSnapshot(householdId)
        ?.goals.map((item) => item.id),
      ["goal-saved"],
    );

    const stale = await propose(f, "proposal-stale", "goal-stale");
    const beforeStale = currentRevisions(f.storage);
    const canonical = f.storage.goalPolicies().latestSnapshot(householdId)!;
    f.storage.goalPolicies().saveSnapshot({
      householdId,
      asOfOn: canonical.asOfOn,
      goals: canonical.goals,
      reserves: canonical.reserves,
      coverageInputs: canonical.coverageInputs,
      expectedRevision: canonical.revision,
      requestId: "advance-source-revision",
      actor: { ...owner, role: "owner" },
    });
    const staleResponse = await f.handler(
      request("owner-token", applyBody("human-apply-stale", stale.proposal.id, beforeStale)),
    );
    assert.equal(staleResponse.status, 409);
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, stale.proposal.id)?.status,
      "pending",
    );
    assert.equal(
      f.storage
        .goalPolicies()
        .latestSnapshot(householdId)
        ?.goals.some((item) => item.id === "goal-stale"),
      false,
    );

    const revoked = await propose(f, "proposal-revoked", "goal-revoked");
    const raw = new DatabaseSync(f.path);
    try {
      raw
        .prepare(
          "UPDATE household_memberships SET role='read-only' WHERE household_id=? AND issuer=? AND subject=?",
        )
        .run(householdId, owner.issuer, owner.subject);
    } finally {
      raw.close();
    }
    const revokedResponse = await f.handler(
      request(
        "owner-token",
        applyBody("human-apply-revoked", revoked.proposal.id, currentRevisions(f.storage)),
      ),
    );
    assert.equal(revokedResponse.status, 403);
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, revoked.proposal.id)?.status,
      "pending",
    );
    assert.equal(
      f.storage
        .goalPolicies()
        .latestSnapshot(householdId)
        ?.goals.some((item) => item.id === "goal-revoked"),
      false,
    );
  } finally {
    f.close();
  }
});
