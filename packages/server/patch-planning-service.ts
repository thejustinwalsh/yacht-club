import { randomUUID } from "node:crypto";
import {
  calculateGoalContribution,
  calculatePurchaseAffordability,
  type GoalContributionInput,
  type PurchasePlanningInput,
} from "../domain/src/patch-planning.ts";
import { isSupportedHouseholdTimeZone, type SetupDraftDto } from "../domain/src/setup.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import type { GoalPolicySnapshotDto } from "../domain/src/goal-policy.ts";
import type { MoneyDto } from "../domain/src/money.ts";
import type { VerifiedAccessIdentity, HouseholdRole } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type {
  openStorage,
  HouseholdPlanSnapshot,
  CurrentPaycheckAllocation,
} from "../storage/index.ts";
import type { PatchPlanningProposal as StoredPatchPlanningProposal } from "../storage/patch-planning.ts";
import type {
  PatchPlanningAuth,
  PatchPlanningContext,
  PatchPlanningElevationInput,
  PatchPlanningGrant,
  PatchPlanningHumanAuth,
  PatchPlanningProposal,
  PatchPlanningProposalResult,
  PatchPlanningPurchaseAssessment,
  PatchPlanningGoalAssessment,
  PatchPlanningResource,
  PatchPlanningResourceKind,
  PatchPlanningSourceRevisions,
  PatchPlanningTrackedAction,
} from "../agent/patch-planning-contract.ts";
import {
  parsePatchPlanningDecisionInput,
  parsePatchPlanningElevationInput,
  parsePatchPlanningProposeInput,
} from "../agent/patch-planning-contract.ts";

const SESSION_IDLE_MS = 30 * 60_000;
const SESSION_MAX_MS = 2 * 60 * 60_000;
const GRANT_MAX_MS = 30 * 60_000;

export class PatchPlanningAuthorizationError extends Error {
  override name = "PatchPlanningAuthorizationError";
}
export class PatchPlanningConflictError extends Error {
  override name = "PatchPlanningConflictError";
}

type Session = Readonly<{
  id: string;
  householdId: string;
  issuer: string;
  subject: string;
  startedAt: number;
  lastActivityAt: number;
  ended: boolean;
}>;
export type PatchPlanningLoadedState = Readonly<{
  householdId: string;
  setup: Readonly<{ revision: number | null; draft: SetupDraftDto | null }>;
  strategy: HouseholdStrategy | null;
  goalPolicy: GoalPolicySnapshotDto | null;
  records: PatchPlanningContext["records"];
  plan: HouseholdPlanSnapshot | null;
  currentAllocation: CurrentPaycheckAllocation | null;
}>;
type Storage = Pick<ReturnType<typeof openStorage>, "getMembership" | "patchPlanning">;
type Identity = VerifiedAccessIdentity;

/**
 * Server-owned Patch planning operations. The model may assess, read, and
 * propose. Human decisions and edit elevation are guarded by a separate
 * router-supplied control verifier, so a model tool cannot mint its own grant.
 */
