import assert from "node:assert/strict";
import test from "node:test";
import { decodeOfflinePlan, encodeOfflinePlan, projectOfflinePlan } from "../src/offline-plan.ts";

const input = {
  setupRevision: 4,
  completedAt: "2026-09-30T12:00:00.000Z",
  source: { asOf: "2026-09-29" },
  preview: {
    status: "estimated" as const,
    period: { startsOn: "2026-09-29", endsOn: "2026-10-08" },
    nextExpectedPaydayOn: "2026-10-09",
    reserved: { currency: "USD", minor: "12500" },
    safeToSpend: null,
    privateAccountId: "must-not-project",
  },
  householdId: "must-not-project",
};

test("projects an allowlisted plan and round-trips exact nullable values", () => {
  const projection = projectOfflinePlan(input);
  assert.equal("householdId" in projection, false);
  assert.equal("privateAccountId" in projection.preview, false);
  assert.deepEqual(decodeOfflinePlan(encodeOfflinePlan(projection)), projection);
  assert.equal(projection.completedAt.startsWith("2026-09-30"), true);
  assert.equal(projection.source.asOf, "2026-09-29");
});

test("rejects unexpected fields, invalid dates, currencies, and money", () => {
  const valid = projectOfflinePlan(input);
  const extra = { ...valid, householdId: "secret" };
  assert.throws(
    () => decodeOfflinePlan(new TextEncoder().encode(JSON.stringify(extra))),
    /unexpected/,
  );
  assert.throws(
    () => projectOfflinePlan({ ...input, source: { asOf: "2026-02-30" } }),
    /source.asOf/,
  );
  assert.throws(
    () =>
      decodeOfflinePlan(
        new TextEncoder().encode(
          JSON.stringify({
            ...valid,
            preview: { ...valid.preview, reserved: { currency: "usd", minor: "1" } },
          }),
        ),
      ),
    /currency/,
  );
  assert.throws(
    () =>
      decodeOfflinePlan(
        new TextEncoder().encode(
          JSON.stringify({
            ...valid,
            preview: { ...valid.preview, period: { startsOn: "2026-10-09", endsOn: "2026-09-29" } },
          }),
        ),
      ),
    /reversed/,
  );
  assert.throws(
    () =>
      decodeOfflinePlan(
        new TextEncoder().encode(
          JSON.stringify({
            ...valid,
            preview: {
              ...valid.preview,
              reserved: { currency: "USD", minor: "1" },
              safeToSpend: { currency: "CAD", minor: "-1" },
            },
          }),
        ),
      ),
    /currencies/,
  );
  assert.throws(
    () => projectOfflinePlan({ ...input, completedAt: "2026-09-30T12:00:00" }),
    /completedAt/,
  );
  assert.throws(
    () =>
      decodeOfflinePlan(
        new TextEncoder().encode(
          JSON.stringify({
            ...valid,
            preview: {
              ...valid.preview,
              period: { startsOn: "2026-09-29", endsOn: "2026-10-08", extra: true },
            },
          }),
        ),
      ),
    /unexpected/,
  );
});

test("preserves an exact safe-to-spend deficit", () => {
  const projection = projectOfflinePlan({
    ...input,
    preview: { ...input.preview, safeToSpend: { currency: "USD", minor: "-125" } },
  });
  assert.equal(projection.preview.safeToSpend?.minor, "-125");
});

test("bounds plaintext bytes", () => {
  const valid = projectOfflinePlan(input);
  const oversized = new Uint8Array(256 * 1024 + 1);
  assert.throws(() => decodeOfflinePlan(oversized), /too large/);
  assert.equal(encodeOfflinePlan(valid) instanceof Uint8Array, true);
  assert.throws(() => decodeOfflinePlan([1, 2, 3] as unknown as Uint8Array), /bytes/);
  assert.throws(() => decodeOfflinePlan(new Uint8Array([0xff])), /JSON/);
});
