import { randomUUID } from "node:crypto";
import { projectOfflinePlan, type OfflinePlanProjection } from "../domain/src/offline-plan.ts";
import type { HouseholdPlanSnapshot } from "../storage/index.ts";
import {
  householdRoles,
  type HouseholdRole,
  type VerifiedAccessIdentity,
} from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import {
  validateOfflineEnvelopeContext,
  type OfflineEnvelopeContext,
} from "../security/offline-envelope.ts";
import type { OfflineAuthorizedPlan } from "../security/offline-authorization.ts";

const MAX_TTL_SECONDS = 24 * 60 * 60;
const DEVICE_ID = /^[A-Za-z0-9_-]{22,86}$/;
const KEY_ID = /^[A-Za-z0-9_-]{1,64}$/;

export type OfflineSnapshot = OfflineAuthorizedPlan;

export type OfflineSnapshotStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | Promise<Readonly<{ householdId: string; role: HouseholdRole } | null>>
    | null;
  getHouseholdPlan(
    householdId: string,
  ): HouseholdPlanSnapshot | Promise<HouseholdPlanSnapshot | null> | null;
}>;

export type OfflineSnapshotSigner = Readonly<{
  sign(
    input: Readonly<{
      context: OfflineEnvelopeContext;
      plan: OfflinePlanProjection;
      keyId: string;
    }>,
  ): Promise<string> | string;
}>;

export type OfflineBindingDeriver = (
  input: Readonly<{
    issuer: string;
    subject: string;
    householdId: string;
    role: HouseholdRole;
    deviceId: string;
  }>,
) => Promise<string> | string;

export class OfflineSnapshotAuthorizationError extends Error {
  override name = "OfflineSnapshotAuthorizationError";
}

export class OfflineSnapshotUnavailableError extends Error {
  override name = "OfflineSnapshotUnavailableError";
}

function validText(value: unknown, label: string, max = 256): asserts value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > max ||
    [...value].some((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code < 32 || code === 127;
    })
  )
    throw new TypeError(`${label} is invalid.`);
}

function validateDeviceId(deviceId: string): void {
  validText(deviceId, "Device id", 86);
  if (!DEVICE_ID.test(deviceId)) throw new TypeError("Device id must be random base64url text.");
}

function projectPlan(plan: HouseholdPlanSnapshot, householdId: string): OfflinePlanProjection {
  if (!plan || typeof plan !== "object" || plan.setupRevision < 1) {
    throw new OfflineSnapshotUnavailableError("A completed household plan is required.");
  }
  if (plan.householdId !== householdId)
    throw new OfflineSnapshotAuthorizationError("Household plan scope mismatch.");
  if (plan.sourceDraft.asOfOn.status !== "known")
    throw new OfflineSnapshotUnavailableError("A dated household plan is required.");
  return projectOfflinePlan({
    setupRevision: plan.setupRevision,
    completedAt: plan.completedAt,
    source: { asOf: plan.sourceDraft.asOfOn.value },
    preview: plan.payPeriodPreview,
  });
}

function sameAuthorization(
  first: Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>,
  second: Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>,
): boolean {
  return (
    first.role === second.role &&
    first.actor.issuer === second.actor.issuer &&
    first.actor.subject === second.actor.subject
  );
}

export function createOfflineSnapshotService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: OfflineSnapshotStore;
    bindDevice: OfflineBindingDeriver;
    signer: OfflineSnapshotSigner;
    keyId: string;
    clock?: () => Date;
    ttlSeconds: number;
  }>,
) {
  if (
    !Number.isSafeInteger(options.ttlSeconds) ||
    options.ttlSeconds <= 0 ||
    options.ttlSeconds > MAX_TTL_SECONDS
  )
    throw new TypeError("Offline snapshot TTL must be a positive duration of at most 24 hours.");
  validText(options.keyId, "Signing key id");
  if (!KEY_ID.test(options.keyId)) throw new TypeError("Signing key id is invalid.");
  const clock = options.clock ?? (() => new Date());

  async function authorize(accessToken: string, householdId: string) {
    const actor = await options.verifier.authenticate(accessToken);
    const membership = await options.store.getMembership({
      issuer: actor.issuer,
      subject: actor.subject,
      householdId,
    });
    if (
      !membership ||
      membership.householdId !== householdId ||
      !householdRoles.includes(membership.role)
    )
      throw new OfflineSnapshotAuthorizationError(
        "The authenticated identity cannot access this household.",
      );
    return { actor, role: membership.role } as const;
  }

  async function issue(
    input: Readonly<{ accessToken: string; householdId: string; deviceId: string }>,
  ): Promise<OfflineSnapshot> {
    validText(input.householdId, "Household id");
    validateDeviceId(input.deviceId);
    const initial = await authorize(input.accessToken, input.householdId);
    const storedPlan = await options.store.getHouseholdPlan(input.householdId);
    if (storedPlan === null)
      throw new OfflineSnapshotUnavailableError("A completed household plan is required.");
    const plan = projectPlan(storedPlan, input.householdId);
    const afterRead = await authorize(input.accessToken, input.householdId);
    if (!sameAuthorization(initial, afterRead))
      throw new OfflineSnapshotAuthorizationError(
        "Household authorization changed while preparing the snapshot.",
      );
    const asOfDate = clock();
    const asOf = asOfDate.toISOString();
    const expiresAt = new Date(asOfDate.getTime() + options.ttlSeconds * 1000).toISOString();
    const context = Object.freeze({
      format: 1 as const,
      snapshotId: randomUUID(),
      householdBinding: await options.bindDevice({
        issuer: initial.actor.issuer,
        subject: initial.actor.subject,
        householdId: input.householdId,
        role: initial.role,
        deviceId: input.deviceId,
      }),
      deviceId: input.deviceId,
      asOf,
      expiresAt,
      sourceRevision: `${plan.setupRevision}:${plan.completedAt}`,
    });
    validateOfflineEnvelopeContext(context);
    validText(context.householdBinding, "Household binding");
    const signature = await options.signer.sign({ context, plan, keyId: options.keyId });
    const final = await authorize(input.accessToken, input.householdId);
    if (!sameAuthorization(initial, final))
      throw new OfflineSnapshotAuthorizationError(
        "Household authorization changed while signing the snapshot.",
      );
    validText(signature, "Snapshot signature", 4096);
    return Object.freeze({
      context,
      plan,
      authorization: Object.freeze({ keyId: options.keyId, signature }),
    });
  }

  return Object.freeze({ issue });
}
