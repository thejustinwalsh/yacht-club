import type { StorageDatabase } from "../storage/index.ts";
import type { SimpleFinSyncExecutor } from "./simplefin-workflow.ts";
import { openProviderSecret } from "./provider-secrets.ts";
import { SimpleFinTransport, type SimpleFinCredential } from "./simplefin.ts";

const DAY_SECONDS = 86400;
const workerActor = { issuer: "yacht-club:worker", subject: "simplefin-sync" };

/** Server-only GET executor. Claims are a separate one-shot owner operation. */
export function createSimpleFinSyncExecutor(
  options: Readonly<{
    storage: StorageDatabase;
    loadKey: () => Uint8Array;
    transport?: Pick<SimpleFinTransport, "fetchAccounts">;
    now?: () => number;
  }>,
): SimpleFinSyncExecutor {
  const transport = options.transport ?? new SimpleFinTransport(),
    now = options.now ?? Date.now;
  return async (input) => {
    const sync = options.storage.providerSync();
    const prior = sync.getRun(
      input.householdId,
      input.connectionId,
      input.runId,
    );
    // Permanent application completion is authoritative beyond the workflow TTL.
    if (prior?.state === "succeeded")
      return { runId: input.runId, state: "completed" };
    const encrypted = options.storage
      .providerConnections(workerActor)
      .getCredential(input.householdId, input.connectionId);
    if (!encrypted) throw new Error("The provider connection is unavailable.");
    const key = Buffer.from(options.loadKey());
    let credential: SimpleFinCredential;
    try {
      credential = JSON.parse(
        openProviderSecret(
          encrypted,
          {
            provider: "simplefin",
            householdId: input.householdId,
            connectionId: input.connectionId,
          },
          key,
        ),
      );
    } catch {
      throw new Error("The provider credential could not be opened.");
    } finally {
      key.fill(0);
    }
    const at = now(),
      end = Math.floor(at / 1000),
      checkpoint = sync.completedThrough(input.householdId, input.connectionId);
    if (checkpoint !== null && checkpoint > end)
      throw new Error("Sync clock is behind the stored checkpoint.");
    const start =
      prior?.windowStartSec ??
      Math.max(0, (checkpoint ?? end - 85 * DAY_SECONDS) - 5 * DAY_SECONDS);
    const finish =
      prior?.windowEndSec ?? Math.min(end, start + 90 * DAY_SECONDS);
    const attempt = sync.reserveAttempt(
      input.householdId,
      input.connectionId,
      input.runId,
      start,
      finish,
      at,
    );
    if (attempt.replayed) return { runId: input.runId, state: "completed" };
    try {
      const accounts = await transport.fetchAccounts(credential, {
        startDate: start,
        endDate: finish,
      });
      const result = options.storage.commitProviderSync(
        {
          ...input,
          attemptId: attempt.attemptId,
          leaseToken: attempt.leaseToken,
          accounts,
          nowMs: now(),
        },
        workerActor,
      );
      return {
        runId: input.runId,
        state: result.state === "complete" ? "completed" : "partial",
      };
    } catch {
      // Failed/unknown reads keep their consumed reservation. A later retry must reserve again.
      try {
        sync.finishAttempt(attempt.attemptId, attempt.leaseToken, now(), false);
      } catch {
        /* expired, disconnected or already terminal */
      }
      throw new Error("SimpleFIN sync failed.");
    }
  };
}
