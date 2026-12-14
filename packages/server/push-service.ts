import type { VerifiedAccessIdentity, HouseholdRole } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type {
  PushDeleteWrite,
  PushPreferenceWrite,
  PushSubscription,
  PushSubscriptionActor,
  PushSubscriptionStore,
  PushSubscriptionWrite,
  PushWriteResult,
} from "../storage/push-subscriptions.ts";

export class PushAccessDeniedError extends Error {
  override name = "PushAccessDeniedError";
}
export type PushRequest = Readonly<{ accessToken: string; householdId: string }>;
export type RegisterPushRequest = PushRequest &
  Readonly<Omit<PushSubscriptionWrite, "householdId" | "actor" | "now">>;
export type UpdatePushRequest = PushRequest &
  Readonly<Omit<PushPreferenceWrite, "householdId" | "actor" | "now">>;
export type RemovePushRequest = PushRequest &
  Readonly<Omit<PushDeleteWrite, "householdId" | "actor" | "now">>;

type MembershipStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
}>;

type PushStore = Pick<
  PushSubscriptionStore,
  "listOwn" | "register" | "updatePreferences" | "remove"
>;

async function authorize(
  verifier: AccessIdentityVerifier,
  memberships: MembershipStore,
  request: PushRequest,
): Promise<VerifiedAccessIdentity> {
  const actor = await verifier.authenticate(request.accessToken);
  const membership = await memberships.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId: request.householdId,
  });
  if (!membership || membership.householdId !== request.householdId)
    throw new PushAccessDeniedError("Household membership is required for push subscriptions.");
  return actor;
}

export function createPushService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    memberships: MembershipStore;
    store: PushStore;
    now?: () => string;
  }>,
) {
  const now = options.now ?? (() => new Date().toISOString());
  async function list(request: PushRequest): Promise<readonly PushSubscription[]> {
    const actor = await authorize(options.verifier, options.memberships, request);
    return options.store.listOwn(request.householdId, actor);
  }
  async function register(request: RegisterPushRequest): Promise<PushWriteResult> {
    const actor = await authorize(options.verifier, options.memberships, request);
    const { deviceId, endpoint, p256dh, auth, enabled, privacyMode, requestId } = request;
    return options.store.register({
      householdId: request.householdId,
      actor,
      deviceId,
      endpoint,
      p256dh,
      auth,
      enabled,
      privacyMode,
      requestId,
      now: now(),
    });
  }
  async function updatePreferences(request: UpdatePushRequest): Promise<PushWriteResult> {
    const actor = await authorize(options.verifier, options.memberships, request);
    const { deviceId, enabled, privacyMode, requestId } = request;
    return options.store.updatePreferences({
      householdId: request.householdId,
      actor,
      deviceId,
      enabled,
      privacyMode,
      requestId,
      now: now(),
    });
  }
  async function remove(request: RemovePushRequest): Promise<void> {
    const actor = await authorize(options.verifier, options.memberships, request);
    const { deviceId, requestId } = request;
    return options.store.remove({
      householdId: request.householdId,
      actor,
      deviceId,
      requestId,
      now: now(),
    });
  }
  return Object.freeze({ list, register, updatePreferences, remove });
}

export type PushService = ReturnType<typeof createPushService>;
export type PushActor = PushSubscriptionActor;