export function createPatchPlanningService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    storage: Storage;
    sessions: Readonly<{
      resume(conversationId: string, identity: Identity): Session | null | Promise<Session | null>;
      /** Synchronous lifecycle check used inside the canonical-write transaction. */
      isActive(conversationId: string, identity: Identity, householdId: string): boolean;
    }>;
    sources: Readonly<{
      load(
        householdId: string,
        accessToken: string,
      ): PatchPlanningLoadedState | Promise<PatchPlanningLoadedState>;
      purchaseInput(
        state: PatchPlanningLoadedState,
        purchase: PurchasePlanningInput["purchase"],
        operatingCosts: PurchasePlanningInput["operatingCosts"],
        today: string,
      ): PurchasePlanningInput;
      goalInput(
        state: PatchPlanningLoadedState,
        goal: Readonly<{
          goalId?: string;
          target?: MoneyDto;
          deadlineOn?: string;
          alreadyFunded?: MoneyDto;
        }>,
        today: string,
      ): GoalContributionInput;
      resources(state: PatchPlanningLoadedState): readonly PatchPlanningResource[];
      canMutate(
        input: Readonly<{
          identity: Identity;
          householdId: string;
          role: HouseholdRole;
          resource: PatchPlanningResource;
          operation: "create" | "update";
        }>,
      ): boolean;
      validateProposal(
        input: Readonly<{
          state: PatchPlanningLoadedState;
          action: PatchPlanningTrackedAction;
          role: HouseholdRole;
        }>,
      ): void;
      /** Must save through the existing goal-policy, strategy, or setup service/store. */
      applyProposal(
        input: Readonly<{
          state: PatchPlanningLoadedState;
          proposal: PatchPlanningProposal;
          reviewer: Identity;
          /** Present only for agent-originated applies; checked again in the write transaction. */
          sessionId?: string;
          expectedSourceRevisions: PatchPlanningSourceRevisions;
          requestId: string;
        }>,
      ): unknown;
    }>;
    /** True only for an explicit user-control route, never a model tool invocation. */
    verifyHumanControl?(
      auth: PatchPlanningAuth | PatchPlanningHumanAuth,
      action: "apply" | "reject" | "elevate" | "revoke",
    ): boolean;
    now?: () => Date;
  }>,
) {
  const now = options.now ?? (() => new Date());

  function timestamp(date = now()): string {
    if (!Number.isFinite(date.getTime())) throw new TypeError("Current time is invalid.");
    return date.toISOString();
  }

  async function authorize(
    auth: PatchPlanningAuth | PatchPlanningHumanAuth,
    requireSession = false,
  ) {
    if (
      !auth ||
      typeof auth !== "object" ||
      typeof auth.accessToken !== "string" ||
      ("conversationId" in auth &&
        (typeof auth.conversationId !== "string" ||
          !/^[1-9]\d{0,15}$/.test(auth.conversationId))) ||
      (!("conversationId" in auth) &&
        (typeof auth.householdId !== "string" ||
          !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(auth.householdId)))
    )
      throw new TypeError("Patch planning authentication context is invalid.");
    const identity = await options.verifier.authenticate(auth.accessToken);
    const session =
      "conversationId" in auth
        ? await options.sessions.resume(auth.conversationId, identity)
        : null;
    if (
      requireSession &&
      (!session ||
        session.ended ||
        !("conversationId" in auth) ||
        session.id !== auth.conversationId ||
        session.issuer !== identity.issuer ||
        session.subject !== identity.subject)
    )
      throw new PatchPlanningAuthorizationError("An active Patch conversation is required.");
    if (
      session &&
      (session.ended ||
        !("conversationId" in auth) ||
        session.id !== auth.conversationId ||
        session.issuer !== identity.issuer ||
        session.subject !== identity.subject)
    )
      throw new PatchPlanningAuthorizationError("An active Patch conversation is required.");
    const householdId = session?.householdId ?? ("householdId" in auth ? auth.householdId : null);
    if (!householdId) throw new PatchPlanningAuthorizationError("Household access is required.");
    const membership = options.storage.getMembership({ ...identity, householdId });
    if (!membership || membership.householdId !== householdId)
      throw new PatchPlanningAuthorizationError("Household access is required.");
    return { identity, session, householdId, role: membership.role };
  }

  function householdToday(state: PatchPlanningLoadedState): {
    today: string | null;
    missingInputs: readonly string[];
  } {
    const timezone = state.setup.draft?.householdTimeZone;
    if (timezone?.status !== "known" || !isSupportedHouseholdTimeZone(timezone.value))
      return { today: null, missingInputs: ["household-time-zone"] };
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone.value,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now());
    const part = (name: string) => parts.find((item) => item.type === name)?.value;
    const year = part("year");
    const month = part("month");
    const day = part("day");
    if (!year || !month || !day) return { today: null, missingInputs: ["household-time-zone"] };
    return { today: `${year}-${month}-${day}`, missingInputs: [] };
  }

  function revisions(state: PatchPlanningLoadedState): PatchPlanningSourceRevisions {
    return {
      goalPolicy: state.goalPolicy?.revision ?? null,
      householdStrategy: state.strategy?.revision ?? null,
      setup: state.setup.revision,
    };
  }

  function resourcesCanMutate(
    identity: Identity,
    householdId: string,
    role: HouseholdRole,
    resources: readonly PatchPlanningResource[],
  ) {
    return resources.flatMap((resource) => {
      const operations = (["create", "update"] as const).filter((operation) =>
        options.sources.canMutate({ identity, householdId, role, resource, operation }),
      );
      return operations.length ? [{ ...resource, operations }] : [];
    });
  }

  function canReviewResource(
    identity: Identity,
    householdId: string,
    role: HouseholdRole,
    resource: PatchPlanningResource,
    operation: "create" | "update",
  ) {
    return (
      options.sources.canMutate({ identity, householdId, role, resource, operation }) ||
      // Review is not a financial write. A stale proposal whose update target
      // has since disappeared remains rejectable by someone allowed to create
      // that resource type, while apply still requires the exact live target.
      options.sources.canMutate({ identity, householdId, role, resource, operation: "create" })
    );
  }

  function requireHumanControl(
    auth: PatchPlanningAuth | PatchPlanningHumanAuth,
    action: "apply" | "reject" | "elevate" | "revoke",
  ) {
    if (!options.verifyHumanControl?.(auth, action))
      throw new PatchPlanningAuthorizationError("This action requires an explicit user control.");
  }

  function grantFrom(
    value: ReturnType<ReturnType<Storage["patchPlanning"]>["findActiveGrant"]>,
  ): PatchPlanningGrant | null {
    if (!value) return null;
    const grouped = new Map<
      string,
      PatchPlanningResource & { operations: ("create" | "update")[] }
    >();
    for (const key of value.resourceKeys) {
      const first = key.indexOf(":");
      const last = key.lastIndexOf(":");
      const kind = key.slice(0, first);
      const id = key.slice(first + 1, last);
      const operation = key.slice(last + 1);
      if (
        (kind !== "goal" && kind !== "budget-category" && kind !== "obligation") ||
        !id ||
        (operation !== "create" && operation !== "update")
      )
        throw new PatchPlanningAuthorizationError("Invalid planning edit scope.");
      const existing = grouped.get(`${kind}:${id}`);
      if (existing) existing.operations.push(operation);
      else grouped.set(`${kind}:${id}`, { kind, id, operations: [operation] });
    }
    const kindAndId = [...grouped.values()];
    return {
      id: value.id,
      householdId: value.householdId,
      user: value.user,
      sessionId: value.sessionId,
      resources: kindAndId,
      createdAt: value.createdAt,
      expiresAt: value.expiresAt,
      revokedAt: value.revokedAt,
    };
  }

  function guardApply(
    identity: Identity,
    householdId: string,
    proposal: PatchPlanningProposal,
    state: PatchPlanningLoadedState,
    sessionId?: string,
  ) {
    const membership = options.storage.getMembership({ ...identity, householdId });
    const resource = { kind: proposal.action.kind, id: proposal.action.resourceId };
    if (
      !membership ||
      membership.householdId !== householdId ||
      !options.sources.canMutate({
        identity,
        householdId,
        role: membership.role,
        resource,
        operation: proposal.action.operation,
      })
    )
      throw new PatchPlanningAuthorizationError("Your current access does not allow this change.");
    if (
      sessionId &&
      (!options.sessions.isActive(sessionId, identity, householdId) ||
        !options.storage.patchPlanning().findActiveGrant({
          householdId,
          user: identity,
          sessionId,
          resourceKey: resourceKey(resource, proposal.action.operation),
          now: timestamp(),
        }))
    )
      throw new PatchPlanningAuthorizationError(
        "Patch conversation or edit access has ended before the save.",
      );
    assertSameRevisions(proposal.sourceRevisions, revisions(state));
  }

  return Object.freeze({
    async context(auth: PatchPlanningAuth | PatchPlanningHumanAuth): Promise<PatchPlanningContext> {
      const { identity, session, householdId, role } = await authorize(auth);
      const state = await options.sources.load(householdId, auth.accessToken);
      const date = householdToday(state);
      const planningStore = options.storage.patchPlanning();
      const resources = options.sources.resources(state);
      const writableResources = resourcesCanMutate(identity, householdId, role, resources);
      const pendingProposals = planningStore
        .listProposals(householdId, "pending")
        .filter((proposal) => proposal.expiresAt === null || proposal.expiresAt > timestamp())
        .map(contractProposal);
      const grantResources = [
        ...resources,
        ...planningStore
          .listProposals(householdId)
          .filter((proposal) => session && proposal.sessionId === session.id)
          .map((proposal) => ({
            kind: proposal.action.kind,
            id: proposal.action.resourceId,
            operations: [proposal.action.operation],
          })),
      ];
      const activeGrants = session
        ? grantResources.flatMap((resource) => {
            return (resource.operations ?? ["update"]).flatMap((operation) => {
              const grant = planningStore.findActiveGrant({
                householdId,
                user: identity,
                sessionId: session!.id,
                resourceKey: resourceKey(resource, operation),
                now: timestamp(),
              });
              return grant ? [grantFrom(grant)!] : [];
            });
          })
        : [];
      const canReview = Object.fromEntries(
        (["goal", "budget-category", "obligation"] as const).map((kind) => [
          kind,
          writableResources.some((resource) => resource.kind === kind) ||
            options.sources.canMutate({
              identity,
              householdId,
              role,
              resource: { kind, id: "patch-create-capability" },
              operation: "create",
            }),
        ]),
      ) as Record<PatchPlanningResourceKind, boolean>;
      return {
        householdId,
        role,
        today: date.today,
        missingInputs: date.missingInputs,
        sourceRevisions: revisions(state),
        canPropose: true,
        writableResources,
        grants: uniqueGrants(activeGrants),
        pendingProposals,
        canReview,
        canCreate: Object.fromEntries(
          (["goal", "budget-category", "obligation"] as const).map((kind) => [
            kind,
            options.sources.canMutate({
              identity,
              householdId,
              role,
              resource: { kind, id: "patch-create-capability" },
              operation: "create",
            }),
          ]),
        ) as Record<PatchPlanningResourceKind, boolean>,
        records: state.records,
      };
    },

    async assessPurchase(
      request: PatchPlanningAuth &
        Readonly<{
          purchase: PurchasePlanningInput["purchase"];
          operatingCosts: PurchasePlanningInput["operatingCosts"];
        }>,
    ): Promise<PatchPlanningPurchaseAssessment> {
      const { householdId } = await authorize(request, true);
      const state = await options.sources.load(householdId, request.accessToken);
      const { today } = householdToday(state);
      if (!today) throw new TypeError("Household timezone is required to assess a purchase.");
      const input = options.sources.purchaseInput(
        state,
        request.purchase,
        request.operatingCosts,
        today,
      );
      if (input.currentOn !== today)
        throw new Error("Purchase input must use the trusted household date.");
      return { input, result: calculatePurchaseAffordability(input), today };
    },

    async assessGoal(
      request: PatchPlanningAuth &
        Readonly<{
          goal?: Readonly<{
            goalId?: string;
            target?: MoneyDto;
            deadlineOn?: string;
            alreadyFunded?: MoneyDto;
          }>;
        }>,
    ): Promise<PatchPlanningGoalAssessment> {
      const { householdId } = await authorize(request, true);
      const state = await options.sources.load(householdId, request.accessToken);
      const { today } = householdToday(state);
      if (!today) throw new TypeError("Household timezone is required to assess a goal.");
      const input = options.sources.goalInput(state, request.goal ?? {}, today);
      if (input.currentOn !== today)
        throw new Error("Goal input must use the trusted household date.");
      const calculated = calculateGoalContribution(input);
      const assumptions = request.goal?.goalId
        ? calculated.assumptions
        : [...calculated.assumptions, "A new goal is treated as having no amount set aside yet."];
      return { input, result: { ...calculated, assumptions }, today };
    },

    async propose(
      request: PatchPlanningAuth & Readonly<{ input: unknown }>,
    ): Promise<PatchPlanningProposalResult> {
      const input = parsePatchPlanningProposeInput(request.input);
      const { identity, session, householdId, role } = await authorize(request, true);
      const state = await options.sources.load(householdId, request.accessToken);
      const current = revisions(state);
      assertSameRevisions(input.expectedSourceRevisions, current);
      options.sources.validateProposal({ state, action: input.action, role });
      const createdAt = timestamp();
      const { proposal: storedProposal, replayed } = options.storage
        .patchPlanning()
        .createProposal({
          proposalId: randomUUID(),
          requestId: input.requestId,
          householdId,
          proposer: identity,
          sessionId: session!.id,
          action: input.action,
          sourceRevisions: current,
          createdAt,
          expiresAt: null,
        });
      const proposal = contractProposal(storedProposal);
      // The notification worker resolves eligible people against current
      // memberships and exact resource rights immediately before delivery.
      return {
        proposal,
        replayed,
        reviewRequired: true,
        reviewerResources: [
          {
            kind: proposal.action.kind,
            id: proposal.action.resourceId,
            operations: [proposal.action.operation],
          },
        ],
      };
    },

    async list(
      request: PatchPlanningAuth & Readonly<{ status?: "pending" | "applied" | "rejected" }>,
    ) {
      const { householdId } = await authorize(request, true);
      const proposals = options.storage.patchPlanning().listProposals(householdId, request.status);
      return proposals;
    },

    async reviewQueue(request: PatchPlanningHumanAuth) {
      const { identity, householdId, role } = await authorize(request);
      return options.storage
        .patchPlanning()
        .listProposals(householdId, "pending")
        .filter((proposal) => proposal.expiresAt === null || proposal.expiresAt > timestamp())
        .filter((proposal) =>
          canReviewResource(
            identity,
            householdId,
            role,
            { kind: proposal.action.kind, id: proposal.action.resourceId },
            proposal.action.operation,
          ),
        );
    },

    async apply(request: PatchPlanningHumanAuth & Readonly<{ input: unknown }>) {
      requireHumanControl(request, "apply");
      const input = parsePatchPlanningDecisionInput(request.input);
      const { identity, householdId, role } = await authorize(request);
      const store = options.storage.patchPlanning();
      const proposal = store.getProposal(householdId, input.proposalId);
      if (
        !proposal ||
        (proposal.status === "pending" &&
          proposal.expiresAt !== null &&
          proposal.expiresAt <= timestamp())
      )
        throw new PatchPlanningConflictError("Proposal is missing or expired.");
      const resource = { kind: proposal.action.kind, id: proposal.action.resourceId };
      if (
        !options.sources.canMutate({
          identity,
          householdId,
          role,
          resource,
          operation: proposal.action.operation,
        })
      )
        throw new PatchPlanningAuthorizationError(
          "Your current access does not allow this change.",
        );
      const state = await options.sources.load(householdId, request.accessToken);
      assertSameRevisions(input.expectedSourceRevisions, proposal.sourceRevisions);
      const decision = store.decideProposal({
        householdId,
        proposalId: input.proposalId,
        requestId: input.requestId,
        decision: "apply",
        reviewer: identity,
        decidedAt: timestamp(),
        expectedSourceRevisions: proposal.sourceRevisions,
        apply: (immutableProposal) => {
          guardApply(identity, householdId, contractProposal(immutableProposal), state);
          return options.sources.applyProposal({
            state,
            proposal: contractProposal(immutableProposal),
            reviewer: identity,
            expectedSourceRevisions: immutableProposal.sourceRevisions,
            requestId: input.requestId,
          });
        },
      });
      return { ...decision, proposal: contractProposal(decision.proposal) };
    },

    async applyFromAgent(request: PatchPlanningAuth & Readonly<{ input: unknown }>) {
      const input = parsePatchPlanningDecisionInput(request.input);
      const { identity, session, householdId, role } = await authorize(request, true);
      const store = options.storage.patchPlanning();
      const proposal = store.getProposal(householdId, input.proposalId);
      if (
        !proposal ||
        (proposal.status === "pending" &&
          proposal.expiresAt !== null &&
          proposal.expiresAt <= timestamp())
      )
        throw new PatchPlanningConflictError("Proposal is missing or expired.");
      const resource = { kind: proposal.action.kind, id: proposal.action.resourceId };
      if (
        !options.sources.canMutate({
          identity,
          householdId,
          role,
          resource,
          operation: proposal.action.operation,
        })
      )
        throw new PatchPlanningAuthorizationError(
          "Your current access does not allow this change.",
        );
      const grant = store.findActiveGrant({
        householdId,
        user: identity,
        sessionId: session!.id,
        resourceKey: resourceKey(resource, proposal.action.operation),
        now: timestamp(),
      });
      if (!grant)
        throw new PatchPlanningAuthorizationError(
          "This Patch conversation has no active edit permission for that resource.",
        );
      const state = await options.sources.load(householdId, request.accessToken);
      assertSameRevisions(input.expectedSourceRevisions, proposal.sourceRevisions);
      const decision = store.decideProposal({
        householdId,
        proposalId: input.proposalId,
        requestId: input.requestId,
        decision: "apply",
        reviewer: identity,
        decidedAt: timestamp(),
        expectedSourceRevisions: proposal.sourceRevisions,
        apply: (immutableProposal) => {
          guardApply(
            identity,
            householdId,
            contractProposal(immutableProposal),
            state,
            session!.id,
          );
          return options.sources.applyProposal({
            state,
            proposal: contractProposal(immutableProposal),
            reviewer: identity,
            sessionId: session!.id,
            expectedSourceRevisions: immutableProposal.sourceRevisions,
            requestId: input.requestId,
          });
        },
      });
      return { ...decision, proposal: contractProposal(decision.proposal) };
    },

    async reject(request: PatchPlanningHumanAuth & Readonly<{ input: unknown }>) {
      requireHumanControl(request, "reject");
      const input = parsePatchPlanningDecisionInput(request.input);
      const { identity, householdId } = await authorize(request);
      const store = options.storage.patchPlanning();
      const proposal = store.getProposal(householdId, input.proposalId);
      if (!proposal || (proposal.expiresAt !== null && proposal.expiresAt <= timestamp()))
        throw new PatchPlanningConflictError("Proposal is missing or expired.");
      assertSameRevisions(input.expectedSourceRevisions, proposal.sourceRevisions);

      const resource = { kind: proposal.action.kind, id: proposal.action.resourceId };
      const membership = options.storage.getMembership({ ...identity, householdId });
      if (
        !membership ||
        membership.householdId !== householdId ||
        !canReviewResource(
          identity,
          householdId,
          membership.role,
          resource,
          proposal.action.operation,
        )
      )
        throw new PatchPlanningAuthorizationError(
          "Your current access does not allow reviewing this change.",
        );
      // Rejecting records the review of this immutable proposal; it does not
      // write financial state and must remain possible after source changes.
      // Keep the fresh membership/permission check immediately before this
      // synchronous decision, after Access identity verification has awaited.
      return store.decideProposal({
        householdId,
        proposalId: input.proposalId,
        requestId: input.requestId,
        decision: "reject",
        reviewer: identity,
        decidedAt: timestamp(),
        expectedSourceRevisions: proposal.sourceRevisions,
      });
    },

    async elevate(request: PatchPlanningAuth & Readonly<{ input: unknown }>) {
      requireHumanControl(request, "elevate");
      const input: PatchPlanningElevationInput = parsePatchPlanningElevationInput(request.input);
      const { identity, session, householdId, role } = await authorize(request, true);
      await options.sources.load(householdId, request.accessToken);
      const requested = input.resources;
      const allowed = requested.flatMap((resource) => {
        const operations = resource.operations ?? [];
        const valid = operations.filter((operation) =>
          options.sources.canMutate({
            identity,
            householdId,
            role,
            resource,
            operation,
          }),
        );
        return valid.length ? [{ ...resource, operations: valid }] : [];
      });
      if (
        allowed.length !== requested.length ||
        allowed.some(
          (resource, index) => resource.operations?.length !== requested[index]?.operations?.length,
        )
      )
        throw new PatchPlanningAuthorizationError(
          "One or more selected records are outside your current permissions.",
        );
      const at = now();
      const idleExpiry = session!.lastActivityAt + SESSION_IDLE_MS;
      const hardExpiry = session!.startedAt + SESSION_MAX_MS;
      const expiryMs = Math.min(at.getTime() + GRANT_MAX_MS, idleExpiry, hardExpiry);
      if (!Number.isFinite(expiryMs) || expiryMs <= at.getTime())
        throw new PatchPlanningAuthorizationError("This Patch conversation has expired.");
      const grantResult = options.storage.patchPlanning().issueGrant({
        grantId: randomUUID(),
        requestId: input.requestId,
        householdId,
        user: identity,
        sessionId: session!.id,
        resourceKeys: allowed.flatMap((resource) =>
          (resource.operations ?? []).map((operation) => resourceKey(resource, operation)),
        ),
        createdAt: timestamp(at),
        expiresAt: timestamp(new Date(expiryMs)),
      });
      return { grant: grantFrom(grantResult.grant)!, grantedResources: allowed };
    },

    async revoke(request: PatchPlanningAuth & Readonly<{ grantId: string; requestId: string }>) {
      requireHumanControl(request, "revoke");
      const { identity, session, householdId } = await authorize(request, true);
      const grant = options.storage.patchPlanning().revokeGrant({
        householdId,
        grantId: request.grantId,
        requestId: request.requestId,
        user: identity,
        sessionId: session!.id,
        revokedAt: timestamp(),
      });
      return grantFrom(grant);
    },
  });
}

function resourceKey(resource: PatchPlanningResource, operation: "create" | "update"): string {
  return `${resource.kind}:${resource.id}:${operation}`;
}
function assertSameRevisions(
  expected: PatchPlanningSourceRevisions,
  actual: PatchPlanningSourceRevisions,
) {
  if (
    expected.goalPolicy !== actual.goalPolicy ||
    expected.householdStrategy !== actual.householdStrategy ||
    expected.setup !== actual.setup
  )
    throw new PatchPlanningConflictError("Planning sources changed; refresh before continuing.");
}
function uniqueGrants(grants: readonly PatchPlanningGrant[]): readonly PatchPlanningGrant[] {
  const result = new Map<string, PatchPlanningGrant>();
  for (const grant of grants) result.set(grant.id, grant);
  return [...result.values()];
}
function contractProposal(proposal: StoredPatchPlanningProposal): PatchPlanningProposal {
  return {
    ...proposal,
    action: proposal.action as PatchPlanningTrackedAction,
    ...(proposal.decidedAt ? { decidedAt: proposal.decidedAt } : {}),
    ...(proposal.decidedBy ? { decidedBy: proposal.decidedBy } : {}),
  };
}
