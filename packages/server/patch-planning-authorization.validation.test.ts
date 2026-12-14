import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import {
  parsePatchPlanningProposeInput,
  type PatchPlanningSourceRevisions,
} from "../agent/patch-planning-contract.ts";
import {
  createPatchPlanningService,
  PatchPlanningAuthorizationError,
  PatchPlanningConflictError,
} from "./patch-planning-service.ts";
import { openStorage, type StorageDatabase } from "../storage/index.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";

type Session = {
  id: string;
  householdId: string;
  issuer: string;
  subject: string;
  startedAt: number;
  lastActivityAt: number;
  ended: boolean;
};
type TrackedAction = {
  kind: "goal" | "budget-category" | "obligation";
  operation: "create" | "update";
  resourceId: string;
  record: Record<string, any>;
};

type ApplyContext = {
  state: unknown;
  proposal: { id: string; action: TrackedAction };
  reviewer: VerifiedAccessIdentity;
  expectedSourceRevisions: PatchPlanningSourceRevisions;
  requestId: string;
};

const issuer = "https://access.example.test";
const householdId = "household-a";
const owner = { issuer, subject: "synthetic-owner" } as const;
const reader = { issuer, subject: "synthetic-reader" } as const;
const editor = { issuer, subject: "synthetic-editor" } as const;
const stranger = { issuer, subject: "synthetic-stranger" } as const;
const revisions: PatchPlanningSourceRevisions = {
  goalPolicy: 3,
  householdStrategy: 8,
  setup: 4,
};
const nowStart = "2026-10-12T12:00:00.000Z";

function goalAction(resourceId: string, label = "Vacation fund"): TrackedAction {
  return {
    kind: "goal",
    operation: "update",
    resourceId,
    record: {
      id: resourceId,
      label,
      target: { currency: "USD", minor: "250000" },
      targetOn: "2027-06-01",
      priority: 1,
      source: "household-proposal",
    },
  };
}

function obligationAction(): TrackedAction {
  return {
    kind: "obligation",
    operation: "update",
    resourceId: "obligation-car",
    record: {
      id: "obligation-car",
      label: "Synthetic auto loan",
      amount: { status: "known", value: { currency: "USD", minor: "15000" } },
      schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
      nextDueOn: "2026-10-15",
      essential: true,
    },
  };
}

function proposeInput(requestId: string, action = goalAction("goal-vacation")) {
  return { requestId, action, expectedSourceRevisions: { ...revisions } };
}

