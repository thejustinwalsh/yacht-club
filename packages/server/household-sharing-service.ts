import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { VerifiedAccessIdentity } from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type {
  HouseholdInvitationActor,
  HouseholdInvitationMetadata,
  HouseholdInvitationStore,
  HouseholdMember,
  HouseholdMemberRole,
} from "../storage/household-invitations.ts";

type Membership = Readonly<{ householdId: string; role: HouseholdMemberRole }>;
type SharingStore = Pick<
  HouseholdInvitationStore,
  "create" | "accept" | "changeRole" | "revokeMember" | "revokeInvitation" | "list" | "listMembers"
> &
  Readonly<{
    findByDigest(
      tokenDigest: string,
    ): import("../storage/household-invitations.ts").HouseholdInvitation | null;
  }>;

export type HouseholdSharingStorage = Readonly<{
  transaction<T>(work: () => T): T;
  getMembership(
    input: Readonly<{ householdId: string; issuer: string; subject: string }>,
  ): Membership | null;
  householdInvitations(): SharingStore;
}>;

export type HouseholdShareRole = Exclude<HouseholdMemberRole, "owner">;
export type CreateHouseholdInviteRequest = Readonly<{
  accessToken: string;
  householdId: string;
  /** Omit to create a bearer share link; include to bind the invite to one exact Access identity. */
  target?: HouseholdInvitationActor;
  role: HouseholdShareRole;
  expiresAt?: string;
}>;
export type AcceptHouseholdInviteRequest = Readonly<{ accessToken: string; token: string }>;

const DEFAULT_INVITATION_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_INVITATION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

/**
 * Household membership is derived only from a verified Access issuer/subject.
 * Access email claims are deliberately not part of this API.
 */
