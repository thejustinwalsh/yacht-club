import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { startProductionWorkflows } from "/app/dist/worker/worker.js";
import { startProdServer } from "/app/node_modules/vinext/dist/server/prod-server.js";
// Run only as a one-shot container check with a disposable /verification volume.
assert.ok(["0", "1"].includes(process.env.EXPECTED_PREVIOUS), "Use expected generation 0 or 1");
assert.notEqual(process.getuid(), 0, "Final image must run non-root");
assert.equal(typeof startProdServer, "function");
for (const file of [
  "anton-latin-400-normal.woff2",
  "space-grotesk-latin-wght-normal.woff2",
  "inter-latin-wght-normal.woff2",
  "ibm-plex-mono-latin-400-normal.woff2",
])
  await access("/app/dist/client/fonts/" + file);
await access("/app/dist/client/offline-runtime/offline-app.js");
await access("/app/dist/client/sw.js");
const path = "/verification/synthetic-package-check.sqlite";
const runtime = await startProductionWorkflows({ YACHT_DATABASE_PATH: path });
await runtime.stop();
const db = new DatabaseSync(path);
try {
  for (const table of ["schema_migrations", "workflow_runs", "provider_connections"])
    assert.ok(
      db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table),
    );
  db.exec(
    "CREATE TABLE IF NOT EXISTS synthetic_package_check (id TEXT PRIMARY KEY, count INTEGER NOT NULL)",
  );
  const previous = db
    .prepare("SELECT count FROM synthetic_package_check WHERE id=?")
    .get("recreation");
  assert.equal(previous?.count ?? 0, Number(process.env.EXPECTED_PREVIOUS));
  db.prepare(
    "INSERT INTO synthetic_package_check VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET count=excluded.count",
  ).run("recreation", (previous?.count ?? 0) + 1);
  console.log(
    "Final image: non-root, fonts/PWA, web module, worker SQLite startup/shutdown and persisted recreation marker verified.",
  );
} finally {
  db.close();
}
