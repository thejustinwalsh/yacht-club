import { defineWorkflow, type Workflow } from "openworkflow";

export type SimpleFinSyncInput = Readonly<{
  householdId: string;
  connectionId: string;
  runId: string;
}>;
export type SimpleFinSyncOutput = Readonly<{
  runId: string;
  state: "completed" | "partial";
}>;
export type SimpleFinSyncExecutor = (
  input: SimpleFinSyncInput,
) => Promise<SimpleFinSyncOutput>;

function opaque(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 128 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new Error(`${label} is invalid.`);
  return value;
}

/** Defines one bounded sync execution. Credential claiming is deliberately outside this workflow. */
export function createSimpleFinSyncWorkflow(
  execute: SimpleFinSyncExecutor,
): Workflow<SimpleFinSyncInput, SimpleFinSyncOutput, SimpleFinSyncInput> {
  return defineWorkflow(
    {
      name: "simplefin-sync",
      version: "1",
      retryPolicy: { maximumAttempts: 1 },
    },
    async ({ input, step }) => {
      const safeInput = {
        householdId: opaque(input.householdId, "Household"),
        connectionId: opaque(input.connectionId, "Connection"),
        runId: opaque(input.runId, "Run"),
      };
      return step.run(
        { name: "sync-accounts", retryPolicy: { maximumAttempts: 1 } },
        async () => {
          try {
            const result = await execute(safeInput);
            if (
              !result ||
              result.runId !== safeInput.runId ||
              !["completed", "partial"].includes(result.state)
            )
              throw new Error("invalid result");
            return Object.freeze({
              runId: safeInput.runId,
              state: result.state,
            });
          } catch {
            throw new Error("SimpleFIN sync failed.");
          }
        },
      );
    },
  );
}