function decisionInput(requestId: string, proposalId: string) {
  return { requestId, proposalId, expectedSourceRevisions: { ...revisions } };
}

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "yacht-patch-planning-authz-validation-"));
  const path = join(directory, "synthetic.sqlite");
  const storage = openStorage({ path });
  storage.createHousehold({ id: householdId, name: "Synthetic household" });
  storage.createHousehold({ id: "household-b", name: "Other synthetic household" });
  for (const [identity, role] of [
    [owner, "owner"],
    [reader, "read-only"],
    [editor, "editor"],
  ] as const) {
    storage.bootstrapMembership({
      householdId,
      ...identity,
      role,
      actor: owner,
      createdAt: nowStart,
    });
  }
  storage.bootstrapMembership({
    householdId: "household-b",
    ...stranger,
    role: "owner",
    actor: stranger,
    createdAt: nowStart,
  });

  const tokens = new Map<string, VerifiedAccessIdentity>([
    ["owner-token", owner],
    ["reader-token", reader],
    ["editor-token", editor],
    ["stranger-token", stranger],
  ]);
  const sessions = new Map<string, Session>();
  let clock = new Date(nowStart);
  let currentRevisions = { ...revisions };
  let loadBarrier: (() => Promise<void>) | null = null;
  let applyCount = 0;
  let applyImplementation: (context: ApplyContext) => unknown = ({ proposal, reviewer }) => {
    applyCount += 1;
    return { resourceId: proposal.action.resourceId, actor: reviewer.subject, write: applyCount };
  };
  const rights = new Map<string, Set<string>>([
    [
      owner.subject,
      new Set(["goal:goal-vacation:update", "budget-category:budget-discretionary:update"]),
    ],
    [editor.subject, new Set(["obligation:obligation-car:update"])],
    [reader.subject, new Set()],
  ]);
  const sessionsApi = {
    resume(conversationId: string, identity: VerifiedAccessIdentity): Session | null {
      const session = sessions.get(conversationId);
      if (
        !session ||
        session.ended ||
        session.issuer !== identity.issuer ||
        session.subject !== identity.subject
      )
        return null;
      const currentMs = clock.getTime();
      if (
        currentMs >= session.lastActivityAt + 30 * 60_000 ||
        currentMs >= session.startedAt + 2 * 60 * 60_000
      )
        return null;
      session.lastActivityAt = currentMs;
      return { ...session };
    },
    isActive(conversationId: string, identity: VerifiedAccessIdentity, targetHousehold: string) {
      const session = sessions.get(conversationId);
      const currentMs = clock.getTime();
      return Boolean(
        session &&
        !session.ended &&
        session.householdId === targetHousehold &&
        session.issuer === identity.issuer &&
        session.subject === identity.subject &&
        currentMs < session.lastActivityAt + 30 * 60_000 &&
        currentMs < session.startedAt + 2 * 60 * 60_000,
      );
    },
  };
  const humanControls = new WeakSet<object>();
  const verifiedHumanControl = <T extends object>(request: T): T => {
    humanControls.add(request);
    return request;
  };
  const state = () => ({
    householdId,
    setup: {
      revision: currentRevisions.setup,
      draft: { householdTimeZone: { status: "known", value: "America/Detroit" } },
    },
    strategy: {
      householdId,
      revision: currentRevisions.householdStrategy,
      currency: "USD",
      allocations: [],
      categories: [],
      investmentCoverage: null,
    },
    goalPolicy: {
      householdId,
      revision: currentRevisions.goalPolicy,
      asOfOn: "2026-10-12",
      goals: [],
      reserves: [],
      coverageInputs: [],
    },
    records: { goals: [], budgetCategories: [], obligations: [] },
    purchaseInput: () => ({}),
    goalInput: () => ({}),
  });
  const service = createPatchPlanningService({
    verifier: {
      async authenticate(token) {
        const identity = tokens.get(token);
        if (!identity) throw new Error("unverified synthetic token");
        return identity;
      },
    },
    storage: storage as Pick<StorageDatabase, "getMembership" | "patchPlanning">,
    sessions: sessionsApi,
    verifyHumanControl: (request) => humanControls.has(request as object),
    now: () => new Date(clock),
    sources: {
      async load() {
        if (loadBarrier) await loadBarrier();
        return state() as never;
      },
      purchaseInput: () => ({}) as never,
      goalInput: () => ({}) as never,
      resources(loaded) {
        return [
          ...loaded.records.goals.map((record) => ({
            kind: "goal" as const,
            id: record.id,
            operations: ["update"] as const,
          })),
          ...loaded.records.budgetCategories.map(({ category }) => ({
            kind: "budget-category" as const,
            id: category.id,
            operations: ["update"] as const,
          })),
          ...loaded.records.obligations.map((record) => ({
            kind: "obligation" as const,
            id: record.id,
            operations: ["update"] as const,
          })),
        ];
      },
      canMutate({ identity, householdId: requestedHousehold, role, resource, operation }) {
        if (requestedHousehold !== householdId) return false;
        if (role === "read-only") return false;
        if (resource.kind !== "obligation" && role !== "owner") return false;
        if (operation === "create")
          return (
            rights.get(identity.subject)?.has(`${resource.kind}:patch-create-capability:create`) ??
            false
          );
        return (
          rights.get(identity.subject)?.has(`${resource.kind}:${resource.id}:${operation}`) ?? false
        );
      },
      validateProposal({ action }) {
        if (action.kind === "goal") {
          const record = action.record as unknown as Record<string, unknown>;
          const allowed = ["id", "label", "target", "targetOn", "priority", "source"];
          if (Object.keys(record).sort().join("|") !== allowed.sort().join("|"))
            throw new TypeError("Goal record contains unsupported fields.");
          if (record.id !== action.resourceId)
            throw new TypeError("Goal record and resource disagree.");
        } else if (action.kind === "obligation") {
          const record = action.record as unknown as Record<string, unknown>;
          const allowed = ["id", "label", "amount", "schedule", "nextDueOn", "essential"];
          if (Object.keys(record).sort().join("|") !== allowed.sort().join("|"))
            throw new TypeError("Obligation record contains unsupported fields.");
          if (record.id !== action.resourceId)
            throw new TypeError("Obligation record and resource disagree.");
        } else {
          const record = action.record as Record<string, unknown>;
          if (Object.keys(record).sort().join("|") !== "allocation|category")
            throw new TypeError("Budget category record contains unsupported fields.");
          const category = record.category as Record<string, unknown>;
          if (
            Object.keys(category).sort().join("|") !== "id|label" ||
            category.id !== action.resourceId
          )
            throw new TypeError("Budget category record and resource disagree.");
        }
      },
      applyProposal(context) {
        return applyImplementation(context as ApplyContext);
      },
    },
  });

  function startSession(
    id: string,
    identity: VerifiedAccessIdentity,
    targetHousehold = householdId,
  ) {
    const startedAt = clock.getTime();
    const session: Session = {
      id,
      householdId: targetHousehold,
      issuer: identity.issuer,
      subject: identity.subject,
      startedAt,
      lastActivityAt: startedAt,
      ended: false,
    };
    sessions.set(id, session);
    return session;
  }

  let closed = false;
  return {
    directory,
    path,
    storage,
    service,
    owner,
    reader,
    editor,
    stranger,
    revisions: () => ({ ...currentRevisions }),
    changeRevision(key: keyof PatchPlanningSourceRevisions, value: number | null) {
      currentRevisions = { ...currentRevisions, [key]: value };
    },
    addRight(subject: string, key: string) {
      rights.get(subject)?.add(key);
    },
    removeRight(subject: string, key: string) {
      rights.get(subject)?.delete(key);
    },
    startSession,
    endSession(id: string) {
      const session = sessions.get(id);
      if (session) session.ended = true;
    },
    setNow(value: string) {
      clock = new Date(value);
    },
    setLoadBarrier(value: (() => Promise<void>) | null) {
      loadBarrier = value;
    },
    setApplyImplementation(value: (context: ApplyContext) => unknown) {
      applyImplementation = value;
    },
    applyCount: () => applyCount,
    human: verifiedHumanControl,
    close() {
      if (!closed) {
        closed = true;
        storage.close();
      }
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

function agentAuth(token: string, conversationId: string) {
  return { accessToken: token, conversationId };
}
function humanAuth(token: string) {
  return { accessToken: token, householdId };
}
function elevateInput(requestId: string, resources: readonly unknown[]) {
  return { requestId, resources };
}

test("read-only Patch may propose but cannot elevate or apply; a no-chat reviewer sees only exact rights", async () => {
  const f = fixture();
  try {
    f.startSession("101", f.owner);
    f.startSession("102", f.reader);
    await assert.rejects(
      f.service.reviewQueue({ accessToken: "stranger-token", householdId }),
      PatchPlanningAuthorizationError,
      "an identity from another household cannot inspect this review queue",
    );
    await assert.rejects(
      f.service.reviewQueue({ accessToken: "owner-token", householdId: "household-b" }),
      PatchPlanningAuthorizationError,
      "a household member cannot switch the human review boundary to another household",
    );
    const vacation = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("reader-vacation-propose"),
    });
    const college = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("reader-college-propose", goalAction("goal-college", "College fund")),
    });
    const obligation = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("reader-obligation-propose", obligationAction()),
    });
    assert.equal(vacation.proposal.status, "pending");
    assert.equal(college.proposal.status, "pending");
    assert.equal(f.applyCount(), 0);

    const deniedElevation = f.human({
      ...agentAuth("reader-token", "102"),
      input: elevateInput("reader-elevation", [
        { kind: "goal", id: "goal-vacation", operations: ["update"] },
      ]),
    });
    await assert.rejects(f.service.elevate(deniedElevation), PatchPlanningAuthorizationError);
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("reader-token", "102"),
        input: decisionInput("reader-apply", vacation.proposal.id),
      }),
      PatchPlanningAuthorizationError,
    );

    f.endSession("102");
    const queue = await f.service.reviewQueue(humanAuth("owner-token"));
    assert.deepEqual(
      queue.map((item) => item.id),
      [vacation.proposal.id],
    );
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, college.proposal.id)?.status,
      "pending",
    );
    const editorQueue = await f.service.reviewQueue(humanAuth("editor-token"));
    assert.deepEqual(
      editorQueue.map((item) => item.id),
      [obligation.proposal.id],
    );

    const input = decisionInput("owner-apply-vacation", vacation.proposal.id);
    await assert.rejects(
      f.service.apply({ ...humanAuth("owner-token"), input }),
      PatchPlanningAuthorizationError,
      "a model-shaped caller cannot invoke the human decision boundary",
    );
    const forged = {
      ...humanAuth("owner-token"),
      input,
      humanControl: true,
      reviewer: f.owner,
    };
    await assert.rejects(f.service.apply(forged), PatchPlanningAuthorizationError);
    await assert.rejects(
      f.service.apply(
        f.human({
          ...humanAuth("owner-token"),
          input: decisionInput("owner-apply-college", college.proposal.id),
        }),
      ),
      PatchPlanningAuthorizationError,
      "a reviewer cannot apply a resource outside their current exact permissions",
    );

    const reviewed = await f.service.apply(f.human({ ...humanAuth("owner-token"), input }));
    assert.equal(reviewed.proposal.status, "applied");
    assert.equal(reviewed.proposal.decidedBy?.subject, f.owner.subject);
    const editorReviewed = await f.service.apply(
      f.human({
        ...humanAuth("editor-token"),
        input: decisionInput("editor-apply-obligation", obligation.proposal.id),
      }),
    );
    assert.equal(editorReviewed.proposal.status, "applied");
    assert.equal(editorReviewed.proposal.decidedBy?.subject, f.editor.subject);
    assert.equal(f.applyCount(), 2);
    const proposalAudit = f.storage
      .forHousehold(householdId)
      .listAuditEvents()
      .filter(
        (event) =>
          event.entityType === "patch_planning_proposal" && event.entityId === vacation.proposal.id,
      );
    assert.deepEqual(
      proposalAudit
        .sort((left, right) => left.action.localeCompare(right.action))
        .map((event) => [event.action, event.actor?.subject]),
      [
        ["patch-proposal.applied", f.owner.subject],
        ["patch-proposal.created", f.reader.subject],
      ],
    );
  } finally {
    f.close();
  }
});

