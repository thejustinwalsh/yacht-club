import { randomUUID } from "node:crypto";
import {
  buildAdvisoryOrderPlanSnapshot,
  type AdvisoryOrderPlanSnapshot,
} from "../domain/src/advisory-order-instruction.ts";
import { robinhoodUsIndividualCashEquityProfile } from "../domain/src/broker-capability-profile.ts";
import type { GeneratedSaleComparisonDto } from "../domain/src/generated-sale-comparison.ts";
import type { FixedQuantityDto, UnitPriceDto } from "../domain/src/investment-rules.ts";
import type { HouseholdRole } from "../security/access.ts";
import type {
  AdvisoryOrderPlanStore,
  AdvisoryOrderPlanRecord,
} from "../storage/advisory-order-plans.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import { AdvisoryOrderConflictError } from "../storage/advisory-order-plans.ts";

export class AdvisoryOrderAuthorizationError extends Error {
  override name = "AdvisoryOrderAuthorizationError";
}
export type AdvisoryOrderPlanOrderInput = Readonly<{
  quantity: FixedQuantityDto;
  limitPrice: UnitPriceDto;
  lotInstruction: "specific-lots" | "broker-default";
}>;
export type AdvisoryOrderServiceStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
  plans: Pick<
    AdvisoryOrderPlanStore,
    "create" | "get" | "getByRequest" | "list" | "appendEvent" | "events"
  >;
  listComparisons(householdId: string): readonly GeneratedSaleComparisonDto[];
  getQuote(
    householdId: string,
    quoteId: string,
  ): Readonly<{ id: string; createdAt: string }> | null;
}>;
export function createAdvisoryOrderService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: AdvisoryOrderServiceStore;
    clock?: () => string;
  }>,
) {
  const clock = options.clock ?? (() => new Date().toISOString());
  async function authorize(accessToken: string, householdId: string, write = false) {
    const actor = await options.verifier.authenticate(accessToken);
    const membership = await options.store.getMembership({
      issuer: actor.issuer,
      subject: actor.subject,
      householdId,
    });
    if (!membership || membership.householdId !== householdId)
      throw new AdvisoryOrderAuthorizationError(
        "The authenticated identity cannot access this household's advisory orders.",
      );
    if (write && membership.role === "read-only")
      throw new AdvisoryOrderAuthorizationError(
        "Read-only household access cannot save advisory orders.",
      );
    return { actor, role: membership.role };
  }
  const scoped = (plan: AdvisoryOrderPlanRecord, householdId: string) => {
    if (plan.householdId !== householdId)
      throw new AdvisoryOrderAuthorizationError(
        "Advisory order plan does not belong to this household.",
      );
    return plan;
  };
  return {
    async save(
      input: Readonly<{
        accessToken: string;
        householdId: string;
        requestId: string;
        comparisonId: string;
        order: AdvisoryOrderPlanOrderInput;
      }>,
    ) {
      const { actor } = await authorize(input.accessToken, input.householdId, true);
      const prior = options.store.plans.getByRequest(input.householdId, input.requestId);
      if (prior) {
        if (
          prior.createdBy.issuer !== actor.issuer ||
          prior.createdBy.subject !== actor.subject ||
          prior.snapshot.comparisonId !== input.comparisonId ||
          !sameOrder(prior.snapshot.order, input.order)
        )
          throw new AdvisoryOrderConflictError(
            "Request id was already used for a different advisory order.",
          );
        return { plan: prior, replayed: true };
      }
      const comparison = options.store
        .listComparisons(input.householdId)
        .find((entry) => entry.id === input.comparisonId);
      if (!comparison || comparison.householdId !== input.householdId)
        throw new AdvisoryOrderAuthorizationError(
          "The sale comparison is not a saved household record.",
        );
      validateExplicitOrder(input.order, comparison);
      const asOf = clock();
      const deadline = new Date(Date.parse(asOf) + 15 * 60 * 1000);
      if (!Number.isFinite(deadline.getTime())) throw new TypeError("Server clock is invalid.");
      const quoteReceipt = options.store.getQuote(input.householdId, comparison.input.quoteId);
      const snapshot: AdvisoryOrderPlanSnapshot = buildAdvisoryOrderPlanSnapshot({
        comparison,
        capabilityProfile: robinhoodUsIndividualCashEquityProfile,
        scope: robinhoodUsIndividualCashEquityProfile.scope,
        order: input.order,
        coverage: null,
        quoteReceipt: quoteReceipt
          ? { quoteId: quoteReceipt.id, receivedAt: quoteReceipt.createdAt }
          : null,
        asOf,
        maxAgeSeconds: 900,
        reviewDeadline: deadline.toISOString(),
      });
      // Quote receipts are stored; account mapping and broker coverage remain unverified.
      // Server-built plans therefore remain explicitly unverified drafts.
      if (snapshot.status !== "draft" || snapshot.capability.state !== "unverified")
        throw new AdvisoryOrderAuthorizationError(
          "Broker-ready review requires a verified profile and trusted open-order coverage.",
        );
      return options.store.plans.create({
        id: randomUUID(),
        requestId: input.requestId,
        householdId: input.householdId,
        createdAt: asOf,
        actor,
        snapshot,
      });
    },
    async list(input: Readonly<{ accessToken: string; householdId: string }>) {
      await authorize(input.accessToken, input.householdId);
      const plans = options.store.plans.list(input.householdId);
      return plans.map((plan) => ({
        ...plan,
        events: options.store.plans.events(input.householdId, plan.id),
      }));
    },
    async get(input: Readonly<{ accessToken: string; householdId: string; id: string }>) {
      await authorize(input.accessToken, input.householdId);
      const plan = options.store.plans.get(input.householdId, input.id);
      if (!plan) return null;
      scoped(plan, input.householdId);
      return { ...plan, events: options.store.plans.events(input.householdId, input.id) };
    },
    async recordExternalCopy(
      input: Readonly<{
        accessToken: string;
        householdId: string;
        planId: string;
        requestId: string;
      }>,
    ) {
      const { actor } = await authorize(input.accessToken, input.householdId, true);
      const plan = options.store.plans.get(input.householdId, input.planId);
      if (!plan) throw new RangeError("Advisory order plan was not found.");
      scoped(plan, input.householdId);
      const copiedAt = clock();
      // An external copy is a human action, never evidence of broker acceptance.
      return options.store.plans.appendEvent({
        householdId: input.householdId,
        planId: input.planId,
        eventId: randomUUID(),
        requestId: input.requestId,
        type: "external-copy-recorded",
        createdAt: copiedAt,
        actor,
        payload: { copiedAt, executionBoundary: "outside-yacht-club" },
      });
    },
  };
}

