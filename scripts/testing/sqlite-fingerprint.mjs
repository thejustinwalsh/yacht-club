import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

// Synthetic operations verification only. Prints counts and fingerprints, never records.
const [path, mode, evidence] = process.argv.slice(2);
if (!path || !evidence || !["record", "compare", "compare-restored"].includes(mode))
  throw new Error("Expected database path, record|compare|compare-restored, and evidence path.");
const db = new DatabaseSync(path, { readOnly: true });
try {
  assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  const tables = db
    .prepare("SELECT name FROM sqlite_schema WHERE type = ? AND name NOT LIKE ? ORDER BY name")
    .all("table", "sqlite_%");
  const hash = createHash("sha256");
  const immutableHash = createHash("sha256");
  let rows = 0;
  for (const { name } of tables) {
    const records = db.prepare(`SELECT * FROM "${name.replaceAll('"', '""')}"`).all();
    // Canonical row order does not depend on SQLite page layout after restore.
    const canonical = records.map((row) => JSON.stringify(row)).sort();
    rows += records.length;
    hash.update(JSON.stringify([name, canonical]));
    // Restore deliberately inserts/extends only this recovery safety hold.
    const unchanged =
      name === "durable_runtime_state"
        ? records
            .filter((row) => row.key !== "restore")
            .map((row) => JSON.stringify(row))
            .sort()
        : canonical;
    immutableHash.update(JSON.stringify([name, unchanged]));
  }
  assert.ok(rows > 0, "A persistence check needs populated records.");
  const result = {
    tables: tables.length,
    rows,
    digest: hash.digest("hex"),
    restoredDigest: immutableHash.digest("hex"),
  };
  if (mode === "record")
    writeFileSync(evidence, JSON.stringify(result), { mode: 0o600, flag: "wx" });
  else if (mode === "compare-restored") {
    const before = JSON.parse(readFileSync(evidence, "utf8"));
    assert.equal(
      result.restoredDigest,
      before.restoredDigest,
      "All records except the restore hold row must match.",
    );
    const hold = db
      .prepare("SELECT blocked_until_ms FROM durable_runtime_state WHERE key=?")
      .get("restore");
    assert.ok(
      hold?.blocked_until_ms > Date.now() + 23 * 3600000,
      "Restored jobs require a fresh recovery hold.",
    );
  } else assert.deepEqual(result, JSON.parse(readFileSync(evidence, "utf8")));
  console.log(JSON.stringify({ mode, ...result, integrity: "ok" }));
} finally {
  db.close();
}
