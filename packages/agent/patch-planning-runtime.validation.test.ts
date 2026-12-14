import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  createModels,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai";
import { createPatchDurableRuntime } from "./pi-durable-runtime.ts";
import { parseDurableChatStream } from "./chat-stream.ts";
import { createSetupService } from "../server/setup-service.ts";
import { createHouseholdStrategyService } from "../server/household-strategy-service.ts";
import { createGoalPolicyService } from "../server/goal-policy-service.ts";
import { createPatchPlanningService } from "../server/patch-planning-service.ts";
import { createPatchPlanningSources } from "../server/patch-planning-sources.ts";
import { createPatchPlanningHandler } from "../http/patch-planning-handler.ts";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import { openStorage } from "../storage/index.ts";
import type { VerifiedAccessIdentity } from "../security/access.ts";

const origin = "https://yacht.example";
const householdId = "synthetic-planning-household";
const issuer = "https://access.example.test";
const owner = { issuer, subject: "synthetic-owner" } as const;
const reader = { issuer, subject: "synthetic-reader" } as const;
const revisions = { goalPolicy: 1, householdStrategy: null, setup: 1 } as const;
const goalRecord = (id: string, label: string) => ({
  id,
  label,
  target: { currency: "USD", minor: "250000" },
  targetOn: "2027-06-01",
  priority: 1,
  source: "household-proposal",
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-patch-runtime-validation-"));
  const databasePath = join(directory, "synthetic.sqlite");
  const storage = openStorage({ path: databasePath });
  storage.createHousehold({ id: householdId, name: "Synthetic household" });
  for (const [identity, role] of [
    [owner, "owner"],
    [reader, "read-only"],
  ] as const)
    storage.bootstrapMembership({ householdId, ...identity, role, actor: owner });
  const setup = parseSetupDraft({
    baseCurrency: { status: "known", value: "USD" },
    householdTimeZone: { status: "known", value: "Etc/UTC" },
    asOfOn: { status: "known", value: "2026-10-12" },
    availableFunds: { status: "not-entered" },
    incomeSources: { status: "not-entered" },
    obligations: { status: "known", value: [] },
    emptyObligationsAcknowledged: true,
  });
  storage.saveSetupDraft({
    householdId,
    draft: setup,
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
  const tokens = new Map<string, VerifiedAccessIdentity>([
    ["owner-token", owner],
    ["reader-token", reader],
  ]);
  const verifier = {
    async authenticate(token: string) {
      const identity = tokens.get(token);
      if (!identity) throw new Error("Synthetic Access token denied.");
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
  let runtime: ReturnType<typeof createPatchDurableRuntime>;
  const humanControls = new WeakSet<object>();
  const service = createPatchPlanningService({
    verifier,
    storage,
    sources,
    sessions: {
      resume: (id, identity) => runtime.inspectPlanningSession(id, identity),
      isActive: (id, identity, householdId) =>
        runtime.isPlanningSessionActive(id, identity, householdId),
    },
    now: () => new Date("2026-10-12T12:00:00.000Z"),
    verifyHumanControl: (auth) => humanControls.has(auth),
  });
  const fake = fauxProvider({
    provider: "patch-planning-test",
    models: [{ id: "synthetic", name: "Synthetic model" }],
    tokensPerSecond: 1_000,
  });
  const models = createModels();
  models.setProvider(fake.provider);
  const makeRuntime = () =>
    createPatchDurableRuntime({
      databasePath,
      applicationOrigin: origin,
      models,
      planning: service,
      authorize: async (token) => {
        const identity = tokens.get(token);
        if (!identity) throw new Error("Synthetic Access token denied.");
        return { token, identity, householdId };
      },
      readFact: async (_auth, intent) => ({
        text: `Fresh synthetic ${intent} fact.`,
        source: { kind: "saved-plan", asOf: "2026-10-12", setupRevision: 1 },
      }),
      readModelConfig: () => ({
        baseUrl: "http://unused.invalid/v1",
        model: "synthetic",
        apiKey: "synthetic",
      }),
    });
  runtime = makeRuntime();
  const handler = createPatchPlanningHandler({
    service,
    householdId,
    applicationOrigin: origin,
    humanControls,
  });
  return {
    directory,
    databasePath,
    storage,
    fake,
    service,
    handler,
    get runtime() {
      return runtime;
    },
    replaceRuntime() {
      runtime = makeRuntime();
    },
    async close() {
      await runtime.close();
      storage.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function chatRequest(token: string, input: string, requestId: string, conversationId?: string) {
  return new Request(`${origin}/api/assistant/chat`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "cf-access-jwt-assertion": token },
    body: JSON.stringify({ input, requestId, ...(conversationId ? { conversationId } : {}) }),
  });
}
function patchRequest(token: string, body: unknown) {
  return new Request(`${origin}/api/assistant/planning`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", "cf-access-jwt-assertion": token },
    body: JSON.stringify(body),
  });
}
async function consume(response: Response) {
  let conversationId: string | undefined;
  let text = "";
  const debug = response.clone();
  try {
    for await (const delta of parseDurableChatStream(response.body, {
      onConversationId(id) {
        conversationId = id;
      },
    }))
      text += delta;
  } catch (error) {
    throw new Error(`${String(error)}\n${await debug.text()}`);
  }
  return { conversationId, text };
}

test("Pi tool catalog supplies fresh planning context, assessment, saved facts, and read-only proposals; human apply writes canonically", async () => {
  const f = fixture();
  try {
    f.fake.setResponses([
      fauxAssistantMessage([fauxToolCall("read_saved_plan", { intent: "summary" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage(
        [
          fauxToolCall("assess_purchase", {
            kind: "savings-goal",
            goal: {
              target: { currency: "USD", minor: "250000" },
              deadlineOn: "2027-06-01",
              alreadyFunded: { currency: "USD", minor: "0" },
            },
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage([fauxToolCall("manage_tracked_plan", { action: "context" })], {
        stopReason: "toolUse",
      }),
      fauxAssistantMessage(
        [
          fauxToolCall("manage_tracked_plan", {
            action: "propose",
            expectedSourceRevisions: revisions,
            trackedAction: {
              kind: "goal",
              operation: "create",
              resourceId: "goal-education",
              record: goalRecord("goal-education", "Education fund"),
            },
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("I proposed the education fund for household review."),
    ]);
    const response = await f.runtime.handle(
      chatRequest("reader-token", "Help me plan savings", "reader-proposal"),
    );
    assert.equal(response.status, 200);
    let reply: Awaited<ReturnType<typeof consume>>;
    try {
      reply = await consume(response);
    } catch (error) {
      throw new Error(`${String(error)} fauxCalls=${f.fake.state.callCount}`);
    }
    assert.equal(reply.text, "I proposed the education fund for household review.");
    assert.ok(reply.conversationId);
    assert.equal(
      reply.text.includes("goal-education"),
      false,
      "tool arguments and metadata are not spoken as the answer",
    );
    const freshContext = await f.service.context({
      accessToken: "reader-token",
      conversationId: reply.conversationId,
    });
    assert.equal(freshContext.today, "2026-10-12");
    assert.equal(freshContext.role, "read-only");
    const pending = f.storage.patchPlanning().listProposals(householdId, "pending");
    assert.equal(pending.length, 1);
    const proposal = pending[0]!;
    assert.deepEqual(proposal.proposer, reader);
    assert.equal(proposal.action.resourceId, "goal-education");
    assert.equal(f.storage.goalPolicies().latestSnapshot(householdId)?.goals.length, 0);
    await assert.rejects(
      f.service.elevate({
        accessToken: "reader-token",
        conversationId: reply.conversationId,
        input: {
          requestId: "model-forged-elevation",
          resources: [{ kind: "goal", id: "goal-education", operations: ["create"] }],
        },
      }),
      /explicit user control/,
      "a model JSON payload cannot mint a session edit grant",
    );
    const grantDb = new DatabaseSync(f.databasePath, { readOnly: true });
    try {
      assert.equal(
        grantDb
          .prepare("SELECT COUNT(*) AS n FROM patch_session_edit_grants WHERE household_id=?")
          .get(householdId)?.n,
        0,
      );
    } finally {
      grantDb.close();
    }

    f.fake.appendResponses([
      fauxAssistantMessage(
        [
          fauxToolCall("manage_tracked_plan", {
            action: "apply",
            proposalId: proposal.id,
            expectedSourceRevisions: revisions,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("I cannot apply that change from this read-only Patch session."),
    ]);
    const denied = await f.runtime.handle(
      chatRequest("reader-token", "Apply that goal", "reader-apply", reply.conversationId),
    );
    await consume(denied);
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, proposal.id)?.status,
      "pending",
    );
    assert.equal(f.storage.goalPolicies().latestSnapshot(householdId)?.goals.length, 0);

    f.fake.appendResponses([fauxAssistantMessage("The review session is open.")]);
    const ownerStart = await f.runtime.handle(
      chatRequest("owner-token", "Open a review session", "owner-session"),
    );
    const ownerReply = await consume(ownerStart);
    assert.ok(ownerReply.conversationId);
    assert.equal(
      f.runtime.isPlanningSessionActive(ownerReply.conversationId, owner, householdId),
      true,
    );
    assert.equal(
      f.runtime.isPlanningSessionActive(ownerReply.conversationId, owner, "another-household"),
      false,
      "active-session inspection is bound to the authorized household",
    );
    assert.equal(
      f.runtime.isPlanningSessionActive(
        ownerReply.conversationId,
        { ...owner, subject: "another-user" },
        householdId,
      ),
      false,
      "active-session inspection is bound to the Access subject",
    );
    await assert.rejects(
      f.service.apply({
        accessToken: "owner-token",
        householdId,
        input: {
          requestId: "forged-human-review",
          proposalId: proposal.id,
          expectedSourceRevisions: revisions,
        },
      }),
      /explicit user control/,
    );
    const elevate = await f.handler(
      patchRequest("owner-token", {
        action: "elevate",
        conversationId: ownerReply.conversationId,
        input: {
          requestId: "owner-edit-grant",
          resources: [{ kind: "goal", id: "goal-education", operations: ["create"] }],
        },
      }),
    );
    assert.equal(elevate.status, 200);
    const humanApply = await f.handler(
      patchRequest("owner-token", {
        action: "apply",
        input: {
          requestId: "human-review-goal",
          proposalId: proposal.id,
          expectedSourceRevisions: revisions,
        },
      }),
    );
    assert.equal(humanApply.status, 200);
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, proposal.id)?.status,
      "applied",
    );
    assert.deepEqual(
      f.storage
        .goalPolicies()
        .latestSnapshot(householdId)
        ?.goals.map((goal) => goal.id),
      ["goal-education"],
    );
    const audit = f.storage
      .forHousehold(householdId)
      .listAuditEvents()
      .filter((event) => event.entityId === proposal.id);
    assert.deepEqual(audit.map((event) => event.action).sort(), [
      "patch-proposal.applied",
      "patch-proposal.created",
    ]);
  } finally {
    await f.close();
  }
});

test("human-scoped Patch grant permits exact agent apply and permanent receipt replay after runtime restart", async () => {
  const f = fixture();
  try {
    f.fake.setResponses([
      fauxAssistantMessage(
        [
          fauxToolCall("manage_tracked_plan", {
            action: "propose",
            expectedSourceRevisions: revisions,
            trackedAction: {
              kind: "goal",
              operation: "create",
              resourceId: "goal-retirement",
              record: goalRecord("goal-retirement", "Retirement reserve"),
            },
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("The retirement reserve is ready for review."),
    ]);
    const proposalResponse = await f.runtime.handle(
      chatRequest("reader-token", "Suggest a retirement reserve", "create-retirement"),
    );
    let readerReply: Awaited<ReturnType<typeof consume>>;
    try {
      readerReply = await consume(proposalResponse);
    } catch (error) {
      throw new Error(`${String(error)} fauxCalls=${f.fake.state.callCount}`);
    }
    const proposal = f.storage.patchPlanning().listProposals(householdId, "pending")[0]!;
    f.fake.appendResponses([fauxAssistantMessage("The owner review session is open.")]);
    const ownerResponse = await f.runtime.handle(
      chatRequest("owner-token", "Open a Patch session", "start-owner"),
    );
    const ownerReply = await consume(ownerResponse);
    assert.ok(readerReply.conversationId && ownerReply.conversationId);
    const grantResponse = await f.handler(
      patchRequest("owner-token", {
        action: "elevate",
        conversationId: ownerReply.conversationId,
        input: {
          requestId: "retirement-grant",
          resources: [{ kind: "goal", id: "goal-retirement", operations: ["create"] }],
        },
      }),
    );
    assert.equal(grantResponse.status, 200);

    f.fake.appendResponses([
      fauxAssistantMessage(
        [
          fauxToolCall("manage_tracked_plan", {
            action: "apply",
            proposalId: proposal.id,
            expectedSourceRevisions: revisions,
          }),
        ],
        { stopReason: "toolUse" },
      ),
      fauxAssistantMessage("I applied the approved retirement reserve."),
    ]);
    const applyResponse = await f.runtime.handle(
      chatRequest(
        "owner-token",
        "Apply the approved reserve",
        "apply-retirement",
        ownerReply.conversationId,
      ),
    );
    const appliedReply = await consume(applyResponse);
    assert.equal(appliedReply.text, "I applied the approved retirement reserve.");
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, proposal.id)?.status,
      "applied",
    );
    const source = f.storage.goalPolicies().latestSnapshot(householdId)!;
    const decisionReceipt = new DatabaseSync(f.databasePath, { readOnly: true });
    let requestId: string;
    try {
      const row = decisionReceipt
        .prepare(
          "SELECT request_id FROM patch_planning_receipts WHERE household_id=? AND operation='proposal.decide' ORDER BY created_at DESC LIMIT 1",
        )
        .get(householdId) as { request_id: string } | undefined;
      assert.ok(row && row.request_id.startsWith("patch-"));
      requestId = row!.request_id;
    } finally {
      decisionReceipt.close();
    }

    await f.runtime.close();
    f.replaceRuntime();
    const replay = await f.service.applyFromAgent({
      accessToken: "owner-token",
      conversationId: ownerReply.conversationId,
      input: { requestId, proposalId: proposal.id, expectedSourceRevisions: revisions },
    });
    assert.equal(replay.replayed, true);
    assert.equal(f.storage.goalPolicies().latestSnapshot(householdId)?.revision, source.revision);
    assert.deepEqual(
      f.storage
        .goalPolicies()
        .latestSnapshot(householdId)
        ?.goals.map((goal) => goal.id),
      ["goal-retirement"],
    );

    await f.runtime.close();
    const receipts = new DatabaseSync(f.databasePath, { readOnly: true });
    try {
      assert.equal(
        receipts
          .prepare(
            "SELECT COUNT(*) AS n FROM patch_planning_receipts WHERE household_id=? AND operation='proposal.decide'",
          )
          .get(householdId)?.n,
        1,
      );
    } finally {
      receipts.close();
    }
  } finally {
    await f.close();
  }
});