test("elevation is exact, actor/session/resource bound, revocable, and expires", async () => {
  const f = fixture();
  try {
    f.startSession("101", f.owner);
    f.startSession("104", f.owner);
    f.startSession("103", f.editor);
    f.addRight(f.owner.subject, "goal:goal-college:update");
    f.addRight(f.owner.subject, "obligation:obligation-car:update");

    const notHuman = {
      ...agentAuth("owner-token", "101"),
      input: elevateInput("model-elevation", [
        { kind: "goal", id: "goal-vacation", operations: ["update"] },
      ]),
      humanControl: true,
    };
    await assert.rejects(f.service.elevate(notHuman), PatchPlanningAuthorizationError);
    const elevated = await f.service.elevate(
      f.human({
        ...agentAuth("owner-token", "101"),
        input: elevateInput("elevate-owner-goal", [
          { kind: "goal", id: "goal-vacation", operations: ["update"] },
        ]),
      }),
    );
    assert.deepEqual(elevated.grant.resources, [
      { kind: "goal", id: "goal-vacation", operations: ["update"] },
    ]);

    const vacation = await f.service.propose({
      ...agentAuth("owner-token", "101"),
      input: proposeInput("owner-vacation-propose"),
    });
    const obligation = await f.service.propose({
      ...agentAuth("owner-token", "101"),
      input: proposeInput("owner-obligation-propose", obligationAction()),
    });
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("owner-token", "104"),
        input: decisionInput("wrong-session-apply", vacation.proposal.id),
      }),
      PatchPlanningAuthorizationError,
      "a grant from one Patch session cannot authorize another session",
    );
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("editor-token", "103"),
        input: decisionInput("wrong-actor-apply", obligation.proposal.id),
      }),
      PatchPlanningAuthorizationError,
      "a different actor cannot borrow the owner grant",
    );

    const college = await f.service.propose({
      ...agentAuth("owner-token", "101"),
      input: proposeInput("owner-college-propose", goalAction("goal-college", "College fund")),
    });
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("owner-token", "101"),
        input: decisionInput("wrong-resource-apply", college.proposal.id),
      }),
      PatchPlanningAuthorizationError,
      "the owner's grant does not cover a different resource",
    );

    const revoke = f.human({
      ...agentAuth("owner-token", "101"),
      grantId: elevated.grant.id,
      requestId: "revoke-owner-grant",
    });
    await f.service.revoke(revoke);
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("owner-token", "101"),
        input: decisionInput("revoked-grant-apply", vacation.proposal.id),
      }),
      PatchPlanningAuthorizationError,
    );

    const refreshedGrant = await f.service.elevate(
      f.human({
        ...agentAuth("owner-token", "101"),
        input: elevateInput("re-elevate-before-downgrade", [
          { kind: "goal", id: "goal-vacation", operations: ["update"] },
        ]),
      }),
    );

    // A grant is also ineffective immediately after the user is downgraded.
    const lowered = new DatabaseSync(f.path);
    try {
      lowered
        .prepare(
          "UPDATE household_memberships SET role='read-only' WHERE household_id=? AND issuer=? AND subject=?",
        )
        .run(householdId, f.owner.issuer, f.owner.subject);
    } finally {
      lowered.close();
    }
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("owner-token", "101"),
        input: decisionInput("downgraded-apply", vacation.proposal.id),
      }),
      PatchPlanningAuthorizationError,
    );
    assert.notEqual(refreshedGrant.grant.id, elevated.grant.id);
  } finally {
    f.close();
  }
});

