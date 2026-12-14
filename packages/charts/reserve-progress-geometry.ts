import { assertSameCurrency, moneyFromDto, type MoneyDto } from "../domain/src/money.ts";

export type ReserveProgressInput = Readonly<{
  target: MoneyDto | null;
  balance: MoneyDto | null;
}>;

export type ReserveProgressProjection = Readonly<{
  state: "ready" | "unknown" | "zero-target";
  currency: string | null;
  balanceMinor: string | null;
  targetMinor: string | null;
  remainingMinor: string | null;
  ratio: number | null;
  segments: readonly Readonly<{ kind: "covered" | "remaining"; start: number; end: number }>[];
}>;

/** Projects a reported balance against an explicit target without losing exact money values. */
export function projectReserveProgress({
  target,
  balance,
}: ReserveProgressInput): ReserveProgressProjection {
  const exactTarget = target === null ? null : moneyFromDto(target);
  const exactBalance = balance === null ? null : moneyFromDto(balance);
  if (exactTarget && exactTarget.minor < 0n)
    throw new RangeError("Reserve target and balance must be non-negative.");
  if (exactBalance && exactBalance.minor < 0n)
    throw new RangeError("Reserve target and balance must be non-negative.");
  if (exactTarget && exactBalance) assertSameCurrency(exactTarget, exactBalance);

  if (target === null || balance === null) {
    return {
      state: "unknown",
      currency: target?.currency ?? balance?.currency ?? null,
      balanceMinor: balance?.minor ?? null,
      targetMinor: target?.minor ?? null,
      remainingMinor: null,
      ratio: null,
      segments: [],
    };
  }
  const knownTarget = exactTarget!;
  const knownBalance = exactBalance!;

  if (knownTarget.minor === 0n) {
    return {
      state: "zero-target",
      currency: target.currency,
      balanceMinor: balance.minor,
      targetMinor: target.minor,
      remainingMinor: null,
      ratio: null,
      segments: [],
    };
  }

  const covered =
    knownBalance.minor >= knownTarget.minor
      ? 1
      : Number((knownBalance.minor * 1_000_000_000n) / knownTarget.minor) / 1_000_000_000;
  return {
    state: "ready",
    currency: target.currency,
    balanceMinor: balance.minor,
    targetMinor: target.minor,
    remainingMinor: String(
      knownTarget.minor > knownBalance.minor ? knownTarget.minor - knownBalance.minor : 0n,
    ),
    ratio: Math.min(1, covered),
    segments: [
      ...(covered > 0 ? [{ kind: "covered" as const, start: 0, end: Math.min(1, covered) }] : []),
      ...(covered < 1 ? [{ kind: "remaining" as const, start: Math.min(1, covered), end: 1 }] : []),
    ],
  };
}