function sameOrder(
  saved: AdvisoryOrderPlanSnapshot["order"],
  requested: AdvisoryOrderPlanOrderInput,
): boolean {
  return (
    saved.quantity.atoms === requested.quantity.atoms &&
    saved.quantity.scale === requested.quantity.scale &&
    saved.limitPrice.minorAtoms === requested.limitPrice.minorAtoms &&
    saved.limitPrice.scale === requested.limitPrice.scale &&
    saved.limitPrice.currency === requested.limitPrice.currency &&
    saved.lotInstruction === requested.lotInstruction
  );
}
function validateExplicitOrder(
  order: AdvisoryOrderPlanOrderInput,
  comparison: GeneratedSaleComparisonDto,
): void {
  const validExact = (atoms: unknown, scale: unknown) =>
    typeof atoms === "string" &&
    atoms.length <= 128 &&
    /^(?:0|[1-9]\d*)$/.test(atoms) &&
    typeof scale === "number" &&
    Number.isSafeInteger(scale) &&
    scale >= 0 &&
    scale <= 18;
  if (
    !order ||
    typeof order !== "object" ||
    Object.keys(order).some((key) => !["quantity", "limitPrice", "lotInstruction"].includes(key))
  )
    throw new TypeError("Invalid advisory order inputs.");
  if (
    !order.quantity ||
    Object.keys(order.quantity).length !== 2 ||
    Object.keys(order.quantity).some((key) => !["atoms", "scale"].includes(key)) ||
    !validExact(order.quantity.atoms, order.quantity.scale) ||
    order.quantity.atoms === "0"
  )
    throw new TypeError("Order quantity must be a positive exact decimal.");
  if (
    !order.limitPrice ||
    Object.keys(order.limitPrice).length !== 3 ||
    Object.keys(order.limitPrice).some(
      (key) => !["currency", "minorAtoms", "scale"].includes(key),
    ) ||
    !validExact(order.limitPrice.minorAtoms, order.limitPrice.scale) ||
    order.limitPrice.minorAtoms === "0" ||
    !/^[A-Z]{3}$/.test(order.limitPrice.currency)
  )
    throw new TypeError("Limit price must be a positive exact unit price.");
  if (order.lotInstruction !== "specific-lots" && order.lotInstruction !== "broker-default")
    throw new TypeError("Lot instruction is unsupported.");
  const selected = comparison.result.economics.quantity;
  const scale = Math.max(order.quantity.scale, selected.scale);
  if (
    BigInt(order.quantity.atoms) * 10n ** BigInt(scale - order.quantity.scale) !==
    BigInt(selected.atoms) * 10n ** BigInt(scale - selected.scale)
  )
    throw new TypeError("Order quantity must match the captured sale comparison.");
  if (order.limitPrice.currency !== comparison.evidence.quote.unitPrice.currency)
    throw new TypeError("Limit price currency must match the captured quote.");
}
