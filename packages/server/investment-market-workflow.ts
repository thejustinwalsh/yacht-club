import { createHash } from "node:crypto";
import { defineWorkflow } from "openworkflow";
import type { StorageDatabase } from "../storage/index.ts";
import type { DurableWorkflowRuntime } from "./durable-workflows.ts";
import { createInvestmentMarketSourceReader } from "./investment-market-source.ts";

/** All financial values stay inside this service; workflow inputs/results contain counts only. */
export function createInvestmentMarketCollector(options: {
  storage: StorageDatabase;
  reader?: ReturnType<typeof createInvestmentMarketSourceReader>;
  now?: () => number;
}) {
  const reader = options.reader ?? createInvestmentMarketSourceReader();
  const now = options.now ?? Date.now;
  return async () => {
    let collected = 0,
      failed = 0,
      skipped = 0;
    if (options.storage.durableDispatch().blockedUntil() > Date.now())
      return { collected, failed, skipped };
    const mappings = options.storage.investmentMarketMappings();
    for (const mapping of mappings.listEnabled()) {
      if (options.storage.durableDispatch().blockedUntil() > Date.now()) break;
      // Recheck before network access and again atomically before financial commit.
      const current = mappings.get(mapping.householdId, mapping.assetId);
      if (!current?.enabled || current.revision !== mapping.revision) {
        skipped++;
        continue;
      }
      const attemptedAt = new Date(now()).toISOString();
      let result: ReturnType<StorageDatabase["commitInvestmentMarketQuote"]>;
      try {
        const observation = await reader.read(mapping.sourceId, mapping.symbol);
        result = options.storage.commitInvestmentMarketQuote({
          householdId: mapping.householdId,
          assetId: mapping.assetId,
          mappingRevision: mapping.revision,
          sourceId: observation.sourceId,
          receivedAt: observation.receivedAt,
          quote: { assetId: mapping.assetId, ...observation.quote },
        });
      } catch {
        const recorded = options.storage.investmentMarketMappings().recordCollectionOutcome({
          householdId: mapping.householdId,
          assetId: mapping.assetId,
          mappingRevision: mapping.revision,
          outcome: "failed",
          attemptedAt,
        });
        if (recorded) failed++;
        else skipped++;
        continue;
      }
      if (!result) {
        skipped++;
        continue;
      }
      options.storage.investmentMarketMappings().recordCollectionOutcome({
        householdId: mapping.householdId,
        assetId: mapping.assetId,
        mappingRevision: mapping.revision,
        outcome: "succeeded",
        attemptedAt,
      });
      if (!result.replayed) collected++;
      else skipped++;
    }
    return { collected, failed, skipped };
  };
}

export function createInvestmentMarketWorkflow(
  collect: ReturnType<typeof createInvestmentMarketCollector>,
) {
  return defineWorkflow(
    { name: "investment-market-collection", version: "1", retryPolicy: { maximumAttempts: 1 } },
    async ({ step }) =>
      step.run(
        { name: "collect-mapped-observations", retryPolicy: { maximumAttempts: 1 } },
        async () => {
          try {
            return await collect();
          } catch {
            throw new Error("Market collection failed.");
          }
        },
      ),
  );
}

/** Current five-minute slot only: restart coalesces missed polls, never backfills a request storm. */
export function enqueueInvestmentMarketCollection(
  runtime: DurableWorkflowRuntime,
  workflow: ReturnType<typeof createInvestmentMarketWorkflow>,
  nowMs: number,
  mappings: readonly {
    householdId: string;
    assetId: string;
    revision: number;
    symbol?: string;
  }[] = [],
) {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0)
    throw new TypeError("Invalid market dispatch time.");
  const generation = createHash("sha256")
    .update(
      JSON.stringify(
        mappings
          .map(({ householdId, assetId, revision, symbol }) => [
            householdId,
            assetId,
            revision,
            symbol,
          ])
          .sort(([leftHousehold, leftAsset], [rightHousehold, rightAsset]) => {
            const leftKey = JSON.stringify([leftHousehold, leftAsset]);
            const rightKey = JSON.stringify([rightHousehold, rightAsset]);
            return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
          }),
      ),
    )
    .digest("hex");
  return runtime.client.runWorkflow(workflow.spec, undefined, {
    idempotencyKey: `investment-market:${Math.floor(nowMs / 300000)}:${generation}`,
  });
}
