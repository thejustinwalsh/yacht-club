export type PreparedInvestmentRuleTrigger =
  | Readonly<{
      kind: "cost-basis-multiple";
      multipleBasisPoints: number;
      saleBasisPoints: number;
    }>
  | Readonly<{
      kind: "unsupported-event";
      event: string;
      saleBasisPoints: number;
    }>;

export type PreparedInvestmentRuleCandidate = Readonly<{
  sourceKey: string;
  basis: string;
  source: string;
  triggers: readonly PreparedInvestmentRuleTrigger[];
  retainedBasisPoints: number;
  salePercentageScope: null;
  unresolved: readonly string[];
}>;

export type PreparedInvestmentRulePreparation = Readonly<{
  candidates: readonly PreparedInvestmentRuleCandidate[];
  missing: readonly string[];
}>;

const GROUP_LIMIT = 32;
const TRIGGER_LIMIT = 32;
const UNRESOLVED_LIMIT = 32;
const BPS_LIMIT = 10_000;
const MULTIPLE_BPS_LIMIT = 1_000_000;

/** Converts only explicitly named source groups; it never selects a holding or lot. */
export function prepareInvestmentRuleCandidates(value: unknown): PreparedInvestmentRulePreparation {
  const groups = record(value);
  if (!groups) return { candidates: [], missing: ["investments.sell-rules.invalid-shape"] };
  const entries = Object.entries(groups);
  const missing: string[] = [];
  const candidates: PreparedInvestmentRuleCandidate[] = [];
  if (entries.length > GROUP_LIMIT) missing.push("investments.sell-rules.limit-exceeded");
  entries.slice(0, GROUP_LIMIT).forEach(([sourceKey, rawGroup], index) => {
    try {
      candidates.push(prepareGroup(sourceKey, rawGroup));
    } catch {
      missing.push(`investments.sell-rule.${index}.invalid-or-unsupported`);
    }
  });
  return { candidates, missing };
}

function prepareGroup(sourceKey: string, rawGroup: unknown): PreparedInvestmentRuleCandidate {
  const fail = (): never => {
    throw new TypeError("Invalid source group.");
  };
  if (!token(sourceKey, 128)) return fail();
  const group = record(rawGroup);
  if (
    !group ||
    !onlyKeys(group, ["basis", "triggers", "retainedBasisPoints", "evidence", "unresolved"])
  )
    return fail();
  if (!text(group.basis, 256) || !basisPoints(group.retainedBasisPoints)) return fail();
  if (!Array.isArray(group.triggers) || group.triggers.length > TRIGGER_LIMIT) return fail();
  if (!Array.isArray(group.unresolved) || group.unresolved.length > UNRESOLVED_LIMIT) return fail();
  const evidence = record(group.evidence);
  if (
    !evidence ||
    !onlyKeys(evidence, ["sourceSection", "certainty", "currentEvidenceConfirmed"]) ||
    !text(evidence.sourceSection, 256) ||
    !text(evidence.certainty, 64) ||
    typeof evidence.currentEvidenceConfirmed !== "boolean"
  )
    return fail();
  const unresolved = group.unresolved.map((entry) => {
    if (!text(entry, 256)) return fail();
    return entry;
  });
  const triggers: PreparedInvestmentRuleTrigger[] = group.triggers.map(parseSourceTrigger);
  return {
    sourceKey,
    basis: group.basis,
    source: "Prepared household plan: sell rules",
    triggers,
    retainedBasisPoints: group.retainedBasisPoints,
    salePercentageScope: null,
    unresolved,
  };
}

function parseSourceTrigger(rawTrigger: unknown): PreparedInvestmentRuleTrigger {
  const fail = (): never => {
    throw new TypeError("Invalid source trigger.");
  };
  const trigger = record(rawTrigger);
  if (!trigger) return fail();
  const saleBasisPoints = trigger.saleBasisPoints;
  if (!basisPoints(saleBasisPoints)) return fail();
  if (onlyKeys(trigger, ["gainBasisPoints", "saleBasisPoints"])) {
    const gain = trigger.gainBasisPoints;
    if (
      typeof gain !== "number" ||
      !Number.isSafeInteger(gain) ||
      gain < 0 ||
      gain > MULTIPLE_BPS_LIMIT - 10_000
    )
      return fail();
    return { kind: "cost-basis-multiple", multipleBasisPoints: 10_000 + gain, saleBasisPoints };
  }
  if (onlyKeys(trigger, ["basisMultiple", "saleBasisPoints"])) {
    const multipleBasisPoints = decimalMultipleToBasisPoints(trigger.basisMultiple);
    if (multipleBasisPoints === null) return fail();
    return { kind: "cost-basis-multiple", multipleBasisPoints, saleBasisPoints };
  }
  if (onlyKeys(trigger, ["event", "saleBasisPoints"]) && text(trigger.event, 256))
    return { kind: "unsupported-event", event: trigger.event, saleBasisPoints };
  return fail();
}

