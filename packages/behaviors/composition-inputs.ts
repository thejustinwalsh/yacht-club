const InputKey: unique symbol = Symbol("composition.input");

export type Input<T, Optional extends boolean = false> = Readonly<{
  [InputKey]: T;
  optional: Optional;
}>;
export type InputSchema = Readonly<Record<string, Input<unknown, boolean>>>;

/** Mark a renderer prop as an explicitly shared composition input. */
export const input = Object.assign(
  <T>(): Input<T, false> =>
    Object.freeze({ [InputKey]: undefined, optional: false }) as Input<T, false>,
  {
    /** Declare a shared value that an owner may omit. */
    optional: <T>(): Input<T, true> =>
      Object.freeze({ [InputKey]: undefined, optional: true }) as Input<T, true>,
  },
);

/** Validate that repeated prop names refer to one author-declared input identity. */
export function assertInputSlots(schemas: readonly InputSchema[]): void {
  const slots = new Map<string, object>();
  for (const schema of schemas) {
    for (const [name, slot] of Object.entries(schema)) {
      const existing = slots.get(name);
      if (existing && existing !== slot)
        throw new Error(`Composition input "${name}" must reuse one declared input identity.`);
      slots.set(name, slot);
    }
  }
}

/** Pass only declared shared values, then apply the child's explicit local overrides. */
export function resolveInputs(
  schema: InputSchema,
  owner: Readonly<Record<string, unknown>>,
  local: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};
  for (const key of Object.keys(schema)) {
    if (Object.hasOwn(owner, key)) resolved[key] = owner[key];
  }
  return Object.assign(resolved, local);
}
