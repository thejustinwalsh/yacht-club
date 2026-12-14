import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import type {
  PushDeliveryClaim,
  PushDeliveryIntentInput,
  PushDeliveryOutcome,
} from "../storage/push-delivery.ts";
import { PushDeliveryLeaseError } from "../storage/push-delivery.ts";
import type { PushSubscriptionActor } from "../storage/push-subscriptions.ts";

export type PushSender = Readonly<{
  send(
    target: PushDeliveryClaim["target"],
    payload: Readonly<{
      version: 1;
      notificationId: string;
      title: string;
      body: string;
      path: string;
    }>,
  ): Promise<Readonly<{ status: number }>>;
}>;
type MembershipStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
}>;
export class PushRecipientNotAuthorizedError extends Error {
  override name = "PushRecipientNotAuthorizedError";
}
type PushDeliveryRepository = Readonly<{
  enqueue(input: PushDeliveryIntentInput): void;
  claim(nowMs: number, limit?: number): readonly PushDeliveryClaim[];
  refreshClaim(
    input: Readonly<{
      householdId: string;
      notificationId: string;
      deviceId: string;
      leaseToken: string;
      nowMs: number;
    }>,
  ): PushDeliveryClaim["target"] | null;
  isCurrent?(claim: PushDeliveryClaim): boolean | Promise<boolean>;
  finish(
    input: Readonly<{
      householdId: string;
      notificationId: string;
      deviceId: string;
      leaseToken: string;
      outcome: PushDeliveryOutcome;
      status?: number;
      nowMs: number;
    }>,
  ): void;
}>;
function path(value: string): string {
  if (value.length > 2048) throw new TypeError("Push notification path is not allowed.");
  try {
    const url = new URL(value, "https://yacht-club.invalid");
    if (
      url.origin !== "https://yacht-club.invalid" ||
      !new Set([
        "/paycheck-reviews",
        "/month-end-reviews",
        "/plan-requests",
        "/plan",
        "/investments",
        "/accounts",
      ]).has(url.pathname)
    )
      throw new Error();
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    throw new TypeError("Push notification path is not allowed.");
  }
}
async function member(
  memberships: MembershipStore,
  householdId: string,
  recipient: PushSubscriptionActor,
): Promise<void> {
  const result = await memberships.getMembership({
    householdId,
    issuer: recipient.issuer,
    subject: recipient.subject,
  });
  if (!result || result.householdId !== householdId)
    throw new PushRecipientNotAuthorizedError("Push recipient is no longer a household member.");
}
export function createPushDeliveryService(
  options: Readonly<{
    memberships: MembershipStore;
    store: PushDeliveryRepository;
    sender: PushSender;
    nowMs?: () => number;
  }>,
) {
  const nowMs = options.nowMs ?? (() => Date.now());
  const finish = (
    input: Readonly<{
      householdId: string;
      notificationId: string;
      deviceId: string;
      leaseToken: string;
      outcome: PushDeliveryOutcome;
      status?: number;
      nowMs: number;
    }>,
  ): boolean => {
    try {
      options.store.finish(input);
      return true;
    } catch (error) {
      if (error instanceof PushDeliveryLeaseError) return false;
      throw error;
    }
  };
  const current = async (claim: PushDeliveryClaim): Promise<boolean> =>
    options.store.isCurrent ? await options.store.isCurrent(claim) : true;
  const expireStale = (claim: PushDeliveryClaim): boolean =>
    finish({
      householdId: claim.householdId,
      notificationId: claim.notificationId,
      deviceId: claim.deviceId,
      leaseToken: claim.leaseToken,
      outcome: "expired",
      status: 410,
      nowMs: nowMs(),
    });
  async function enqueue(input: Omit<PushDeliveryIntentInput, "nowMs">): Promise<void> {
    await member(options.memberships, input.householdId, input.recipient);
    options.store.enqueue({ ...input, path: path(input.path), nowMs: nowMs() });
  }
  async function deliverPending(
    limit = 20,
  ): Promise<Readonly<{ claimed: number; succeeded: number; retried: number; disabled: number }>> {
    const claims = options.store.claim(nowMs(), limit);
    let succeeded = 0;
    let retried = 0;
    let disabled = 0;
    for (const claim of claims) {
      const authorized = await options.memberships.getMembership({
        householdId: claim.householdId,
        issuer: claim.recipient.issuer,
        subject: claim.recipient.subject,
      });
      if (!authorized || authorized.householdId !== claim.householdId) {
        if (
          finish({
            householdId: claim.householdId,
            notificationId: claim.notificationId,
            deviceId: claim.deviceId,
            leaseToken: claim.leaseToken,
            outcome: "expired",
            status: 403,
            nowMs: nowMs(),
          })
        )
          disabled++;
        continue;
      }
      const target = options.store.refreshClaim({
        householdId: claim.householdId,
        notificationId: claim.notificationId,
        deviceId: claim.deviceId,
        leaseToken: claim.leaseToken,
        nowMs: nowMs(),
      });
      if (!(await current(claim))) {
        if (expireStale(claim)) disabled++;
        continue;
      }
      if (!target || !target.enabled) {
        if (
          finish({
            householdId: claim.householdId,
            notificationId: claim.notificationId,
            deviceId: claim.deviceId,
            leaseToken: claim.leaseToken,
            outcome: "expired",
            status: 410,
            nowMs: nowMs(),
          })
        )
          disabled++;
        continue;
      }
      let result: Readonly<{ status: number }>;
      try {
        result = await options.sender.send(target, {
          version: 1,
          notificationId: claim.notificationId,
          title: target.privacyMode === "minimal" ? "Yacht Club review" : claim.title,
          body: target.privacyMode === "minimal" ? "A household review is ready." : claim.body,
          path: claim.path,
        });
      } catch {
        // The provider request may already have escaped before its error. A
        // stale review must not become a retryable application receipt.
        if (!(await current(claim))) {
          if (expireStale(claim)) disabled++;
          continue;
        }
        if (
          finish({
            householdId: claim.householdId,
            notificationId: claim.notificationId,
            deviceId: claim.deviceId,
            leaseToken: claim.leaseToken,
            outcome: "retry",
            nowMs: nowMs(),
          })
        )
          retried++;
        continue;
      }
      // This cannot retract a provider notification already accepted during
      // the await; it only prevents a stale worker from publishing success.
      if (!(await current(claim))) {
        if (expireStale(claim)) disabled++;
        continue;
      }
      if (result.status === 404 || result.status === 410) {
        if (
          finish({
            householdId: claim.householdId,
            notificationId: claim.notificationId,
            deviceId: claim.deviceId,
            leaseToken: claim.leaseToken,
            outcome: "gone",
            status: result.status,
            nowMs: nowMs(),
          })
        )
          disabled++;
      } else if (result.status >= 200 && result.status < 300) {
        if (
          finish({
            householdId: claim.householdId,
            notificationId: claim.notificationId,
            deviceId: claim.deviceId,
            leaseToken: claim.leaseToken,
            outcome: "succeeded",
            status: result.status,
            nowMs: nowMs(),
          })
        )
          succeeded++;
      } else {
        if (
          finish({
            householdId: claim.householdId,
            notificationId: claim.notificationId,
            deviceId: claim.deviceId,
            leaseToken: claim.leaseToken,
            outcome: "retry",
            status: result.status,
            nowMs: nowMs(),
          })
        )
          retried++;
      }
    }
    return { claimed: claims.length, succeeded, retried, disabled };
  }
  return Object.freeze({ enqueue, deliverPending });
}