/** Strictly validates the bounded public shape used by prepared review storage. */
export function parsePreparedInvestmentRuleCandidates(
  value: unknown,
): readonly PreparedInvestmentRuleCandidate[] {
  const fail = (): never => {
    throw new TypeError("Prepared investment rule candidates are invalid.");
  };
  if (!Array.isArray(value) || value.length > GROUP_LIMIT) return fail();
  const keys = new Set<string>();
  return value.map((raw) => {
    const candidate = record(raw);
    if (
      !candidate ||
      !onlyKeys(candidate, [
        "sourceKey",
        "basis",
        "source",
        "triggers",
        "retainedBasisPoints",
        "salePercentageScope",
        "unresolved",
      ]) ||
      !token(candidate.sourceKey, 128) ||
      keys.has(candidate.sourceKey) ||
      !text(candidate.basis, 256) ||
      candidate.source !== "Prepared household plan: sell rules" ||
      !basisPoints(candidate.retainedBasisPoints) ||
      candidate.salePercentageScope !== null ||
      !Array.isArray(candidate.triggers) ||
      candidate.triggers.length > TRIGGER_LIMIT ||
      !Array.isArray(candidate.unresolved) ||
      candidate.unresolved.length > UNRESOLVED_LIMIT
    )
      return fail();
    keys.add(candidate.sourceKey);
    const unresolved = candidate.unresolved.map((entry) => {
      if (!text(entry, 256)) return fail();
      return entry;
    });
    const triggers: PreparedInvestmentRuleTrigger[] = candidate.triggers.map((rawTrigger) => {
      const trigger = record(rawTrigger);
      if (!trigger || !basisPoints(trigger.saleBasisPoints)) return fail();
      if (
        onlyKeys(trigger, ["kind", "multipleBasisPoints", "saleBasisPoints"]) &&
        trigger.kind === "cost-basis-multiple" &&
        typeof trigger.multipleBasisPoints === "number" &&
        Number.isSafeInteger(trigger.multipleBasisPoints) &&
        trigger.multipleBasisPoints >= 0 &&
        trigger.multipleBasisPoints <= MULTIPLE_BPS_LIMIT
      )
        return {
          kind: "cost-basis-multiple",
          multipleBasisPoints: trigger.multipleBasisPoints,
          saleBasisPoints: trigger.saleBasisPoints,
        };
      if (
        onlyKeys(trigger, ["kind", "event", "saleBasisPoints"]) &&
        trigger.kind === "unsupported-event" &&
        text(trigger.event, 256)
      )
        return {
          kind: "unsupported-event",
          event: trigger.event,
          saleBasisPoints: trigger.saleBasisPoints,
        };
      return fail();
    });
    return {
      sourceKey: candidate.sourceKey,
      basis: candidate.basis,
      source: candidate.source,
      triggers,
      retainedBasisPoints: candidate.retainedBasisPoints,
      salePercentageScope: null,
      unresolved,
    };
  });
}

function decimalMultipleToBasisPoints(value: unknown): number | null {
  if (
    typeof value !== "string" ||
    value.length > 16 ||
    !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,4})?$/.test(value)
  )
    return null;
  const [whole = "0", fraction = ""] = value.split(".");
  const scaled = BigInt(whole) * 10_000n + BigInt(fraction.padEnd(4, "0") || "0");
  return scaled <= BigInt(MULTIPLE_BPS_LIMIT) ? Number(scaled) : null;
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function onlyKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  return (
    Object.keys(value).length === keys.length &&
    Object.keys(value).every((key) => keys.includes(key))
  );
}
function token(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    /^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value)
  );
}
function text(value: unknown, max: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}
function basisPoints(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= BPS_LIMIT
  );
}
