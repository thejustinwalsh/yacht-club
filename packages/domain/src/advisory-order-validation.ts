import type {
  AdvisoryOrderType,
  AdvisorySession,
  AdvisoryTimeInForce,
  BrokerCapabilityProfile,
  CapabilityState,
} from "./broker-capability-profile.ts";
export type {
  AdvisoryOrderType,
  AdvisorySession,
  AdvisoryTimeInForce,
  BrokerCapabilityProfile,
  CapabilityState,
} from "./broker-capability-profile.ts";
import type { FixedQuantityDto, UnitPriceDto } from "./investment-rules.ts";
import type { OrderQuantityAvailability } from "./order-quantity-availability.ts";

export type AdvisoryOrderValidationInput = Readonly<{
  profile: BrokerCapabilityProfile;
  accountType: string;
  assetClass: string;
  jurisdiction: string | null;
  instrumentVenue: string | null;
  orderType: AdvisoryOrderType;
  timeInForce: AdvisoryTimeInForce;
  session: AdvisorySession;
  quantity: FixedQuantityDto;
  limitPrice: UnitPriceDto | null;
  stopPrice: UnitPriceDto | null;
  lotInstruction: "specific-lots" | "broker-default" | null;
  availability: OrderQuantityAvailability;
}>;

export type AdvisoryOrderValidation =
  | Readonly<{ status: "capability-valid" }>
  | Readonly<{
      status: "unavailable";
      reasons: readonly AdvisoryOrderValidationReason[];
    }>;

export type AdvisoryOrderValidationReason =
  | "invalid-parameters"
  | "trailing-parameters-unavailable"
  | "scope-mismatch"
  | "broker-scope-unknown"
  | "capability-unknown"
  | "capability-unsupported"
  | "order-type-unknown"
  | "order-type-unsupported"
  | "time-in-force-unknown"
  | "time-in-force-unsupported"
  | "extended-session-unknown"
  | "extended-session-unsupported"
  | "regular-session-unknown"
  | "regular-session-unsupported"
  | "regular-day-expiry-unknown"
  | "fractional-quantity-unknown"
  | "fractional-quantity-unsupported"
  | "quantity-increment-unknown"
  | "quantity-increment-invalid"
  | "price-tick-unknown"
  | "price-tick-invalid"
  | "specific-lot-unknown"
  | "specific-lot-unsupported"
  | "external-open-orders-unknown"
  | "quantity-unavailable"
  | "submission-unsupported"
  | "submission-unknown";

export function validateAdvisoryOrder(
  input: AdvisoryOrderValidationInput,
): AdvisoryOrderValidation {
  const reasons: AdvisoryOrderValidationReason[] = [];
  const profile = input.profile;
  if (
    !validExact(input.quantity.atoms, input.quantity.scale, false) ||
    (input.availability.status === "available" &&
      !validExact(
        input.availability.availableQuantity.atoms,
        input.availability.availableQuantity.scale,
        true,
      )) ||
    [input.limitPrice, input.stopPrice].some((price) => price && !validPrice(price))
  )
    return { status: "unavailable", reasons: ["invalid-parameters"] };
  if (input.orderType === "trailing-stop") reasons.push("trailing-parameters-unavailable");
  if (
    !Number.isSafeInteger(profile.revision) ||
    profile.revision < 1 ||
    !validInstant(profile.reviewedAt)
  )
    reasons.push("capability-unknown");
  if (
    profile.scope.accountType !== input.accountType ||
    profile.scope.assetClass !== input.assetClass ||
    profile.scope.jurisdiction !== input.jurisdiction ||
    profile.scope.instrumentVenue !== input.instrumentVenue
  )
    reasons.push("scope-mismatch");
  if (profile.scopeState !== "supported") reasons.push("broker-scope-unknown");
  capability(reasons, profile.orderTypes[input.orderType], "order-type");
  capability(reasons, profile.timeInForce[input.timeInForce], "time-in-force");
  if (input.session === "regular") capability(reasons, profile.regularSession, "regular-session");
  if (input.session === "extended")
    capability(reasons, profile.extendedSession, "extended-session");
  if (input.session === "broker-defined") reasons.push("extended-session-unknown");
  if (input.timeInForce === "day" && input.session === "regular") {
    if (profile.regularDayExpiry.state !== "supported" || !profile.regularDayExpiry.rule)
      reasons.push("regular-day-expiry-unknown");
  }
  if (input.lotInstruction === "specific-lots")
    capability(reasons, profile.taxLotSelection, "specific-lot");
  if (input.availability.status === "unavailable")
    reasons.push(input.availability.reason, "quantity-unavailable");
  else if (compare(input.quantity, input.availability.availableQuantity) > 0)
    reasons.push("quantity-unavailable");
  if (isFractional(input.quantity))
    capability(reasons, profile.supportsFractionalSell, "fractional-quantity");
  if (profile.quantityIncrement.state === "unknown") reasons.push("quantity-increment-unknown");
  else if (
    profile.quantityIncrement.state === "unsupported" ||
    !profile.quantityIncrement.increment
  )
    reasons.push("quantity-increment-invalid");
  else if (
    !validExact(
      profile.quantityIncrement.increment.atoms,
      profile.quantityIncrement.increment.scale,
      false,
    ) ||
    !multipleOf(input.quantity, profile.quantityIncrement.increment)
  )
    reasons.push("quantity-increment-invalid");
  if (input.orderType === "limit" && !input.limitPrice) reasons.push("price-tick-invalid");
  if (input.orderType === "stop" && !input.stopPrice) reasons.push("price-tick-invalid");
  if (input.orderType === "stop-limit" && (!input.stopPrice || !input.limitPrice))
    reasons.push("price-tick-invalid");
  if (input.limitPrice || input.stopPrice) {
    if (profile.priceTick.state === "unknown") reasons.push("price-tick-unknown");
    else if (profile.priceTick.state === "unsupported" || !profile.priceTick.increment)
      reasons.push("price-tick-invalid");
    else {
      for (const price of [input.limitPrice, input.stopPrice])
        if (
          price &&
          (!validPrice(profile.priceTick.increment) ||
            price.currency !== profile.priceTick.increment.currency ||
            !multipleOf(price, profile.priceTick.increment))
        )
          reasons.push("price-tick-invalid");
    }
  }
  for (const field of offeredFields(input))
    if (!profile.evidence.some((entry) => entry.field === field && validEvidence(entry)))
      reasons.push("capability-unknown");
  return reasons.length
    ? { status: "unavailable", reasons: [...new Set(reasons)] }
    : { status: "capability-valid" };
}