test("colon-bearing resource IDs round-trip through grants and Patch context", async () => {
  const f = fixture();
  try {
    f.startSession("101", f.owner);
    const colonId = "goal:colon:savings";
    f.addRight(f.owner.subject, `goal:${colonId}:update`);
    f.addRight(f.owner.subject, "goal:patch-create-capability:create");
    const elevated = await f.service.elevate(
      f.human({
        ...agentAuth("owner-token", "101"),
        input: elevateInput("colon-id-elevation", [
          { kind: "goal", id: colonId, operations: ["update"] },
        ]),
      }),
    );
    assert.deepEqual(elevated.grant.resources, [
      { kind: "goal", id: colonId, operations: ["update"] },
    ]);

    const proposal = await f.service.propose({
      ...agentAuth("owner-token", "101"),
      input: proposeInput("colon-id-proposal", goalAction(colonId, "Colon savings")),
    });
    const agentContext = await f.service.context(agentAuth("owner-token", "101"));
    assert.equal(agentContext.grants.length, 1);
    assert.deepEqual(agentContext.grants[0]?.resources, [
      { kind: "goal", id: colonId, operations: ["update"] },
    ]);
    assert.equal(agentContext.pendingProposals[0]?.id, proposal.proposal.id);
  } finally {
    f.close();
  }
});

