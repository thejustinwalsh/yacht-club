import { OpenWorkflow, Worker, type Workflow } from "openworkflow";
import { BackendSqlite } from "openworkflow/sqlite";

export type DurableWorkflowRuntime = Readonly<{
  backend: BackendSqlite;
  worker: Worker;
  client: OpenWorkflow;
  start(): Promise<void>;
  stop(): Promise<void>;
}>;
export type DurableSyncInput = Readonly<{
  householdId: string;
  connectionId: string;
  runId: string;
}>;

/** Shared local runtime. OpenWorkflow uses workflow_runs/step_attempts and openworkflow_migrations tables in the supplied DB. */
export function createDurableWorkflowRuntime(
  options: Readonly<{
    databasePath: string;
    workflows: readonly Workflow<any, any, any>[];
  }>,
): DurableWorkflowRuntime {
  if (!options.databasePath.trim())
    throw new TypeError("Workflow database path is required.");
  const backend = BackendSqlite.connect(options.databasePath, {
    namespaceId: "yacht-club",
    runMigrations: true,
  });
  const client = new OpenWorkflow({ backend });
  for (const workflow of options.workflows)
    client.implementWorkflow(workflow.spec, workflow.fn);
  const worker = client.newWorker({ concurrency: 1 });
  return Object.freeze({
    backend,
    worker,
    client,
    start: () => worker.start(),
    stop: async () => {
      await worker.stop();
      await backend.stop();
    },
  });
}

function opaque(value: unknown, label: string): string {
  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 128 ||
    value.trim() !== value ||
    /[\u0000-\u001f\u007f]/.test(value)
  )
    throw new TypeError(`${label} is invalid.`);
  return value;
}

/** Validate and project inputs before OpenWorkflow persists them. */
export function enqueueSimpleFinSync(
  runtime: DurableWorkflowRuntime,
  workflow: Workflow<any, any, any>,
  input: DurableSyncInput,
  options: Readonly<{ availableAt?: Date; idempotencyKey: string }>,
) {
  if (!options.idempotencyKey || options.idempotencyKey.length > 256)
    throw new TypeError("Workflow idempotency key is invalid.");
  const projected = {
    householdId: opaque(input?.householdId, "Household"),
    connectionId: opaque(input?.connectionId, "Connection"),
    runId: opaque(input?.runId, "Run"),
  };
  return runtime.client.runWorkflow(workflow.spec, projected, {
    availableAt: options.availableAt,
    idempotencyKey: options.idempotencyKey,
  });
}
