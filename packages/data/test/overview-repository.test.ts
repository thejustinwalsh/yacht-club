import assert from "node:assert/strict";
import test from "node:test";

import {
  assessSnapshotAcceptance,
  createSyntheticOverviewRepository,
  type VersionedSnapshot,
} from "../src/index.ts";

test("the synthetic repository returns a versioned, explicitly synthetic exact fixture", async () => {
  const repository = createSyntheticOverviewRepository();
  const snapshot = await repository.readSnapshot();

  assert.equal(snapshot.streamId, "synthetic-overview");
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.observedAt, null);
  assert.deepEqual(snapshot.provenance, {
    kind: "synthetic",
    freshness: "not-observed",
    label: "Synthetic Wave 1 fixtures",
  });

  assert.equal(snapshot.data.payPeriods.length, 2);
  assert.deepEqual(
    snapshot.data.payPeriods.map((period) => period.availableFunds.minor),
    ["358000", "420000"],
  );
  for (const period of snapshot.data.payPeriods) {
    assert.equal(
      BigInt(period.reserved.minor) +
        BigInt(period.savings.minor) +
        BigInt(period.safeToSpend.minor),
      BigInt(period.availableFunds.minor),
    );
  }

  const period = snapshot.data.payPeriods[0]!;
  assert.equal(period.availableFunds.minor, "358000");
  (period.availableFunds as { minor: string }).minor = "0";
  const nextSnapshot = await repository.readSnapshot();
  assert.equal(nextSnapshot.data.payPeriods[0]!.availableFunds.minor, "358000");
});

test("synthetic reads observe cancellation before their asynchronous boundary resolves", async () => {
  const repository = createSyntheticOverviewRepository();
  const controller = new AbortController();
  const pending = repository.readSnapshot({ signal: controller.signal });
  controller.abort();

  await assert.rejects(pending, { name: "AbortError" });
});

test("snapshot acceptance rejects stale, duplicate, and cross-stream responses", () => {
  const at = (streamId: string, version: number): VersionedSnapshot<string> => ({
    streamId,
    version,
    observedAt: null,
    provenance: { kind: "test" },
    data: `v${version}`,
  });

  assert.deepEqual(assessSnapshotAcceptance(null, at("overview", 1)), {
    shouldAccept: true,
    reason: "initial",
  });
  assert.deepEqual(assessSnapshotAcceptance(at("overview", 2), at("overview", 3)), {
    shouldAccept: true,
    reason: "newer-version",
  });
  assert.deepEqual(assessSnapshotAcceptance(at("overview", 3), at("overview", 3)), {
    shouldAccept: false,
    reason: "stale-or-duplicate",
  });
  assert.deepEqual(assessSnapshotAcceptance(at("overview", 3), at("overview", 2)), {
    shouldAccept: false,
    reason: "stale-or-duplicate",
  });
  assert.deepEqual(assessSnapshotAcceptance(at("overview", 3), at("goals", 4)), {
    shouldAccept: false,
    reason: "different-stream",
  });
});