test("no-chat reviewer context reports empty records and create rights", async () => {
  const f = fixture();
  try {
    f.addRight(f.owner.subject, "goal:patch-create-capability:create");
    const reviewerContext = await f.service.context(humanAuth("owner-token"));
    assert.deepEqual(reviewerContext.records, {
      goals: [],
      budgetCategories: [],
      obligations: [],
    });
    assert.deepEqual(reviewerContext.writableResources, []);
    assert.equal(reviewerContext.canCreate.goal, true);
    assert.equal(reviewerContext.canReview.goal, true);
  } finally {
    f.close();
  }
});

test("membership and grant are rechecked after asynchronous source loading before the write", async () => {
  async function attemptMutationDuringLoad(
    change: (f: ReturnType<typeof fixture>, grantId: string) => void,
  ) {
    const f = fixture();
    try {
      f.startSession("101", f.owner);
      const elevated = await f.service.elevate(
        f.human({
          ...agentAuth("owner-token", "101"),
          input: elevateInput("race-elevation", [
            { kind: "goal", id: "goal-vacation", operations: ["update"] },
          ]),
        }),
      );
      const proposal = await f.service.propose({
        ...agentAuth("owner-token", "101"),
        input: proposeInput("race-proposal"),
      });
      let entered!: () => void;
      let release!: () => void;
      const enteredLoad = new Promise<void>((resolve) => (entered = resolve));
      const gate = new Promise<void>((resolve) => (release = resolve));
      f.setLoadBarrier(async () => {
        entered();
        await gate;
      });
      const applying = f.service.applyFromAgent({
        ...agentAuth("owner-token", "101"),
        input: decisionInput("race-apply", proposal.proposal.id),
      });
      await enteredLoad;
      change(f, elevated.grant.id);
      release();
      await assert.rejects(applying, PatchPlanningAuthorizationError);
      assert.equal(f.applyCount(), 0);
      assert.equal(
        f.storage.patchPlanning().getProposal(householdId, proposal.proposal.id)?.status,
        "pending",
      );
    } finally {
      f.close();
    }
  }

  await attemptMutationDuringLoad((f, grantId) => {
    f.storage.patchPlanning().revokeGrant({
      householdId,
      grantId,
      requestId: "race-revoke-grant",
      user: f.owner,
      sessionId: "101",
      revokedAt: "2026-10-12T12:10:00.000Z",
    });
  });
  await attemptMutationDuringLoad((f) => {
    const lowered = new DatabaseSync(f.path);
    try {
      lowered
        .prepare(
          "UPDATE household_memberships SET role='read-only' WHERE household_id=? AND issuer=? AND subject=?",
        )
        .run(householdId, f.owner.issuer, f.owner.subject);
    } finally {
      lowered.close();
    }
  });
  await attemptMutationDuringLoad((f) => {
    assert.ok(
      f.storage.patchPlanning().findActiveGrant({
        householdId,
        user: f.owner,
        sessionId: "101",
        resourceKey: "goal:goal-vacation:update",
        now: nowStart,
      }),
      "the grant remains active until its normal expiry",
    );
    f.endSession("101");
  });
});

