import type { FixedQuantityDto } from "./investment-rules.ts";

export type OrderQuantityAvailabilityInput = Readonly<{
  heldQuantity: FixedQuantityDto;
  activeReservations: readonly FixedQuantityDto[];
  /** Null means the provider's open-sell coverage is unknown. */
  importedOpenSells: FixedQuantityDto | null;
  requestedQuantity?: FixedQuantityDto;
}>;

export type OrderQuantityAvailability =
  | Readonly<{
      status: "available";
      heldQuantity: FixedQuantityDto;
      reservedQuantity: FixedQuantityDto;
      externallyOpenQuantity: FixedQuantityDto;
      availableQuantity: FixedQuantityDto;
      requestedQuantity: FixedQuantityDto | null;
    }>
  | Readonly<{ status: "unavailable"; reason: "external-open-orders-unknown" }>;

export function calculateOrderQuantityAvailability(
  input: OrderQuantityAvailabilityInput,
): OrderQuantityAvailability {
  const held = normalize(input.heldQuantity, "held quantity");
  const reservations = input.activeReservations.map((value, index) =>
    normalize(value, `active reservation ${index + 1}`),
  );
  const reserved = sum(reservations);
  if (compare(reserved, held) > 0)
    throw new RangeError("Active reservations exceed held quantity.");
  const requested = input.requestedQuantity
    ? normalize(input.requestedQuantity, "requested quantity")
    : null;
  if (input.importedOpenSells === null)
    return { status: "unavailable", reason: "external-open-orders-unknown" };
  const external = normalize(input.importedOpenSells, "imported open sells");
  const remaining = subtract(held, reserved);
  if (compare(external, remaining) > 0)
    throw new RangeError("Imported open sells exceed unreserved held quantity.");
  const available = subtract(remaining, external);
  if (requested && compare(requested, available) > 0)
    throw new RangeError("Requested quantity exceeds available quantity.");
  return {
    status: "available",
    heldQuantity: held,
    reservedQuantity: reserved,
    externallyOpenQuantity: external,
    availableQuantity: available,
    requestedQuantity: requested,
  };
}

function normalize(value: FixedQuantityDto, label: string): FixedQuantityDto {
  if (!Number.isSafeInteger(value.scale) || value.scale < 0 || value.scale > 18)
    throw new TypeError(`${label} scale is invalid.`);
  if (typeof value.atoms !== "string" || !/^(?:0|[1-9]\d*)$/.test(value.atoms))
    throw new TypeError(`${label} atoms are invalid.`);
  return { atoms: value.atoms, scale: value.scale };
}

function sum(values: readonly FixedQuantityDto[]): FixedQuantityDto {
  const scale = values.reduce((highest, value) => Math.max(highest, value.scale), 0);
  const atoms = values.reduce(
    (total, value) => total + BigInt(value.atoms) * factor(scale - value.scale),
    0n,
  );
  return { atoms: atoms.toString(), scale };
}

function subtract(left: FixedQuantityDto, right: FixedQuantityDto): FixedQuantityDto {
  const scale = Math.max(left.scale, right.scale);
  const atoms =
    BigInt(left.atoms) * factor(scale - left.scale) -
    BigInt(right.atoms) * factor(scale - right.scale);
  if (atoms < 0n) throw new RangeError("Quantity subtraction became negative.");
  return { atoms: atoms.toString(), scale };
}

function compare(left: FixedQuantityDto, right: FixedQuantityDto): number {
  const scale = Math.max(left.scale, right.scale);
  const a = BigInt(left.atoms) * factor(scale - left.scale);
  const b = BigInt(right.atoms) * factor(scale - right.scale);
  return a < b ? -1 : a > b ? 1 : 0;
}

function factor(scale: number): bigint {
  return 10n ** BigInt(scale);
}
