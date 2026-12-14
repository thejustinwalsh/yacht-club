import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { migrations, runMigrations } from "./migrations.ts";

function legacy() {
  const db = new DatabaseSync(":memory:", {
    enableForeignKeyConstraints: true,
  });
  db.exec(
    "CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY,name TEXT NOT NULL,applied_at TEXT NOT NULL)",
  );
  for (const migration of migrations.filter((item) => item.version <= 16)) {
    db.exec(migration.sql);
    db.prepare("INSERT INTO schema_migrations VALUES(?,?,?)").run(
      migration.version,
      migration.name,
      "2026-01-01T00:00:00Z",
    );
  }
  db.exec(`
    INSERT INTO households VALUES('h','Synthetic','2026-01-01T00:00:00Z');
    INSERT INTO accounts VALUES('a','h','Checking','depository','USD',NULL,'2026-01-01T00:00:00Z');
    INSERT INTO accounts VALUES('b','h','Savings','depository','USD',NULL,'2026-01-01T00:00:00Z');
  `);
  return db;
}

function source(db: DatabaseSync, id: string, account: string, amount: string, kind: string) {
  db.prepare("INSERT INTO ledger_source_observations VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run(
    "h",
    id,
    account,
    "2026-01-01T00:00:00Z",
    amount,
    "USD",
    "posted",
    kind,
    null,
    "2026-01-01T00:00:00Z",
    "https://synthetic.test",
    "owner",
  );
}

test("refund schema upgrade preserves paycheck and transfer references and enables refunds", () => {
  const db = legacy();
  try {
    source(db, "pay", "a", "2000", "paycheck");
    source(db, "out", "a", "-100", "transfer");
    source(db, "in", "b", "100", "transfer");
    db.exec(`
      INSERT INTO paycheck_review_inbox VALUES('h','pay','pending',1,NULL,'2026-01-01T00:00:00Z');
      INSERT INTO ledger_reconciliation_pairs VALUES('h','pair','transfer','out','in','2026-01-01T00:00:00Z','https://synthetic.test','owner');
    `);
    const sources = db.prepare("SELECT * FROM ledger_source_observations ORDER BY source_id").all();
    assert.deepEqual(
      runMigrations(db),
      migrations.map((migration) => migration.version),
    );
    assert.deepEqual(
      db.prepare("SELECT * FROM ledger_source_observations ORDER BY source_id").all(),
      sources,
    );
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
    source(db, "refund", "a", "50", "refund");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM paycheck_review_inbox").get()?.n, 1);
    assert.throws(() => source(db, "invalid", "a", "50", "unknown"), /CHECK constraint/);
    assert.throws(
      () => db.exec("DELETE FROM ledger_source_observations WHERE source_id='pay'"),
      /FOREIGN KEY/,
    );
    assert.deepEqual(
      runMigrations(db),
      migrations.map((migration) => migration.version),
    );
  } finally {
    db.close();
  }
});

test("failed rebuild rolls back and restores foreign-key enforcement", () => {
  const db = legacy();
  try {
    db.exec("PRAGMA foreign_keys=OFF");
    source(db, "orphan", "missing", "1", "income");
    db.exec("PRAGMA foreign_keys=ON");
    assert.throws(() => runMigrations(db), /foreign-key validation/);
    assert.equal(db.prepare("PRAGMA foreign_keys").get()?.foreign_keys, 1);
    assert.equal(
      db.prepare("SELECT MAX(version) AS version FROM schema_migrations").get()?.version,
      16,
    );
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ledger_source_observations").get()?.n, 1);
    assert.equal(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE name='ledger_source_observations_new'")
        .get(),
      undefined,
    );
  } finally {
    db.close();
  }
});