test("a stale immutable proposal can be rejected, but a reviewer whose role is downgraded cannot", async () => {
  const f = fixture();
  try {
    f.startSession("102", f.reader);
    const proposal = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("stale-rejection-proposal"),
    });
    f.changeRevision("householdStrategy", 9);

    const rejected = await f.service.reject(
      f.human({
        ...humanAuth("owner-token"),
        input: decisionInput("stale-proposal-rejection", proposal.proposal.id),
      }),
    );
    assert.equal(rejected.proposal.status, "rejected");
    assert.equal(rejected.proposal.decidedBy?.subject, f.owner.subject);
    assert.equal(f.applyCount(), 0, "rejecting never runs the financial apply callback");

    f.changeRevision("householdStrategy", revisions.householdStrategy);
    const second = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("revoked-reviewer-proposal"),
    });
    const downgrade = new DatabaseSync(f.path);
    try {
      downgrade
        .prepare(
          "UPDATE household_memberships SET role='read-only' WHERE household_id=? AND issuer=? AND subject=?",
        )
        .run(householdId, f.owner.issuer, f.owner.subject);
    } finally {
      downgrade.close();
    }
    await assert.rejects(
      f.service.reject(
        f.human({
          ...humanAuth("owner-token"),
          input: decisionInput("downgraded-reviewer-rejection", second.proposal.id),
        }),
      ),
      PatchPlanningAuthorizationError,
      "review permission is read from the current membership after identity verification",
    );
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, second.proposal.id)?.status,
      "pending",
    );
  } finally {
    f.close();
  }
});

test("reviewers with type-level create rights can reject stale proposals whose targets disappeared", async () => {
  const f = fixture();
  try {
    f.startSession("102", f.reader);
    const goalProposal = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("deleted-goal-proposal"),
    });
    const obligationProposal = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("deleted-obligation-proposal", obligationAction()),
    });

    // Simulate each exact update target disappearing while preserving the
    // reviewer’s resource-type authority to create that kind of record.
    f.removeRight(f.owner.subject, "goal:goal-vacation:update");
    f.addRight(f.owner.subject, "goal:patch-create-capability:create");
    f.removeRight(f.editor.subject, "obligation:obligation-car:update");
    f.addRight(f.editor.subject, "obligation:patch-create-capability:create");

    const ownerQueue = await f.service.reviewQueue(humanAuth("owner-token"));
    assert.deepEqual(
      ownerQueue.map((item) => item.id),
      [goalProposal.proposal.id],
    );
    const editorQueue = await f.service.reviewQueue(humanAuth("editor-token"));
    assert.deepEqual(
      editorQueue.map((item) => item.id),
      [obligationProposal.proposal.id],
    );

    await assert.rejects(
      f.service.apply(
        f.human({
          ...humanAuth("owner-token"),
          input: decisionInput("apply-deleted-goal", goalProposal.proposal.id),
        }),
      ),
      PatchPlanningAuthorizationError,
      "create authority may permit rejection but cannot authorize applying a missing update target",
    );

    const goalDecision = await f.service.reject(
      f.human({
        ...humanAuth("owner-token"),
        input: decisionInput("reject-deleted-goal", goalProposal.proposal.id),
      }),
    );
    const obligationDecision = await f.service.reject(
      f.human({
        ...humanAuth("editor-token"),
        input: decisionInput("reject-deleted-obligation", obligationProposal.proposal.id),
      }),
    );
    assert.equal(goalDecision.proposal.status, "rejected");
    assert.equal(obligationDecision.proposal.status, "rejected");
    assert.equal(goalDecision.proposal.decidedBy?.subject, f.owner.subject);
    assert.equal(obligationDecision.proposal.decidedBy?.subject, f.editor.subject);
    assert.equal(f.applyCount(), 0);
  } finally {
    f.close();
  }
});

