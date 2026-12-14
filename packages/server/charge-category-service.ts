import {
  normalizeChargeMerchant,
  type ChargeCategoryProvenance,
} from "../domain/src/charge-categories.ts";
import type {
  ChargeCategoryAssignment,
  ChargeCategoryMerchantRule,
  ChargeCategoryStore,
  SaveHumanChargeCategoryRequestResult,
} from "../storage/charge-categories.ts";
import {
  householdRoles,
  type HouseholdRole,
  type VerifiedAccessIdentity,
} from "../security/access.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export class ChargeCategoryAuthorizationError extends Error {
  override name = "ChargeCategoryAuthorizationError";
}
export class ChargeCategorySourceConflictError extends Error {
  override name = "ChargeCategorySourceConflictError";
}
export class ChargeCategorySourceNotEligibleError extends Error {
  override name = "ChargeCategorySourceNotEligibleError";
}

export type ChargeCategorySource = Readonly<{
  sourceId: string;
  sourceRevision: number;
  postingStatus: "pending" | "posted";
  classification: string;
  merchantDescription: string | null;
}>;
export type ChargeCategoryServiceRequest = Readonly<{ accessToken: string; householdId: string }>;
export type AutomatedChargeCategoryResult =
  | ChargeCategoryAssignment
  | Readonly<{
      kind: "abstain";
      reason: "automation-disabled";
    }>;
export const CHARGE_CATEGORY_WORKER_ACTOR = Object.freeze({
  issuer: "yacht-club:internal",
  subject: "charge-category-worker",
});
type Membership = Readonly<{ householdId: string; role: HouseholdRole }>;
type Actor = VerifiedAccessIdentity;
type AccessStore = Readonly<{
  transaction<T>(work: () => T): T;
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ): Membership | null;
  getCurrentChargeSource(
    input: Readonly<{ householdId: string; sourceId: string }>,
  ): ChargeCategorySource | null;
  getAllowedCategoryIds(householdId: string): readonly string[];
}>;
type AssignmentStore = Pick<
  ChargeCategoryStore,
  | "getCurrent"
  | "listCurrent"
  | "saveAssignment"
  | "listMerchantRules"
  | "listHumanConfirmedMerchants"
  | "saveMerchantRule"
  | "saveHumanAssignmentRequest"
>;

function required(value: string, label: string): string {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}
function authorizeCurrent(
  store: AccessStore,
  householdId: string,
  actor: Actor,
  write: boolean,
): Membership {
  const membership = store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (
    !membership ||
    membership.householdId !== householdId ||
    !householdRoles.includes(membership.role)
  )
    throw new ChargeCategoryAuthorizationError(
      "The authenticated identity cannot access household charge categories.",
    );
  if (write && membership.role === "read-only")
    throw new ChargeCategoryAuthorizationError(
      "Read-only household access cannot change charge categories.",
    );
  return membership;
}
async function authorize(
  verifier: AccessIdentityVerifier,
  store: AccessStore,
  request: ChargeCategoryServiceRequest,
  write: boolean,
) {
  const householdId = required(request.householdId, "Household id");
  const actor = await verifier.authenticate(required(request.accessToken, "Access token"));
  const membership = store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (
    !membership ||
    membership.householdId !== householdId ||
    !householdRoles.includes(membership.role)
  )
    throw new ChargeCategoryAuthorizationError(
      "The authenticated identity cannot access household charge categories.",
    );
  if (write && membership.role === "read-only")
    throw new ChargeCategoryAuthorizationError(
      "Read-only household access cannot change charge categories.",
    );
  return { householdId, actor };
}
function eligibleSource(
  store: AccessStore,
  householdId: string,
  sourceId: string,
  sourceRevision: number,
): ChargeCategorySource {
  const source = store.getCurrentChargeSource({ householdId, sourceId });
  if (!source || source.sourceId !== sourceId || source.sourceRevision !== sourceRevision)
    throw new ChargeCategorySourceConflictError(
      "The charge source is missing or its revision has changed.",
    );
  if (
    source.postingStatus !== "posted" ||
    (source.classification !== "purchase" && source.classification !== "refund")
  )
    throw new ChargeCategorySourceNotEligibleError(
      "Only posted purchases and refunds can receive charge categories.",
    );
  return source;
}
function sourceKind(source: ChargeCategorySource): "purchase" | "refund" {
  if (source.classification !== "purchase" && source.classification !== "refund")
    throw new ChargeCategorySourceNotEligibleError(
      "Only posted purchases and refunds can receive charge categories.",
    );
  return source.classification;
}
function allowedCategory(categoryId: string | null, allowed: readonly string[]): void {
  if (categoryId !== null && !allowed.includes(categoryId))
    throw new TypeError("Category id is not an active category in this household.");
}

