import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStorage } from "../storage/index.ts";
import { createPatchPlanningCanMutate } from "./patch-planning-sources.ts";

const householdId = "synthetic-household";
const owner = { issuer: "https://access.example.test", subject: "synthetic-owner" };
const editor = { issuer: "https://access.example.test", subject: "synthetic-editor" };
const reader = { issuer: "https://access.example.test", subject: "synthetic-reader" };

test("Patch rights use current household membership and the exact canonical resource", () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-patch-planning-rights-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  try {
    storage.createHousehold({ id: householdId, name: "Synthetic household" });
    for (const [identity, role] of [
      [owner, "owner"],
      [editor, "editor"],
      [reader, "read-only"],
    ] as const) {
      storage.bootstrapMembership({ householdId, ...identity, role, actor: owner });
    }
    storage.goalPolicies().saveSnapshot({
      householdId,
      asOfOn: "2026-10-12",
      goals: [
        {
          id: "vacation-goal",
          label: "Vacation fund",
          target: { currency: "USD", minor: "250000" },
          targetOn: "2027-06-01",
          priority: 1,
          source: "synthetic-test",
        },
      ],
      reserves: [],
      coverageInputs: [],
      expectedRevision: 0,
      requestId: "synthetic-goal-seed",
      actor: { ...owner, role: "owner" },
    });
    const canMutate = createPatchPlanningCanMutate(storage);
    const resource = { kind: "goal" as const, id: "vacation-goal" };
    const ownerInput = {
      identity: owner,
      householdId,
      role: "owner" as const,
      resource,
      operation: "update" as const,
    };

    assert.equal(canMutate(ownerInput), true);
    assert.equal(canMutate({ ...ownerInput, role: "editor" }), false);
    assert.equal(canMutate({ ...ownerInput, identity: editor, role: "editor" }), false);
    assert.equal(canMutate({ ...ownerInput, identity: reader, role: "read-only" }), false);
    assert.equal(canMutate({ ...ownerInput, resource: { ...resource, id: "other-goal" } }), false);
    assert.equal(canMutate({ ...ownerInput, operation: "create" }), true);
    assert.equal(
      canMutate({
        ...ownerInput,
        identity: editor,
        role: "editor",
        operation: "create",
        resource: { kind: "obligation", id: "new-obligation" },
      }),
      true,
    );
    assert.equal(
      canMutate({
        ...ownerInput,
        identity: editor,
        role: "editor",
        operation: "create",
        resource: { kind: "budget-category", id: "new-category" },
      }),
      false,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("source adapter atomically updates the canonical goal snapshot and preserves unrelated policy", async () => {
  const { parseSetupDraft } = await import("../domain/src/setup-validation.ts");
  const { createSetupService } = await import("./setup-service.ts");
  const { createHouseholdStrategyService } = await import("./household-strategy-service.ts");
  const { createGoalPolicyService } = await import("./goal-policy-service.ts");
  const { createPatchPlanningSources } = await import("./patch-planning-sources.ts");
  const directory = mkdtempSync(join(tmpdir(), "yacht-patch-planning-source-save-"));
  const storage = openStorage({ path: join(directory, "household.sqlite") });
  try {
    storage.createHousehold({ id: householdId, name: "Synthetic household" });
    storage.bootstrapMembership({
      householdId,
      ...owner,
      role: "owner",
      actor: owner,
    });
    const setupDraft = parseSetupDraft({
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
      draft: setupDraft,
      expectedRevision: 0,
      requestId: "synthetic-setup-seed",
      actor: owner,
    });
    const savedGoalPolicy = storage.goalPolicies().saveSnapshot({
      householdId,
      asOfOn: "2026-10-12",
      goals: [
        {
          id: "vacation-goal",
          label: "Vacation fund",
          target: { currency: "USD", minor: "250000" },
          targetOn: "2027-06-01",
          priority: 1,
          source: "synthetic-test",
        },
        {
          id: "other-goal",
          label: "Home repair",
          target: { currency: "USD", minor: "100000" },
          targetOn: null,
          priority: 2,
          source: "synthetic-test",
        },
      ],
      reserves: [],
      coverageInputs: [],
      expectedRevision: 0,
      requestId: "synthetic-policy-seed",
      actor: { ...owner, role: "owner" },
    });
    const verifier = {
      async authenticate(token: string) {
        assert.equal(token, "owner-token");
        return owner;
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
    const state = await sources.load(householdId, "owner-token");
    const record = {
      id: "vacation-goal",
      label: "Family vacation",
      target: { currency: "USD", minor: "275000" },
      targetOn: "2027-07-01",
      priority: 1,
      source: "household-proposal",
    } as const;
    const decision = sources.applyProposal({
      state,
      reviewer: owner,
      expectedSourceRevisions: {
        goalPolicy: savedGoalPolicy.snapshot.revision,
        householdStrategy: null,
        setup: state.setup.revision,
      },
      requestId: "synthetic-goal-update",
      proposal: {
        id: "synthetic-proposal",
        householdId,
        proposer: reader,
        sessionId: "synthetic-session",
        action: {
          kind: "goal",
          operation: "update",
          resourceId: record.id,
          record,
        },
        sourceRevisions: {
          goalPolicy: savedGoalPolicy.snapshot.revision,
          householdStrategy: null,
          setup: state.setup.revision,
        },
        status: "pending",
        createdAt: "2026-10-12T12:00:00.000Z",
        expiresAt: null,
      },
    });
    assert.deepEqual(storage.goalPolicies().latestSnapshot(householdId)?.goals, [
      record,
      savedGoalPolicy.snapshot.goals[1],
    ]);
    assert.deepEqual(storage.goalPolicies().latestSnapshot(householdId)?.reserves, []);
    assert.equal(
      (decision as { revision: number }).revision,
      savedGoalPolicy.snapshot.revision + 1,
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