test("an expired conversation or grant cannot authorize a Patch write", async () => {
  const f = fixture();
  try {
    f.startSession("101", f.owner);
    const grant = await f.service.elevate(
      f.human({
        ...agentAuth("owner-token", "101"),
        input: elevateInput("short-grant", [
          { kind: "goal", id: "goal-vacation", operations: ["update"] },
        ]),
      }),
    );
    const proposal = await f.service.propose({
      ...agentAuth("owner-token", "101"),
      input: proposeInput("expiring-proposal"),
    });
    assert.ok(Date.parse(grant.grant.expiresAt) <= Date.parse(nowStart) + 30 * 60_000);

    f.setNow("2026-10-12T12:29:00.000Z");
    await f.service.context(agentAuth("owner-token", "101"));
    f.setNow("2026-10-12T12:31:00.000Z");
    await assert.rejects(
      f.service.applyFromAgent({
        ...agentAuth("owner-token", "101"),
        input: decisionInput("expired-grant-apply", proposal.proposal.id),
      }),
      PatchPlanningAuthorizationError,
    );

    f.setNow("2026-10-12T13:02:00.000Z");
    await assert.rejects(
      f.service.context(agentAuth("owner-token", "101")),
      PatchPlanningAuthorizationError,
      "the session resolver rejects an idle-expired Patch conversation",
    );
  } finally {
    f.close();
  }
});

test("proposal replay, changed request payload, stale revisions, rollback, and actor audit are durable", async () => {
  const f = fixture();
  try {
    f.startSession("101", f.owner);
    f.startSession("102", f.reader);
    const input = proposeInput("durable-proposal");
    const first = await f.service.propose({ ...agentAuth("reader-token", "102"), input });
    const replay = await f.service.propose({ ...agentAuth("reader-token", "102"), input });
    assert.equal(first.proposal.id, replay.proposal.id);
    assert.equal(replay.replayed, true);
    await assert.rejects(
      f.service.propose({
        ...agentAuth("reader-token", "102"),
        input: proposeInput("durable-proposal", goalAction("goal-vacation", "Changed payload")),
      }),
      /different operation or payload/,
    );

    f.changeRevision("householdStrategy", 9);
    await assert.rejects(
      f.service.apply(
        f.human({
          ...humanAuth("owner-token"),
          input: decisionInput("stale-source-apply", first.proposal.id),
        }),
      ),
      PatchPlanningConflictError,
      "the real current source revision is rechecked before review apply",
    );
    assert.equal(f.applyCount(), 0);
    f.changeRevision("householdStrategy", revisions.householdStrategy);

    f.setApplyImplementation(() => {
      f.storage.goalPolicies().saveSnapshot({
        householdId,
        asOfOn: "2026-10-12",
        goals: [],
        reserves: [],
        coverageInputs: [],
        expectedRevision: 0,
        requestId: "synthetic-canonical-save-before-failure",
        actor: { ...f.owner, role: "owner" },
      });
      throw new Error("synthetic canonical save failure after nested write");
    });
    await assert.rejects(
      f.service.apply(
        f.human({
          ...humanAuth("owner-token"),
          input: decisionInput("atomic-save-failure", first.proposal.id),
        }),
      ),
      /synthetic canonical save failure/,
    );
    assert.equal(f.storage.goalPolicies().latestSnapshot(householdId), null);
    assert.equal(
      f.storage.patchPlanning().getProposal(householdId, first.proposal.id)?.status,
      "pending",
    );
    const database = new DatabaseSync(f.path);
    try {
      const receipt = database
        .prepare(
          "SELECT request_id FROM patch_planning_receipts WHERE household_id=? AND request_id=?",
        )
        .get(householdId, "atomic-save-failure");
      assert.equal(
        receipt,
        undefined,
        "the permanent receipt must roll back with the failed canonical write",
      );
    } finally {
      database.close();
    }
    const proposalAudit = f.storage
      .forHousehold(householdId)
      .listAuditEvents()
      .filter(
        (event) =>
          event.entityType === "patch_planning_proposal" && event.entityId === first.proposal.id,
      );
    assert.deepEqual(
      proposalAudit.map((event) => [event.action, event.actor?.subject]),
      [["patch-proposal.created", f.reader.subject]],
    );
  } finally {
    f.close();
  }
});

