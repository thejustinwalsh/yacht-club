import { createHash } from "node:crypto";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import type { PatchPlanningProposal } from "../storage/patch-planning.ts";
import type { PushDeliveryClaim, PushDeliveryIntentInput } from "../storage/push-delivery.ts";

export type PatchPlanningReviewRecipient = Readonly<{
  identity: VerifiedAccessIdentity;
  role: HouseholdRole;
  deviceIds: readonly string[];
}>;

type PlanningStore = Readonly<{
  listProposals(
    householdId: string,
    status?: "pending" | "applied" | "rejected",
  ): readonly PatchPlanningProposal[] | Promise<readonly PatchPlanningProposal[]>;
  getProposal(
    householdId: string,
    proposalId: string,
  ): PatchPlanningProposal | null | Promise<PatchPlanningProposal | null>;
}>;

type MembershipStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
}>;

type PushStore = Readonly<{
  listPatchPlanningReviewRecipients(
    householdId: string,
  ): readonly PatchPlanningReviewRecipient[] | Promise<readonly PatchPlanningReviewRecipient[]>;
}>;

type PlanningResource = Readonly<{
  kind: PatchPlanningProposal["action"]["kind"];
  id: string;
}>;

export type PatchPlanningCanMutate = (
  input: Readonly<{
    identity: VerifiedAccessIdentity;
    householdId: string;
    role: HouseholdRole;
    resource: PlanningResource;
    operation: PatchPlanningProposal["action"]["operation"];
  }>,
) => boolean | Promise<boolean>;

export type PatchPlanningNotificationEnqueuer = (
  input: Omit<PushDeliveryIntentInput, "nowMs">,
) => void | Promise<void>;

function validId(value: unknown, label: string, max = 256): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.length > max ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function notificationId(
  householdId: string,
  proposalId: string,
  identity: VerifiedAccessIdentity,
  deviceId: string,
): string {
  const digest = createHash("sha256")
    .update(householdId)
    .update("\0")
    .update(proposalId)
    .update("\0")
    .update(identity.issuer)
    .update("\0")
    .update(identity.subject)
    .update("\0")
    .update(deviceId)
    .digest("hex");
  return `patch-planning-review:${digest}`;
}

function proposalIdFromPath(path: string): string | null {
  try {
    const url = new URL(path, "https://yacht-club.invalid");
    if (
      url.origin !== "https://yacht-club.invalid" ||
      url.pathname !== "/plan-requests" ||
      url.hash ||
      [...url.searchParams.keys()].join(",") !== "proposal" ||
      url.searchParams.getAll("proposal").length !== 1
    )
      return null;
    return validId(url.searchParams.get("proposal"), "Proposal id");
  } catch {
    return null;
  }
}

/**
 * Produces minimal review hints for the existing durable push outbox. The caller
 * supplies current members and the plan service's resource-specific permission
 * predicate; no proposal record or financial detail enters the push payload.
 */
export function createPatchPlanningNotificationService(
  options: Readonly<{
    proposals: PlanningStore;
    recipients: PushStore;
    memberships: MembershipStore;
    canMutate: PatchPlanningCanMutate;
    enqueue: PatchPlanningNotificationEnqueuer;
    now?: () => Date;
  }>,
) {
  const now = options.now ?? (() => new Date());

  async function canReview(
    proposal: PatchPlanningProposal,
    identity: VerifiedAccessIdentity,
    role: HouseholdRole,
  ): Promise<boolean> {
    if (proposal.status !== "pending") return false;
    if (proposal.expiresAt !== null && Date.parse(proposal.expiresAt) <= now().getTime())
      return false;
    return options.canMutate({
      identity,
      householdId: proposal.householdId,
      role,
      resource: { kind: proposal.action.kind, id: proposal.action.resourceId },
      operation: proposal.action.operation,
    });
  }

  async function reconcile(householdIdInput: string) {
    const householdId = validId(householdIdInput, "Household id");
    const [proposals, recipients] = await Promise.all([
      options.proposals.listProposals(householdId, "pending"),
      options.recipients.listPatchPlanningReviewRecipients(householdId),
    ]);
    let intents = 0;
    let skipped = 0;
    for (const proposal of proposals) {
      if (proposal.householdId !== householdId || proposal.status !== "pending") continue;
      const proposalId = validId(proposal.id, "Proposal id");
      for (const recipient of recipients) {
        const identity = {
          issuer: validId(recipient.identity.issuer, "Reviewer issuer"),
          subject: validId(recipient.identity.subject, "Reviewer subject"),
        };
        if (!(await canReview(proposal, identity, recipient.role))) continue;
        const devices = [
          ...new Set(recipient.deviceIds.map((device) => validId(device, "Device id", 128))),
        ].sort();
        for (const deviceId of devices) {
          await options.enqueue({
            version: 1,
            householdId,
            notificationId: notificationId(householdId, proposalId, identity, deviceId),
            recipient: identity,
            deviceIds: [deviceId],
            title: "Household plan proposal ready",
            body: "Review a proposed household plan change.",
            path: `/plan-requests?proposal=${encodeURIComponent(proposalId)}`,
          });
          intents++;
        }
        if (devices.length === 0) skipped++;
      }
    }
    return { intents, skipped } as const;
  }

  async function reconcileAll(householdIds: readonly string[]) {
    let intents = 0;
    let skipped = 0;
    for (const householdId of [...new Set(householdIds)].sort()) {
      const result = await reconcile(householdId);
      intents += result.intents;
      skipped += result.skipped;
    }
    return { intents, skipped } as const;
  }

  /** Rechecks pending state, membership, and the exact resource right before send. */
  async function isCurrent(claim: PushDeliveryClaim): Promise<boolean> {
    if (!claim.notificationId.startsWith("patch-planning-review:")) return true;
    if (claim.householdId.length === 0) return false;
    const proposalId = proposalIdFromPath(claim.path);
    if (!proposalId) return false;
    const proposal = await options.proposals.getProposal(claim.householdId, proposalId);
    if (!proposal || proposal.householdId !== claim.householdId || proposal.status !== "pending")
      return false;
    const membership = await options.memberships.getMembership({
      householdId: claim.householdId,
      issuer: claim.recipient.issuer,
      subject: claim.recipient.subject,
    });
    if (!membership || membership.householdId !== claim.householdId) return false;
    if (!(await canReview(proposal, claim.recipient, membership.role))) return false;
    return (
      notificationId(claim.householdId, proposalId, claim.recipient, claim.deviceId) ===
      claim.notificationId
    );
  }

  return Object.freeze({ reconcile, reconcileAll, isCurrent });
}
