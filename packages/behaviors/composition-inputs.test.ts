import { strict as assert } from "node:assert";
import test from "node:test";
import { assertInputSlots, input, resolveInputs } from "./composition-inputs.ts";

test("shared input slots require one declaration identity by prop name", () => {
  const candles = input<readonly number[]>();
  assert.doesNotThrow(() => assertInputSlots([{ candles }, { candles }]));
  assert.throws(
    () => assertInputSlots([{ candles }, { candles: input<readonly number[]>() }]),
    /must reuse one declared input identity/,
  );
  assert.equal(input.optional<string>().optional, true);
});

test("resolution refreshes declared owner data, filters unrelated props, and applies local overrides", () => {
  const candles = input<readonly number[]>();
  const schema = { candles, theme: input<"light" | "dark">() };
  const first = resolveInputs(schema, { candles: [1], theme: "light", unrelated: "ignored" }, {});
  const next = resolveInputs(
    schema,
    { candles: [2], theme: "dark", unrelated: "ignored" },
    { candles: [9], ariaLabel: "Local label" },
  );

  assert.deepEqual(first, { candles: [1], theme: "light" });
  assert.deepEqual(next, { candles: [9], theme: "dark", ariaLabel: "Local label" });
  assert.notEqual(first, next);
});
