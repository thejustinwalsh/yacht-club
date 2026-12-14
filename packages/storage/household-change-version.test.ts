import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStorage } from "./index.ts";

function temporaryPath(): { path: string; dispose(): void } {
  const directory = mkdtempSync(join(tmpdir(), "yacht-change-version-"));
  return {
    path: join(directory, "household.sqlite"),
    dispose: () => rmSync(directory, { recursive: true, force: true }),
  };
}

function audit(
  storage: ReturnType<typeof openStorage>,
  householdId: string,
  id: string,
): void {
  storage.forHousehold(householdId).createReview({
    id,
    kind: "synthetic",
    status: "created",
    createdAt: "2026-09-30T00:00:00.000Z",
    updatedAt: "2026-09-30T00:00:00.000Z",
  });
}

test("change version increments atomically and rolls back with audit writes", () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  storage.createHousehold({
    id: "household-a",
    name: "A",
    createdAt: "2026-09-30T00:00:00.000Z",
  });
  const initial = storage.getHouseholdChangeVersion("household-a");
  assert.equal(initial, "1");
  assert.throws(
    () =>
      storage.transaction(() => {
        audit(storage, "household-a", "rolled-back");
        throw new Error("rollback");
      }),
    /rollback/,
  );
  assert.equal(storage.getHouseholdChangeVersion("household-a"), initial);
  audit(storage, "household-a", "committed");
  assert.equal(storage.getHouseholdChangeVersion("household-a"), "2");
  storage.close();
  temporary.dispose();
});

test("version is visible across connections and isolated by household", () => {
  const temporary = temporaryPath();
  const first = openStorage({ path: temporary.path });
  first.createHousehold({ id: "household-a", name: "A" });
  first.createHousehold({ id: "household-b", name: "B" });
  const second = openStorage({ path: temporary.path });
  const aBefore = second.getHouseholdChangeVersion("household-a");
  const bBefore = second.getHouseholdChangeVersion("household-b");
  audit(first, "household-a", "from-first");
  assert.equal(
    second.getHouseholdChangeVersion("household-a"),
    String(Number(aBefore) + 1),
  );
  assert.equal(second.getHouseholdChangeVersion("household-b"), bBefore);
  audit(second, "household-b", "from-second");
  assert.equal(
    first.getHouseholdChangeVersion("household-b"),
    String(Number(bBefore) + 1),
  );
  first.close();
  second.close();
  temporary.dispose();
});

test("unknown household starts at version zero without creating a row", () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  assert.equal(storage.getHouseholdChangeVersion("household-new"), "0");
  assert.throws(
    () => storage.getHouseholdChangeVersion(""),
    /Household id is required/,
  );
  storage.close();
  temporary.dispose();
});

test("rejects SQLite integer overflow instead of producing an unsafe cursor", () => {
  const temporary = temporaryPath();
  const storage = openStorage({ path: temporary.path });
  storage.createHousehold({ id: "household-a", name: "A" });
  const raw = new DatabaseSync(temporary.path);
  raw
    .prepare(
      "UPDATE household_change_versions SET version = ? WHERE household_id = ?",
    )
    .run(9223372036854775807n, "household-a");
  assert.throws(() => audit(storage, "household-a", "overflow"));
  assert.equal(
    raw
      .prepare(
        "SELECT printf('%lld', version) AS version FROM household_change_versions WHERE household_id = ?",
      )
      .get("household-a")?.version,
    "9223372036854775807",
  );
  raw.close();
  storage.close();
  temporary.dispose();
});
