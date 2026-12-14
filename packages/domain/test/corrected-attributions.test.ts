import assert from "node:assert/strict";
import test from "node:test";
import { correctedAttributionSourceIds } from "../src/corrected-attributions.ts";
import type { LedgerSourceTransactionDto } from "../src/ledger-reconciliation.ts";

test("only nonempty assignments on replaced posted sources require review", () => {
  const sources: LedgerSourceTransactionDto[] = [
    {
      sourceId: "new",
      supersedesSourceId: "old",
      accountId: "a",
      postedAt: "2026-10-01",
      status: "posted",
      classification: "purchase",
      amount: { currency: "USD", minor: "-80" },
    },
  ];
  assert.deepEqual(
    [
      ...correctedAttributionSourceIds(sources, [
        { sourceId: "old", splits: [{}] },
        { sourceId: "new", splits: [{}] },
      ]),
    ],
    ["old"],
  );
  assert.equal(correctedAttributionSourceIds(sources, [{ sourceId: "old", splits: [] }]).size, 0);
});
