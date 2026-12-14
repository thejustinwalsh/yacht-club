import {
  createInvestmentMarketCollector,
  createInvestmentMarketWorkflow,
  enqueueInvestmentMarketCollection,
} from "./investment-market-workflow.ts";
import { createInvestmentMarketSourceReader } from "./investment-market-source.ts";
import { loadAlpacaCredentials } from "./alpaca-credentials.ts";
import { readPushVapidConfig } from "./push-vapid.ts";
import { createPushCredentialCrypto } from "./push-secrets.ts";
import { createPushDeliveryService } from "./push-delivery.ts";
import { createWebPushSender } from "./web-push-sender.ts";
import { createPushDeliveryWorkflow, enqueuePushDelivery } from "./push-workflow.ts";
import { openStorage } from "../storage/index.ts";
import { readProviderSecretKey } from "./provider-secrets.ts";
import { createDurableWorkflowRuntime } from "./durable-workflows.ts";
import { createDurableDispatcher } from "./durable-dispatcher.ts";
import { createSimpleFinSyncWorkflow } from "./simplefin-workflow.ts";
import { createSimpleFinSyncExecutor } from "./simplefin-sync-executor.ts";
import { createPatchPlanningNotificationService } from "./patch-planning-notifications.ts";
import { createPatchPlanningCanMutate } from "./patch-planning-sources.ts";
import type { PushSender } from "./push-delivery.ts";
import {
  createChargeCategoryWorkflow,
  enqueueChargeCategoryBatch,
  chargeCategoryBatchIdempotencyKey,
} from "./charge-category-workflow.ts";
import { createChargeCategoryProcessor } from "./charge-category-processor.ts";
import { readModelConfig } from "../http/model-config.ts";

