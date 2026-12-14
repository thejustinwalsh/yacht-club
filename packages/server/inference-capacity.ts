export type InferenceCapacity = Readonly<{
  /** Acquire one inference slot, or return null when all slots are in use. */
  acquire(): (() => void) | null;
}>;

/**
 * Creates a process-local concurrency budget for model requests.
 *
 * Acquisition never waits: callers decide whether and when to retry. The
 * returned release function is safe to call more than once.
 */
export function createInferenceCapacity(limit = 1): InferenceCapacity {
  if (!Number.isInteger(limit) || limit < 1 || limit > 32) {
    throw new RangeError(
      "Inference capacity limit must be an integer from 1 to 32.",
    );
  }

  let active = 0;

  return Object.freeze({
    acquire(): (() => void) | null {
      if (active >= limit) return null;
      active += 1;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active -= 1;
      };
    },
  });
}

/** One process-wide slot shared by the configured Patch runtime entrypoints. */
export const sharedInferenceCapacity = createInferenceCapacity(1);