function offeredFields(input: AdvisoryOrderValidationInput): readonly string[] {
  const fields = [
    `orderTypes.${input.orderType}`,
    `timeInForce.${input.timeInForce}`,
    "quantityIncrement",
  ];
  if (isFractional(input.quantity)) fields.push("supportsFractionalSell");
  if (input.session === "extended") fields.push("extendedSession");
  if (input.session === "regular") fields.push("regularSession");
  if (input.timeInForce === "day" && input.session === "regular") fields.push("regularDayExpiry");
  if (input.lotInstruction === "specific-lots") fields.push("taxLotSelection");
  if (input.limitPrice || input.stopPrice) fields.push("priceTick");
  return fields;
}

function capability(
  reasons: AdvisoryOrderValidationReason[],
  state: CapabilityState,
  field:
    | "submission"
    | "order-type"
    | "time-in-force"
    | "regular-session"
    | "extended-session"
    | "fractional-quantity"
    | "specific-lot",
) {
  if (state === "supported") return;
  if (state === "unknown") {
    reasons.push(
      field === "order-type"
        ? "order-type-unknown"
        : field === "time-in-force"
          ? "time-in-force-unknown"
          : field === "regular-session"
            ? "regular-session-unknown"
            : field === "extended-session"
              ? "extended-session-unknown"
              : field === "fractional-quantity"
                ? "fractional-quantity-unknown"
                : field === "specific-lot"
                  ? "specific-lot-unknown"
                  : "submission-unknown",
    );
  } else {
    reasons.push(
      field === "order-type"
        ? "order-type-unsupported"
        : field === "time-in-force"
          ? "time-in-force-unsupported"
          : field === "regular-session"
            ? "regular-session-unsupported"
            : field === "extended-session"
              ? "extended-session-unsupported"
              : field === "fractional-quantity"
                ? "fractional-quantity-unsupported"
                : field === "specific-lot"
                  ? "specific-lot-unsupported"
                  : "submission-unsupported",
    );
  }
}

function isFractional(value: FixedQuantityDto): boolean {
  return BigInt(value.atoms) % 10n ** BigInt(value.scale) !== 0n;
}
function multipleOf(
  value: FixedQuantityDto | UnitPriceDto,
  increment: FixedQuantityDto | UnitPriceDto,
): boolean {
  const valueAtoms = BigInt("atoms" in value ? value.atoms : value.minorAtoms);
  const incrementAtoms = BigInt("atoms" in increment ? increment.atoms : increment.minorAtoms);
  const valueScale = value.scale;
  const incrementScale = increment.scale;
  if (incrementAtoms <= 0n) return false;
  const scale = Math.max(valueScale, incrementScale);
  return (
    (valueAtoms * 10n ** BigInt(scale - valueScale)) %
      (incrementAtoms * 10n ** BigInt(scale - incrementScale)) ===
    0n
  );
}
function compare(left: FixedQuantityDto, right: FixedQuantityDto): number {
  const scale = Math.max(left.scale, right.scale);
  const a = BigInt(left.atoms) * 10n ** BigInt(scale - left.scale);
  const b = BigInt(right.atoms) * 10n ** BigInt(scale - right.scale);
  return a < b ? -1 : a > b ? 1 : 0;
}

function validExact(atoms: unknown, scale: number, allowZero: boolean): boolean {
  return (
    typeof atoms === "string" &&
    atoms.length <= 128 &&
    /^(?:0|[1-9]\d*)$/.test(atoms) &&
    (allowZero || atoms !== "0") &&
    Number.isSafeInteger(scale) &&
    scale >= 0 &&
    scale <= 18
  );
}
function validPrice(price: UnitPriceDto): boolean {
  return /^[A-Z]{3}$/.test(price.currency) && validExact(price.minorAtoms, price.scale, false);
}
function validInstant(value: string): boolean {
  return (
    typeof value === "string" &&
    /T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
    Number.isFinite(Date.parse(value))
  );
}
function validEvidence(entry: BrokerCapabilityProfile["evidence"][number]): boolean {
  try {
    return (
      new URL(entry.sourceUrl).protocol === "https:" &&
      entry.sourceTitle.trim().length > 0 &&
      (entry.sourceVersion === null || typeof entry.sourceVersion === "string") &&
      typeof entry.section === "string" &&
      entry.section.trim().length > 0 &&
      validInstant(entry.retrievedAt)
    );
  } catch {
    return false;
  }
}