/** Called once by the production server bootstrap, never from an HTTP request. */
export async function startProductionWorkflows(
  env: Record<string, string | undefined>,
  dependencies: Readonly<{ pushSender?: PushSender }> = {},
) {
  if (env.YACHT_WORKFLOWS_ENABLED === "0") return { stop: async () => {} };
  const databasePath = env.YACHT_DATABASE_PATH;
  if (!databasePath) throw new Error("Background workflows require YACHT_DATABASE_PATH.");
  const storage = openStorage({ path: databasePath });
  let runtime: ReturnType<typeof createDurableWorkflowRuntime>;
  try {
    const workflow = createSimpleFinSyncWorkflow(
      createSimpleFinSyncExecutor({
        storage,
        loadKey: () => {
          if (!env.YACHT_PROVIDER_KEY_FILE)
            throw new Error("Provider credential encryption is not configured.");
          return readProviderSecretKey(env.YACHT_PROVIDER_KEY_FILE);
        },
      }),
    );
    const vapid = readPushVapidConfig(env);
    const pushCrypto =
      env.YACHT_PUSH_KEY_FILE && vapid
        ? (() => {
            const key = readProviderSecretKey(env.YACHT_PUSH_KEY_FILE!);
            try {
              return createPushCredentialCrypto(key);
            } finally {
              key.fill(0);
            }
          })()
        : null;
    const pushStore = pushCrypto ? storage.pushDelivery(pushCrypto) : null;
    let planningNotifications: ReturnType<typeof createPatchPlanningNotificationService> | null =
      null;
    const pushService =
      pushStore && vapid
        ? createPushDeliveryService({
            memberships: storage,
            store: {
              enqueue: pushStore.enqueue.bind(pushStore),
              claim: pushStore.claim.bind(pushStore),
              refreshClaim: pushStore.refreshClaim.bind(pushStore),
              finish: pushStore.finish.bind(pushStore),
              isCurrent: (claim) =>
                claim.notificationId.startsWith("patch-planning-review:")
                  ? (planningNotifications?.isCurrent(claim) ?? false)
                  : storage.isPushReviewCurrent(claim),
            },
            sender: dependencies.pushSender ?? createWebPushSender({ vapid }),
          })
        : null;
    if (pushService) {
      planningNotifications = createPatchPlanningNotificationService({
        proposals: storage.patchPlanning(),
        recipients: storage,
        memberships: storage,
        canMutate: createPatchPlanningCanMutate(storage),
        enqueue: (input) => pushService.enqueue(input),
      });
    }
    const pushWorkflow = pushService
      ? createPushDeliveryWorkflow(() => pushService.deliverPending())
      : null;
    const marketWorkflow = createInvestmentMarketWorkflow(
      createInvestmentMarketCollector({
        storage,
        reader: createInvestmentMarketSourceReader({
          alpacaCredentials: () =>
            loadAlpacaCredentials({ filePath: env.YACHT_ALPACA_KEY_FILE, environment: env }),
        }),
      }),
    );
    const chargeWorkflow = createChargeCategoryWorkflow({
      jobs: storage.chargeCategoryJobs(),
      processBatch: createChargeCategoryProcessor({
        storage,
        readModel: () => readModelConfig(env),
      }),
    });
    runtime = createDurableWorkflowRuntime({
      databasePath,
      workflows: [
        workflow,
        marketWorkflow,
        chargeWorkflow,
        ...(pushWorkflow ? [pushWorkflow] : []),
      ],
    });
    const dispatcher = createDurableDispatcher({
      storage,
      runtime,
      simplefin: workflow,
    });
    let started = false,
      stopped = false,
      inFlight: Promise<void> | null = null;
    const tick = (): Promise<void> => {
      if (inFlight) return inFlight;
      if (stopped) return Promise.resolve();
      inFlight = (async () => {
        if (storage.durableDispatch().blockedUntil() > Date.now()) return;
        if (!started) {
          await runtime.start();
          started = true;
        }
        await dispatcher.tick();
        const chargeGroups = new Map<
          string,
          ReturnType<ReturnType<typeof storage.chargeCategoryJobs>["pending"]>
        >();
        for (const job of storage.chargeCategoryJobs().pending(Date.now(), 50)) {
          chargeGroups.set(job.householdId, [...(chargeGroups.get(job.householdId) ?? []), job]);
        }
        for (const [householdId, jobs] of chargeGroups)
          await enqueueChargeCategoryBatch(
            runtime,
            chargeWorkflow,
            { householdId, jobIds: jobs.map((job) => job.jobId) },
            { idempotencyKey: chargeCategoryBatchIdempotencyKey(jobs) },
          );
        const enabledMarketMappings = storage.investmentMarketMappings().listEnabled();
        if (enabledMarketMappings.length > 0)
          await enqueueInvestmentMarketCollection(
            runtime,
            marketWorkflow,
            Date.now(),
            enabledMarketMappings,
          );
        storage.reconcileInvestmentReviews(Date.now());
        if (pushCrypto) {
          storage.reconcilePushReviews(pushCrypto, Date.now());
          if (planningNotifications)
            await planningNotifications.reconcileAll(storage.listPatchPlanningHouseholdIds());
        }
        if (pushStore && pushWorkflow && pushStore.hasDue(Date.now())) {
          await enqueuePushDelivery(runtime, pushWorkflow, Date.now());
        }
      })().finally(() => {
        inFlight = null;
      });
      return inFlight;
    };
    try {
      await tick();
    } catch (error) {
      await runtime.stop();
      throw error;
    }
    const timer = setInterval(() => {
      void tick().catch(() =>
        console.error("Background workflow dispatch failed; retrying on the next interval."),
      );
    }, 30000);
    timer.unref();
    let stopping: Promise<void> | undefined;
    return {
      stop: () =>
        (stopping ??= (async () => {
          stopped = true;
          clearInterval(timer);
          await inFlight?.catch(() => {});
          try {
            await runtime.stop();
          } finally {
            storage.close();
          }
        })()),
    };
  } catch (error) {
    storage.close();
    throw error;
  }
}