/** Authorization and source/category checks stay inside the same transaction as assignment writes. */
export function createChargeCategoryService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    accessStore: AccessStore;
    assignmentStore: AssignmentStore;
    /** Synchronous, household-scoped opt-in and current-authority check for durable automation. */
    isAutomationEnabled(householdId: string): boolean;
  }>,
) {
  const read = async (request: ChargeCategoryServiceRequest) => {
    const { householdId, actor } = await authorize(
      options.verifier,
      options.accessStore,
      request,
      false,
    );
    return options.accessStore.transaction(() => {
      const membership = authorizeCurrent(options.accessStore, householdId, actor, false);
      return Object.freeze({
        householdId,
        role: membership.role,
        assignments: options.assignmentStore.listCurrent(householdId),
        merchantRules: options.assignmentStore.listMerchantRules(householdId),
        confirmedMerchants: options.assignmentStore.listHumanConfirmedMerchants(householdId),
      });
    });
  };

  const saveHumanAssignment = async (
    request: ChargeCategoryServiceRequest &
      Readonly<{
        sourceId: string;
        sourceRevision: number;
        expectedAssignmentRevision: number | null;
        categoryId: string | null;
        requestId: string;
        learnMerchantRule?: boolean;
      }>,
  ): Promise<SaveHumanChargeCategoryRequestResult> => {
    const { householdId, actor } = await authorize(
      options.verifier,
      options.accessStore,
      request,
      true,
    );
    return options.accessStore.transaction(() => {
      authorizeCurrent(options.accessStore, householdId, actor, true);
      const source = eligibleSource(
        options.accessStore,
        householdId,
        request.sourceId,
        request.sourceRevision,
      );
      const categoryIds = options.accessStore.getAllowedCategoryIds(householdId);
      allowedCategory(request.categoryId, categoryIds);
      return options.assignmentStore.saveHumanAssignmentRequest({
        householdId,
        sourceId: source.sourceId,
        sourceRevision: source.sourceRevision,
        sourceKind: sourceKind(source),
        expectedAssignmentRevision: request.expectedAssignmentRevision,
        categoryId: request.categoryId,
        merchantKey:
          source.merchantDescription === null
            ? null
            : normalizeChargeMerchant(source.merchantDescription),
        requestId: request.requestId,
        learnMerchantRule: request.learnMerchantRule,
        actor,
      });
    });
  };

  /** Internal authenticated classifier apply; storage still prevents overwriting human corrections. */
  const saveAutomatedAssignment = async (
    request: ChargeCategoryServiceRequest &
      Readonly<{
        sourceId: string;
        sourceRevision: number;
        expectedAssignmentRevision: number | null;
        categoryId: string | null;
        provenance: Exclude<ChargeCategoryProvenance, "human">;
        classifierVersion?: string;
        ruleRevision?: number;
      }>,
  ): Promise<ChargeCategoryAssignment> => {
    const { householdId, actor } = await authorize(
      options.verifier,
      options.accessStore,
      request,
      true,
    );
    return options.accessStore.transaction(() => {
      authorizeCurrent(options.accessStore, householdId, actor, true);
      const source = eligibleSource(
        options.accessStore,
        householdId,
        request.sourceId,
        request.sourceRevision,
      );
      const categoryIds = options.accessStore.getAllowedCategoryIds(householdId);
      allowedCategory(request.categoryId, categoryIds);
      return options.assignmentStore.saveAssignment({
        householdId,
        sourceId: source.sourceId,
        sourceRevision: source.sourceRevision,
        sourceKind: sourceKind(source),
        expectedAssignmentRevision: request.expectedAssignmentRevision,
        categoryId: request.categoryId,
        provenance: request.provenance,
        merchantKey:
          source.merchantDescription === null
            ? null
            : normalizeChargeMerchant(source.merchantDescription),
        classifierVersion: request.classifierVersion,
        ruleRevision: request.ruleRevision,
        actor,
      });
    });
  };

  /** Server-only workflow entry point. Keep it out of HTTP schemas and enforce current household opt-in. */
  const applyAutomatedSuggestion = (
    request: Readonly<{
      householdId: string;
      sourceId: string;
      sourceRevision: number;
      expectedAssignmentRevision: number | null;
      categoryId: string | null;
      provenance: Exclude<ChargeCategoryProvenance, "human">;
      classifierVersion?: string;
      ruleRevision?: number;
    }>,
  ): AutomatedChargeCategoryResult => {
    const householdId = required(request.householdId, "Household id");
    return options.accessStore.transaction(() => {
      const source = eligibleSource(
        options.accessStore,
        householdId,
        request.sourceId,
        request.sourceRevision,
      );
      if (!options.isAutomationEnabled(householdId))
        return Object.freeze({ kind: "abstain", reason: "automation-disabled" as const });
      allowedCategory(request.categoryId, options.accessStore.getAllowedCategoryIds(householdId));
      return options.assignmentStore.saveAssignment({
        householdId,
        sourceId: source.sourceId,
        sourceRevision: source.sourceRevision,
        sourceKind: sourceKind(source),
        expectedAssignmentRevision: request.expectedAssignmentRevision,
        categoryId: request.categoryId,
        provenance: request.provenance,
        merchantKey:
          source.merchantDescription === null
            ? null
            : normalizeChargeMerchant(source.merchantDescription),
        classifierVersion: request.classifierVersion,
        ruleRevision: request.ruleRevision,
        actor: CHARGE_CATEGORY_WORKER_ACTOR,
      });
    });
  };

  const saveMerchantRule = async (
    request: ChargeCategoryServiceRequest &
      Readonly<{
        merchant: string;
        expectedRevision: number | null;
        categoryId: string | null;
      }>,
  ): Promise<ChargeCategoryMerchantRule> => {
    const { householdId, actor } = await authorize(
      options.verifier,
      options.accessStore,
      request,
      true,
    );
    return options.accessStore.transaction(() => {
      authorizeCurrent(options.accessStore, householdId, actor, true);
      allowedCategory(request.categoryId, options.accessStore.getAllowedCategoryIds(householdId));
      return options.assignmentStore.saveMerchantRule({
        householdId,
        merchantKey: normalizeChargeMerchant(request.merchant),
        expectedRevision: request.expectedRevision,
        categoryId: request.categoryId,
        actor,
      });
    });
  };

  return Object.freeze({
    read,
    saveHumanAssignment,
    saveAutomatedAssignment,
    applyAutomatedSuggestion,
    saveMerchantRule,
  });
}
