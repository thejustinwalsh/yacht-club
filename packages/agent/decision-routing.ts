import {
  householdFactToolCatalog,
  parseHouseholdFactIntent,
  type HouseholdFactIntent,
} from "./household-facts.ts";

const decisionOptions = Object.freeze([...householdFactToolCatalog.intents, "other"]);

/** Adapter schema for bounded Patch topic selection; this does not model a native D1 API. */
export type DecisionQuestion = Readonly<{
  name: "topic";
  question: string;
  type: "choice";
  options: readonly string[];
}>;

export const patchDecisionQuestion: DecisionQuestion = Object.freeze({
  name: "topic",
  question: "What would you like to know about your plan?",
  type: "choice",
  options: decisionOptions,
});

/** The exact JSON-shaped result accepted at the model adapter boundary. */
export type NormalizedPatchDecisionResult = Readonly<{
  choice: string;
  probabilities: Readonly<Record<string, number>>;
}>;

export type PatchRoutingDecision =
  | Readonly<{ kind: "read"; intent: HouseholdFactIntent; confidence: number }>
  | Readonly<{
      kind: "abstain";
      reason: "invalid-result" | "low-confidence" | "ambiguous" | "unsupported-topic";
    }>;

const invalidResult: PatchRoutingDecision = Object.freeze({
  kind: "abstain",
  reason: "invalid-result",
});

/**
 * Validates untrusted adapter output and reduces it to a read intent or abstention.
 * This boundary never returns answer text, tool arguments, selectors, or authority.
 */
export function normalizePatchDecision(value: unknown): PatchRoutingDecision {
  try {
    if (!isPlainRecord(value) || !hasExactKeys(value, ["choice", "probabilities"])) {
      return invalidResult;
    }

    const choice = value.choice;
    const rawProbabilities = value.probabilities;
    if (typeof choice !== "string" || !isPlainRecord(rawProbabilities)) return invalidResult;
    if (!decisionOptions.includes(choice)) return invalidResult;
    if (!hasExactKeys(rawProbabilities, decisionOptions)) return invalidResult;

    const probabilities: Record<string, number> = {};
    let sum = 0;
    for (const option of decisionOptions) {
      const probability = rawProbabilities[option];
      if (
        typeof probability !== "number" ||
        !Number.isFinite(probability) ||
        probability < 0 ||
        probability > 1
      ) {
        return invalidResult;
      }
      probabilities[option] = probability;
      sum += probability;
    }
    if (Math.abs(sum - 1) > 0.001) return invalidResult;

    let highest = -1;
    let secondHighest = -1;
    let highestOption: string | null = null;
    let tiedForHighest = false;
    for (const option of decisionOptions) {
      const probability = probabilities[option]!;
      if (probability > highest) {
        secondHighest = highest;
        highest = probability;
        highestOption = option;
        tiedForHighest = false;
      } else if (probability === highest) {
        secondHighest = highest;
        tiedForHighest = true;
      } else if (probability > secondHighest) {
        secondHighest = probability;
      }
    }

    if (tiedForHighest) return abstain("ambiguous");
    if (choice !== highestOption) return invalidResult;
    if (highest - secondHighest < 0.15) return abstain("ambiguous");
    if (highest < 0.75) return abstain("low-confidence");
    if (choice === "other") return abstain("unsupported-topic");

    const intent = parseHouseholdFactIntent(choice);
    if (intent === null) return abstain("unsupported-topic");
    return Object.freeze({ kind: "read", intent, confidence: highest });
  } catch {
    // Reflection on hostile proxies can throw; malformed adapter output stays bounded.
    return invalidResult;
  }
}

function abstain(
  reason: "low-confidence" | "ambiguous" | "unsupported-topic",
): PatchRoutingDecision {
  return Object.freeze({ kind: "abstain", reason });
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Reflect.ownKeys(value);
  if (keys.length !== expected.length || keys.some((key) => typeof key !== "string")) {
    return false;
  }
  if (expected.some((key) => !Object.hasOwn(value, key))) return false;
  return keys.every((key) => {
    if (typeof key !== "string") return false;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && "value" in descriptor && descriptor.enumerable;
  });
}