export function createHouseholdSharingService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    storage: HouseholdSharingStorage;
    now?: () => string | Date;
    /** Test seam; production callers should leave token generation to the CSPRNG. */
    generateToken?: () => string;
  }>,
) {
  const now = options.now ?? (() => new Date());
  const generateToken = options.generateToken ?? (() => randomBytes(32).toString("base64url"));
  return Object.freeze({
    validateInviteCapability(token: string) {
      if (!tokenPattern.test(token))
        throw new HouseholdInvitationAuthorizationError("Invitation unavailable.");
      options.storage.transaction(() => {
        const invite = options.storage.householdInvitations().findByDigest(digest(token));
        if (
          !invite ||
          invite.target !== null ||
          invite.acceptedAt ||
          invite.revokedAt ||
          invite.expiresAt <= nowIso(now)
        )
          throw new HouseholdInvitationAuthorizationError("Invitation unavailable.");
        requireOwner(options.storage, invite.householdId, invite.createdBy);
      });
    },
    async createInvite(request: CreateHouseholdInviteRequest): Promise<
      Readonly<{
        invitation: HouseholdInvitationMetadata;
        token: string;
      }>
    > {
      const identity = await options.verifier.authenticate(request.accessToken);
      const createdAt = nowIso(now);
      const expiresAt =
        request.expiresAt === undefined
          ? new Date(Date.parse(createdAt) + DEFAULT_INVITATION_LIFETIME_MS).toISOString()
          : canonicalInstant(request.expiresAt, "Expiration time");
      if (
        Date.parse(expiresAt) <= Date.parse(createdAt) ||
        Date.parse(expiresAt) > Date.parse(createdAt) + MAX_INVITATION_LIFETIME_MS
      ) {
        throw new RangeError("Invitation must expire within 30 days.");
      }
      if (request.role !== "editor" && request.role !== "read-only") {
        throw new TypeError("Invitation role must be editor or read-only.");
      }
      const token = generateToken();
      if (!tokenPattern.test(token))
        throw new Error("Invitation token generator returned an invalid token.");
      const tokenDigest = digest(token);
      const householdId = request.householdId;
      const invitation = options.storage.transaction(() => {
        requireOwner(options.storage, householdId, identity);
        return options.storage.householdInvitations().create({
          id: randomUUID(),
          householdId,
          ...(request.target === undefined ? {} : { target: request.target }),
          role: request.role,
          tokenDigest,
          createdAt,
          expiresAt,
          actor: identity,
        });
      });
      // The bearer token is returned once and is never persisted or audited.
      return Object.freeze({ invitation, token });
    },

    async acceptInvite(request: AcceptHouseholdInviteRequest): Promise<HouseholdMember> {
      const identity = await options.verifier.authenticate(request.accessToken);
      if (typeof request.token !== "string" || !tokenPattern.test(request.token)) {
        throw new HouseholdInvitationAuthorizationError(
          "Invitation is unavailable for this identity.",
        );
      }
      const tokenDigest = digest(request.token);
      const invite = options.storage.householdInvitations().findByDigest(tokenDigest);
      if (
        !invite ||
        invite.acceptedAt ||
        invite.revokedAt ||
        invite.expiresAt <= nowIso(now) ||
        (invite.target !== null && !sameIdentity(invite.target, identity))
      ) {
        throw new HouseholdInvitationAuthorizationError(
          "Invitation is unavailable for this identity.",
        );
      }
      return options.storage.transaction(() =>
        options.storage.householdInvitations().accept({
          tokenDigest,
          identity,
          acceptedAt: nowIso(now),
        }),
      );
    },

    async changeRole(
      request: Readonly<{
        accessToken: string;
        householdId: string;
        target: HouseholdInvitationActor;
        role: HouseholdMemberRole;
      }>,
    ): Promise<HouseholdMember> {
      const identity = await options.verifier.authenticate(request.accessToken);
      return options.storage.transaction(() => {
        requireOwner(options.storage, request.householdId, identity);
        return options.storage.householdInvitations().changeRole({
          householdId: request.householdId,
          target: request.target,
          role: request.role,
          changedAt: nowIso(now),
          actor: identity,
        });
      });
    },

    async revokeMember(
      request: Readonly<{
        accessToken: string;
        householdId: string;
        target: HouseholdInvitationActor;
      }>,
    ): Promise<HouseholdMember> {
      const identity = await options.verifier.authenticate(request.accessToken);
      return options.storage.transaction(() => {
        requireOwner(options.storage, request.householdId, identity);
        return options.storage.householdInvitations().revokeMember({
          householdId: request.householdId,
          target: request.target,
          revokedAt: nowIso(now),
          actor: identity,
        });
      });
    },

    async revokeInvitation(
      request: Readonly<{ accessToken: string; householdId: string; invitationId: string }>,
    ): Promise<HouseholdInvitationMetadata> {
      const identity = await options.verifier.authenticate(request.accessToken);
      return options.storage.transaction(() => {
        requireOwner(options.storage, request.householdId, identity);
        return options.storage.householdInvitations().revokeInvitation({
          id: request.invitationId,
          householdId: request.householdId,
          revokedAt: nowIso(now),
          actor: identity,
        });
      });
    },

    async listMembers(
      request: Readonly<{ accessToken: string; householdId: string }>,
    ): Promise<readonly HouseholdMember[]> {
      const identity = await options.verifier.authenticate(request.accessToken);
      return options.storage.transaction(() => {
        requireOwner(options.storage, request.householdId, identity);
        return options.storage.householdInvitations().listMembers(request.householdId);
      });
    },

    async listInvitations(
      request: Readonly<{ accessToken: string; householdId: string }>,
    ): Promise<readonly HouseholdInvitationMetadata[]> {
      const identity = await options.verifier.authenticate(request.accessToken);
      return options.storage.transaction(() => {
        requireOwner(options.storage, request.householdId, identity);
        return options.storage.householdInvitations().list(request.householdId);
      });
    },
  });
}

export class HouseholdInvitationAuthorizationError extends Error {
  override name = "HouseholdInvitationAuthorizationError";
}

function requireOwner(
  storage: HouseholdSharingStorage,
  householdId: string,
  identity: VerifiedAccessIdentity,
): void {
  const membership = storage.getMembership({
    householdId,
    issuer: identity.issuer,
    subject: identity.subject,
  });
  if (!membership || membership.householdId !== householdId || membership.role !== "owner") {
    throw new HouseholdInvitationAuthorizationError(
      "Only a current household owner may manage access.",
    );
  }
}
function sameIdentity(a: HouseholdInvitationActor, b: HouseholdInvitationActor): boolean {
  return a.issuer === b.issuer && a.subject === b.subject;
}
function digest(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
function nowIso(clock: () => string | Date): string {
  const current = clock();
  return canonicalInstant(
    current instanceof Date ? current.toISOString() : current,
    "Current time",
  );
}
function canonicalInstant(value: string, label: string): string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  ) {
    throw new TypeError(`${label} must be a canonical UTC timestamp.`);
  }
  return value;
}