test("a successful write receipt replays before checking changed source revisions", async () => {
  const f = fixture();
  try {
    f.startSession("102", f.reader);
    const proposal = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: proposeInput("receipt-proposal"),
    });
    let writes = 0;
    f.setApplyImplementation(({ proposal: pending, reviewer }) => {
      writes += 1;
      const result = { resourceId: pending.action.resourceId, actor: reviewer.subject };
      f.changeRevision("goalPolicy", 4);
      return result;
    });
    const request = f.human({
      ...humanAuth("owner-token"),
      input: decisionInput("same-successful-apply", proposal.proposal.id),
    });
    const first = await f.service.apply(request);
    assert.equal(first.proposal.status, "applied");
    const replay = await f.service.apply(request);
    assert.equal(replay.replayed, true);
    assert.deepEqual(replay.result, first.result);
    assert.equal(writes, 1, "retry returns the durable result without a second canonical write");

    const secondProposal = await f.service.propose({
      ...agentAuth("reader-token", "102"),
      input: {
        ...proposeInput("receipt-proposal-two", goalAction("goal-vacation", "Changed label")),
        expectedSourceRevisions: f.revisions(),
      },
    });
    await assert.rejects(
      f.service.apply(
        f.human({
          ...humanAuth("owner-token"),
          input: {
            ...decisionInput("same-successful-apply", secondProposal.proposal.id),
            expectedSourceRevisions: f.revisions(),
          },
        }),
      ),
      /different operation or payload/,
      "a permanent request id cannot be repurposed for another proposal",
    );
    assert.equal(writes, 1);
  } finally {
    f.close();
  }
});

test("proposal parser rejects unknown fields and cross-kind records before trusting model data", () => {
  const safe = proposeInput("parser-safe");
  assert.equal(parsePatchPlanningProposeInput(safe).action.kind, "goal");
  assert.throws(
    () => parsePatchPlanningProposeInput({ ...safe, owner: true }),
    /unsupported fields/,
  );
  assert.throws(
    () =>
      parsePatchPlanningProposeInput({
        ...safe,
        action: { ...safe.action, grantId: "forged-grant" },
      }),
    /unsupported fields/,
  );
  assert.throws(
    () =>
      parsePatchPlanningProposeInput({
        ...safe,
        action: { ...safe.action, record: { ...safe.action.record, householdRole: "owner" } },
      }),
    /unsupported fields/,
  );
  assert.throws(
    () =>
      parsePatchPlanningProposeInput({
        ...safe,
        action: {
          ...safe.action,
          kind: "goal",
          record: { id: "obligation-car", amount: "forged" },
        },
      }),
    /unsupported fields/,
  );

  const budget = {
    ...safe,
    action: {
      kind: "budget-category",
      operation: "update",
      resourceId: "budget-discretionary",
      record: {
        category: { id: "budget-discretionary", label: "Flexible" },
        allocation: { id: "flexible", admin: true },
      },
    },
  };
  assert.throws(() => parsePatchPlanningProposeInput(budget), /unsupported fields/);

  const obligation = {
    ...safe,
    action: {
      kind: "obligation",
      operation: "update",
      resourceId: "obligation-car",
      record: {
        id: "obligation-car",
        label: "Synthetic loan",
        amount: { status: "known", value: { currency: "USD", minor: "15000" } },
        schedule: { kind: "monthly", day: 15 },
        nextDueOn: "2026-10-15",
        essential: true,
        owner: "forged",
      },
    },
  };
  assert.throws(() => parsePatchPlanningProposeInput(obligation), /not allowed|unsupported fields/);
});
