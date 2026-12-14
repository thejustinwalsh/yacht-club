import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Exercise the emitted ESM artifact: source tests cannot catch bundled CommonJS
// builtin imports. An empty disposable database has no provider or push jobs.
const { startProductionWorkflows } = await import("../../dist/worker/worker.js");
const directory = await mkdtemp(join(tmpdir(), "yacht-worker-build-"));
const path = join(directory, "empty.sqlite");
let runtime;
try {
  runtime = await startProductionWorkflows({ YACHT_DATABASE_PATH: path });
  await runtime.stop();
  const database = new DatabaseSync(path, { readOnly: true });
  try {
    const names = database
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((row) => row.name);
    assert.ok(names.includes("schema_migrations"));
    assert.ok(names.includes("workflow_runs"));
    assert.equal(database.prepare("SELECT count(*) AS count FROM workflow_runs").get().count, 0);
  } finally {
    database.close();
  }
  console.log("Production worker bundle starts and stops with shared SQLite.");
} finally {
  await runtime?.stop();
  await rm(directory, { recursive: true, force: true });
}
