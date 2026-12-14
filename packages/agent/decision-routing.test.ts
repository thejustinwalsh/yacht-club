import assert from "node:assert/strict";
import test from "node:test";
import { normalizePatchDecision, patchDecisionQuestion } from "./decision-routing.ts";
import { householdFactIntents } from "./household-facts.ts";

test("Patch topic schema mirrors the shared household fact catalog and is immutable", () => {
  assert.deepEqual(patchDecisionQuestion, {
    name: "topic",
    question: "What would you like to know about your plan?",
    type: "choice",
    options: [...householdFactIntents, "other"],
  });
  assert.equal(Object.isFrozen(patchDecisionQuestion), true);
  assert.equal(Object.isFrozen(patchDecisionQuestion.options), true);
});

test("every shared read topic produces only its bounded read intent", () => {
  for (const intent of householdFactIntents) {
    const decision = normalizePatchDecision(validResult(intent));
    assert.deepEqual(decision, { kind: "read", intent, confidence: 0.92 });
    assert.equal(Object.isFrozen(decision), true);
  }
});

test("malformed and non-finite results abstain as invalid", () => {
  const valid = validResult("summary");
  const missingOption = { ...valid, probabilities: { ...valid.probabilities } };
  delete missingOption.probabilities.other;

  const unknownOption = {
    ...valid,
    probabilities: { ...valid.probabilities, "execute-transfer": 0 },
  };
  const wrongSum = {
    ...valid,
    probabilities: Object.fromEntries(
      Object.entries(valid.probabilities).map(([option, value]) => [option, value * 0.9]),
    ),
  };
  const nonEnumerable = Object.defineProperty({ ...valid }, "extra", {
    value: true,
    enumerable: false,
  });

  for (const value of [
    null,
    [],
    "summary",
    { ...valid, extra: "ignored fields are forbidden" },
    missingOption,
    unknownOption,
    wrongSum,
    withProbability("summary", Number.NaN),
    withProbability("summary", Number.POSITIVE_INFINITY),
    withProbability("summary", -0.01),
    withProbability("summary", 1.01),
    nonEnumerable,
  ]) {
    assert.deepEqual(normalizePatchDecision(value), {
      kind: "abstain",
      reason: "invalid-result",
    });
  }
});

test("choice must match the unique maximum and tied maxima are ambiguous", () => {
  const inconsistent = { ...validResult("summary"), choice: "budget" };
  assert.deepEqual(normalizePatchDecision(inconsistent), {
    kind: "abstain",
    reason: "invalid-result",
  });

  const tiedProbabilities = Object.fromEntries(
    [...householdFactIntents, "other"].map((option) => [option, 0.04 / 7]),
  );
  tiedProbabilities.summary = 0.48;
  tiedProbabilities.budget = 0.48;
  assert.deepEqual(
    normalizePatchDecision({ choice: "summary", probabilities: tiedProbabilities }),
    { kind: "abstain", reason: "ambiguous" },
  );
});

test("confidence and margin thresholds abstain before routing", () => {
  assert.deepEqual(normalizePatchDecision(validResult("summary", 0.749)), {
    kind: "abstain",
    reason: "low-confidence",
  });

  const nearTie = Object.fromEntries(
    [...householdFactIntents, "other"].map((option) => [option, 0.5 / 7]),
  );
  nearTie.summary = 0.3;
  nearTie.budget = 0.2;
  assert.deepEqual(normalizePatchDecision({ choice: "summary", probabilities: nearTie }), {
    kind: "abstain",
    reason: "ambiguous",
  });

  assert.deepEqual(normalizePatchDecision(validResult("summary", 0.75)), {
    kind: "read",
    intent: "summary",
    confidence: 0.75,
  });
});

test("other remains unsupported even when it is the confident choice", () => {
  assert.deepEqual(normalizePatchDecision(validResult("other")), {
    kind: "abstain",
    reason: "unsupported-topic",
  });
});

test("successful and abstaining results are frozen and contain no authority or arguments", () => {
  const read = normalizePatchDecision(validResult("payday"));
  assert.equal(Object.isFrozen(read), true);
  assert.deepEqual(Object.keys(read).sort(), ["confidence", "intent", "kind"]);

  const abstention = normalizePatchDecision(validResult("other"));
  assert.equal(Object.isFrozen(abstention), true);
  assert.deepEqual(Object.keys(abstention).sort(), ["kind", "reason"]);
});

function validResult(
  choice: string,
  confidence = 0.92,
): {
  choice: string;
  probabilities: Record<string, number>;
} {
  const options = [...householdFactIntents, "other"];
  const remainder = (1 - confidence) / (options.length - 1);
  return {
    choice,
    probabilities: Object.fromEntries(
      options.map((option) => [option, option === choice ? confidence : remainder]),
    ),
  };
}

function withProbability(
  choice: string,
  probability: number,
): {
  choice: string;
  probabilities: Record<string, number>;
} {
  const result = validResult(choice);
  result.probabilities[choice] = probability;
  return result;
}

test("accessors and hostile object keys never execute at the decision boundary", () => {
  let getterCalls = 0;
  const accessor = Object.defineProperty(validResult("summary"), "choice", {
    enumerable: true,
    get() {
      getterCalls++;
      return "summary";
    },
  });
  const unexpected = { ...validResult("summary"), [Symbol("authority")]: true };
  const hostile = new Proxy(
    {},
    {
      getPrototypeOf() {
        throw new Error("hostile proxy");
      },
    },
  );
  for (const value of [accessor, unexpected, hostile]) {
    assert.deepEqual(normalizePatchDecision(value), { kind: "abstain", reason: "invalid-result" });
  }
  assert.equal(getterCalls, 0);
});
