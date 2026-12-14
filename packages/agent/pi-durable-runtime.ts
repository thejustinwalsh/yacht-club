import { registerPatchPlanningTools } from "./patch-planning-tools.ts";
import type { createPatchPlanningService } from "../server/patch-planning-service.ts";
import {
  assistantMessageText as assistantText,
  createPatchTextProjection,
  reconcilePatchText,
} from "./patch-text-projection.ts";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  Type,
  createModels,
  createProvider,
  type Model,
  type ModelThinkingLevel,
  type ProviderStreams,
} from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { estimateContextTokens } from "@earendil-works/pi-ai/utils/estimate";
import {
  Harness,
  createRegistry,
  defineDoc,
  defineDocFamily,
  watchEvents,
  type Conversation,
} from "@earendil-works/pi-durable";
import { openNodeSqliteDatabase } from "@earendil-works/pi-durable/storage/sqlite/node";
import { SqliteStorage } from "@earendil-works/pi-durable/storage/sqlite";
import { chmodSync, closeSync, openSync } from "node:fs";
import { createHash } from "node:crypto";
import { householdFactToolCatalog, type HouseholdFactIntent } from "./household-facts.ts";
import { patchSystemPrompt } from "../server/patch-prompt.ts";
import type { VerifiedAccessIdentity } from "../security/access.ts";
import type { HouseholdFactAnswer } from "./household-facts.ts";
import type { Context } from "@earendil-works/chord";
import {
  boundJsonRequest,
  privateResponse,
  validateBrowserRequest,
} from "../http/request-boundary.ts";
import { sharedInferenceCapacity } from "../server/inference-capacity.ts";
import { createPrivateModelFetch } from "./private-model-fetch.ts";
import { createPatchSessionRetention } from "./patch-session-retention.ts";

/** Persisted identity scope; bearer tokens are deliberately never part of Pi documents. */
export const PatchConversationScope = defineDoc<{
  householdId: string;
  issuer: string;
  subject: string;
  initialRequestId: string;
  initialInputDigest: string;
}>({
  kind: "yacht.patch.conversation-scope",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({
    householdId: "",
    issuer: "",
    subject: "",
    initialRequestId: "",
    initialInputDigest: "",
  }),
});
const PatchRequestReceipt = defineDocFamily<
  {
    conversationId: string;
    householdId: string;
    issuer: string;
    subject: string;
    inputDigest: string;
  },
  string
>({
  kind: "yacht.patch.request-receipt",
  version: 1,
  scope: "session",
  family: true,
  initial: () => ({
    conversationId: "",
    householdId: "",
    issuer: "",
    subject: "",
    inputDigest: "",
  }),
});
const PatchTurnReceipt = defineDocFamily<{ inputDigest: string }, string>({
  kind: "yacht.patch.turn-receipt",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  family: true,
  initial: () => ({ inputDigest: "" }),
});
class PatchRequestConflictError extends Error {}

// Pi 0.99.2 exposes this Session method at runtime but omits it from Harness's
// declaration. Guard the pinned capability instead of asserting an unsafe type.
async function unloadPatchDocuments(harness: Harness) {
  if (!("unloadDocuments" in harness) || typeof harness.unloadDocuments !== "function")
    throw new Error("Patch document cache cleanup is unavailable.");
  await harness.unloadDocuments();
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export type PatchModelConfig = Readonly<{
  baseUrl: string;
  model: string;
  apiKey: string;
  reasoningEffort?: string;
  reasoning?: boolean;
  temperature?: number;
  maxTokens?: number;
  contextWindow?: number;
}>;

export type PatchAuthorization = Readonly<{
  token: string;
  identity: VerifiedAccessIdentity;
  householdId: string;
}>;

export type PatchDurableOptions = Readonly<{
  databasePath: string;
  applicationOrigin: string;
  /** Called for each request and tool invocation; validates membership/grants again. */
  authorize(token: string): Promise<PatchAuthorization>;
  /** Bounded facts from the same services used by the browser and MCP catalog. */
  readFact(auth: PatchAuthorization, intent: HouseholdFactIntent): Promise<HouseholdFactAnswer>;
  readModelConfig(): PatchModelConfig | null;
  planning?: ReturnType<typeof createPatchPlanningService>;
  /** For synthetic tests only; production uses the configured operator endpoint. */
  models?: ReturnType<typeof createModels>;
  context?: Context;
  authorizationPollIntervalMs?: number;
  deadlineMs?: number;
  /** Synthetic clock/short retention windows for lifecycle verification. */
  sessionNow?: () => number;
  sessionIdleTimeoutMs?: number;
  sessionMaxLifetimeMs?: number;
}>;

// Local generation at 40–70 tokens/second needs room for reasoning and tool follow-ups.
const MODEL_CALL_TIMEOUT_MS = 5 * 60_000;
const TURN_DEADLINE_MS = 10 * 60_000;
const MAX_INPUT = 4_000;
const MAX_HISTORY_MESSAGES = 80;
const MAX_HISTORY_CHARACTERS = 128_000;
const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;
const CONVERSATION_ID = /^[1-9]\d{0,15}$/;
const providerId = "yacht-private";
const modelApi = "openai-completions" as const;

/** Endpoint defaults stay untouched; Pi's typed level maps to the advertised value. */
function modelThinkingLevel(config: PatchModelConfig): ModelThinkingLevel {
  if (config.reasoning === false || config.reasoningEffort === undefined) return "off";
  switch (config.reasoningEffort) {
    case "minimal":
    case "low":
    case "medium":
    case "high":
    case "xhigh":
    case "max":
      return config.reasoningEffort;
    default:
      return "medium";
  }
}

/** Keep compaction and answer budgets proportional, including small local models. */
export function patchContextBudget(contextWindow: number, outputLimit: number) {
  const maxTokens = Math.max(1, Math.min(outputLimit, 4_000, Math.floor(contextWindow / 4)));
  const reserveTokens = Math.min(
    Math.floor(contextWindow / 2),
    maxTokens + Math.max(128, Math.floor(contextWindow / 20)),
  );
  return {
    maxTokens,
    compaction: {
      enabled: true,
      reserveTokens,
      keepRecentTokens: Math.floor((contextWindow - reserveTokens) / 2),
      // Summarize inside the current turn; don't start competing background inference.
      backgroundTokens: 0,
    },
  };
}

type ActiveAuthorization = PatchAuthorization & {
  planningChanged?: boolean;
  notifyPlanning?: () => void;
  expiresAt: number;
  intent: HouseholdFactIntent;
  requestId?: string;
  configuredProvider?: string;
  configuredModel?: Readonly<{ provider: string; id: string }>;
  thinkingLevel?: ModelThinkingLevel;
  releaseInference?: () => void;
  releaseConfiguredProvider?: () => void;
};

function configuredModel(
  models: ReturnType<typeof createModels>,
  config: PatchModelConfig,
  provider: string,
) {
  const model: Model<typeof modelApi> = {
    id: config.model,
    name: config.model,
    api: modelApi,
    provider,
    baseUrl: config.baseUrl,
    reasoning: config.reasoning ?? Boolean(config.reasoningEffort),
    ...(config.reasoningEffort === undefined
      ? {}
      : {
          thinkingLevelMap: {
            minimal: config.reasoningEffort,
            low: config.reasoningEffort,
            medium: config.reasoningEffort,
            high: config.reasoningEffort,
            xhigh: config.reasoningEffort,
            max: config.reasoningEffort,
          },
          compat: { supportsReasoningEffort: true, thinkingFormat: "openai" },
        }),
    input: ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: config.contextWindow ?? 32_000,
    maxTokens: config.maxTokens ?? 4_000,
  };
  const openAI = openAICompletionsApi();
  const api: ProviderStreams = {
    ...openAI,
    stream: (selectedModel, transcript, requestOptions) =>
      openAI.stream(selectedModel, transcript, {
        ...requestOptions,
        ...(config.temperature === undefined ? {} : { temperature: config.temperature }),
        fetch: createPrivateModelFetch(),
        maxRetries: 0,
        timeoutMs: MODEL_CALL_TIMEOUT_MS,
      }),
    streamSimple: (selectedModel, transcript, requestOptions) => {
      // Pi's generic simple adapter reserves a fixed 4096 tokens. Local models
      // need a proportional margin, while keeping compaction's smaller output cap.
      const remaining =
        selectedModel.contextWindow -
        estimateContextTokens(transcript).tokens -
        Math.max(32, Math.floor(selectedModel.contextWindow / 20));
      return openAI.stream(selectedModel, transcript, {
        ...requestOptions,
        ...(requestOptions?.reasoning === undefined
          ? {}
          : { reasoningEffort: requestOptions.reasoning }),
        maxTokens: Math.max(
          1,
          Math.min(
            requestOptions?.maxTokens ??
              patchContextBudget(selectedModel.contextWindow, selectedModel.maxTokens).maxTokens,
            selectedModel.maxTokens,
            remaining,
          ),
        ),
        ...(config.temperature === undefined ? {} : { temperature: config.temperature }),
        onPayload: async (payload, selected) => {
          if (remaining < 1)
            throw new Error("The model context is too small for this Patch request.");
          return requestOptions?.onPayload?.(payload, selected);
        },
        fetch: createPrivateModelFetch(),
        maxRetries: 0,
        timeoutMs: MODEL_CALL_TIMEOUT_MS,
      });
    },
  };
  models.setProvider(
    createProvider({
      id: provider,
      name: "Configured private inference endpoint",
      baseUrl: config.baseUrl,
      auth: {
        apiKey: {
          name: "Configured private inference endpoint",
          resolve: async () => ({ auth: { apiKey: config.apiKey } }),
        },
      },
      models: [model],
      api,
    }),
  );
  return model;
}

function inputIntent(input: string): HouseholdFactIntent {
  const value = input.toLowerCase();
  if (/month[ -]?end|monthly review|surplus/.test(value)) return "month-end";
  if (/coverage|investment.*mortgage|mortgage.*investment/.test(value))
    return "investment-coverage";
  if (/investment|holding|trigger|sell rule/.test(value)) return "investment-signals";
  if (/budget|allocat/.test(value)) return "budget";
  if (/debt|credit card|card payment/.test(value)) return "debt";
  if (/payday|next pay|deposit/.test(value)) return "payday";
  if (/commitment|reserv|bill/.test(value)) return "commitments";
  return "summary";
}

function safeError(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  });
}

/**
 * One process-owned durable Patch harness sharing the private application SQLite file,
 * never inside the checkout. Only an authenticated request can activate a conversation.
 */
export function createPatchDurableRuntime(options: PatchDurableOptions) {
  const context = options.context ?? BACKGROUND_CONTEXT;
  const active = new Map<string, ActiveAuthorization>();
  const configuredRegistry = options.models ?? createModels();
  const configuredProviders = new Set<string>();
  const configuredProviderLeases = new Map<string, number>();
  let providerVersion = 0;
  let lastConfigured: PatchModelConfig | undefined;
  let lastConfiguredModel: Model<typeof modelApi> | undefined;
  let opening: Promise<Harness> | undefined;
  let retention: ReturnType<typeof createPatchSessionRetention> | undefined;
  let retentionTimer: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const retireUnusedProviders = () => {
    if (options.models) return;
    const retained = new Set<string>();
    if (lastConfiguredModel) retained.add(lastConfiguredModel.provider);
    for (const current of active.values())
      if (current.configuredProvider) retained.add(current.configuredProvider);
    for (const [provider, leases] of configuredProviderLeases)
      if (leases > 0) retained.add(provider);
    for (const provider of configuredProviders) {
      if (!retained.has(provider)) {
        configuredRegistry.deleteProvider(provider);
        configuredProviders.delete(provider);
      }
    }
  };

  const selectConfiguredModel = (config: PatchModelConfig) => {
    if (
      lastConfigured &&
      lastConfigured.baseUrl === config.baseUrl &&
      lastConfigured.model === config.model &&
      lastConfigured.apiKey === config.apiKey &&
      lastConfigured.reasoningEffort === config.reasoningEffort &&
      lastConfigured.reasoning === config.reasoning &&
      lastConfigured.temperature === config.temperature &&
      lastConfigured.maxTokens === config.maxTokens &&
      lastConfigured.contextWindow === config.contextWindow &&
      lastConfiguredModel
    )
      return lastConfiguredModel;
    // Never replace a provider already selected by an in-flight turn. Pi resolves
    // the provider from its model reference when streaming, so each config version
    // gets an immutable provider and credential closure.
    const model = configuredModel(configuredRegistry, config, `${providerId}-${++providerVersion}`);
    configuredProviders.add(model.provider);
    lastConfigured = { ...config };
    lastConfiguredModel = model;
    retireUnusedProviders();
    return model;
  };

  const leaseConfiguredModel = (config: PatchModelConfig) => {
    const model = selectConfiguredModel(config);
    configuredProviderLeases.set(
      model.provider,
      (configuredProviderLeases.get(model.provider) ?? 0) + 1,
    );
    let released = false;
    return {
      model,
      release() {
        if (released) return;
        released = true;
        const count = configuredProviderLeases.get(model.provider) ?? 0;
        if (count <= 1) configuredProviderLeases.delete(model.provider);
        else configuredProviderLeases.set(model.provider, count - 1);
        retireUnusedProviders();
      },
    };
  };

  const getHarness = async () => {
    if (closed) throw new Error("Patch runtime is closed.");
    if (!opening) {
      opening = (async () => {
        const durablePath = options.databasePath;
        const descriptor = openSync(durablePath, "a", 0o600);
        closeSync(descriptor);
        chmodSync(durablePath, 0o600);
        const database = await openNodeSqliteDatabase(durablePath);
        database.exec("PRAGMA synchronous=FULL");
        let storage;
        try {
          storage = await SqliteStorage.open(database);
          retention = createPatchSessionRetention(database, {
            now: options.sessionNow,
            idleTimeoutMs: options.sessionIdleTimeoutMs,
            maxLifetimeMs: options.sessionMaxLifetimeMs,
          });
          await retention.sweep();
        } catch (error) {
          database.close();
          throw error;
        }
        const registry = createRegistry();
        registry.systemPrompt.section("yacht-patch-guidance", () => patchSystemPrompt);
        if (options.planning) {
          const planning = options.planning;
          registry.systemPrompt.section("yacht-planning-context", async (request, callContext) => {
            const scope = await request.read.snapshot(
              PatchConversationScope,
              request.conversationId,
              callContext,
            );
            if (!scope) throw new Error("Patch context unavailable.");
            const auth = await getAuthorized(String(request.conversationId), scope);
            const state = await planning.context({
              accessToken: auth.token,
              conversationId: String(request.conversationId),
            });
            return `Trusted household calendar and planning access: ${JSON.stringify({ today: state.today, missingInputs: state.missingInputs, role: state.role, canCreate: state.canCreate, sourceRevisions: state.sourceRevisions })}. Use this calendar for relative dates. Read manage_tracked_plan context before preparing records. Model tools cannot elevate permissions.`;
          });
          registerPatchPlanningTools(registry, {
            service: planning,
            authorize: async (api, callContext) => {
              const scope = await api.snapshot(
                PatchConversationScope,
                api.conversationId,
                callContext,
              );
              if (!scope || !active.get(String(api.conversationId))?.requestId)
                throw new Error("A fresh Patch request is required.");
              const auth = await getAuthorized(String(api.conversationId), scope);
              return { accessToken: auth.token, conversationId: String(api.conversationId) };
            },
            changed: (id) => {
              const live = active.get(id);
              if (live) {
                live.planningChanged = true;
                live.notifyPlanning?.();
              }
            },
          });
        }
        registry.systemPrompt.section("yacht-authorized-facts", async (request, callContext) => {
          const scope = await request.read.snapshot(
            PatchConversationScope,
            request.conversationId,
            callContext,
          );
          if (!scope) throw new Error("Patch conversation scope is unavailable.");
          const authorization = await getAuthorized(String(request.conversationId), scope);
          const answer = await options.readFact(
            authorization,
            active.get(String(request.conversationId))?.intent ?? "summary",
          );
          return `Fresh authorized fact (dated source metadata follows):\n${JSON.stringify(answer)}`;
        });
        // This is the same bounded saved-plan operation/catalog used by household facts and MCP.
        registry.tools.add({
          name: householdFactToolCatalog.name,
          description: householdFactToolCatalog.description,
          parameters: Type.Object({
            intent: Type.String({ enum: [...householdFactToolCatalog.intents] }),
          }),
          replay: "safe",
          execute: async (args, api, toolContext) => {
            const intent = (args as { intent: HouseholdFactIntent }).intent;
            const conversationId = String(api.conversationId);
            const live = active.get(conversationId);
            if (!live || live.expiresAt < Date.now())
              throw new Error("A fresh authorized Patch request is required.");
            const scope = await api.snapshot(
              PatchConversationScope,
              api.conversationId,
              toolContext,
            );
            if (!scope) throw new Error("Patch conversation scope is unavailable.");
            const fresh = await getAuthorized(conversationId, scope);
            const answer = await options.readFact(fresh, intent);
            return { content: [{ type: "text", text: JSON.stringify(answer) }] };
          },
        });
        const harness = await Harness.open(
          storage,
          { models: configuredRegistry, registry },
          context,
        );
        retentionTimer = setInterval(() => {
          if (!closed)
            void retention
              ?.sweep()
              .then(async (removed) => {
                if (removed > 0) await unloadPatchDocuments(harness);
              })
              .catch(() => {
                /* retry at the next interval */
              });
        }, 60_000);
        retentionTimer.unref();
        return harness;
      })().catch((error) => {
        opening = undefined;
        throw error;
      });
    }
    return opening;
  };
  async function getAuthorized(
    conversationId: string,
    scope: Readonly<{ householdId: string; issuer: string; subject: string }>,
  ): Promise<PatchAuthorization> {
    const current = active.get(conversationId);
    if (current && current.expiresAt > Date.now()) {
      const fresh = await options.authorize(current.token);
      if (
        fresh.householdId === scope.householdId &&
        fresh.identity.issuer === scope.issuer &&
        fresh.identity.subject === scope.subject
      ) {
        current.expiresAt = Date.now() + 15 * 60_000;
        return fresh;
      }
      current.expiresAt = 0;
      throw new Error("Patch conversation access changed.");
    }
    // Resume requires a freshly authenticated request. No Access bearer is stored for recovery.
    throw new Error("Reconnect to Patch to resume this conversation.");
  }

  async function handle(request: Request): Promise<Response> {
    const validationRequest =
      request.method === "DELETE"
        ? new Request(request.url, { method: "POST", headers: request.headers })
        : request;
    const rejected = validateBrowserRequest(validationRequest, options.applicationOrigin);
    if (rejected) return privateResponse(rejected);
    const bounded = await boundJsonRequest(request, 16_000);
    if (bounded instanceof Response) return privateResponse(bounded);
    let authorization: PatchAuthorization;
    try {
      authorization = await options.authorize(readToken(bounded));
    } catch {
      return safeError(401, "Sign in again to continue with Patch.");
    }
    let body: unknown;
    try {
      body = await bounded.json();
    } catch {
      return safeError(
        400,
        request.method === "DELETE"
          ? "Select a Patch conversation to stop."
          : "Send a valid Patch message.",
      );
    }
    if (
      request.method === "POST" &&
      body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      "action" in body &&
      body.action === "dismiss"
    ) {
      if (
        Object.keys(body).some((key) => !["action", "conversationId"].includes(key)) ||
        !("conversationId" in body) ||
        typeof body.conversationId !== "string" ||
        !CONVERSATION_ID.test(body.conversationId)
      )
        return safeError(400, "Select a Patch session to end.");
      try {
        const harness = await getHarness();
        const conversation = await harness.conversation(
          Number(body.conversationId) as never,
          context,
        );
        if (!conversation) return safeError(404, "That Patch conversation is unavailable.");
        const scope = await harness.snapshot(PatchConversationScope, conversation.id, context);
        if (
          !scope ||
          scope.householdId !== authorization.householdId ||
          scope.issuer !== authorization.identity.issuer ||
          scope.subject !== authorization.identity.subject
        )
          return safeError(404, "That Patch conversation is unavailable.");
        const id = String(conversation.id);
        const identity = {
          householdId: scope.householdId,
          issuer: scope.issuer,
          subject: scope.subject,
        };
        if (!retention?.dismiss(id, identity))
          return safeError(404, "That Patch conversation is unavailable.");
        await conversation.abort(context);
        await conversation.waitForIdle(context);
        const current = active.get(id);
        current?.releaseInference?.();
        current?.releaseConfiguredProvider?.();
        active.delete(id);
        retireUnusedProviders();
        await retention.sweep();
        await unloadPatchDocuments(harness);
        return privateResponse(new Response(null, { status: 204 }));
      } catch {
        return safeError(503, "Patch could not end this session.");
      }
    }
    if (request.method === "DELETE") {
      const id =
        body &&
        typeof body === "object" &&
        !Array.isArray(body) &&
        Object.keys(body).length === 1 &&
        Object.hasOwn(body, "conversationId")
          ? (body as Record<string, unknown>).conversationId
          : undefined;
      if (typeof id !== "string" || !CONVERSATION_ID.test(id))
        return safeError(400, "Select a Patch conversation to stop.");
      const harnessPromise = opening;
      if (!harnessPromise) return privateResponse(new Response(null, { status: 204 }));
      try {
        const harness = await harnessPromise;
        const conversation = await harness.conversation(Number(id) as never, context);
        if (!conversation) return safeError(404, "That Patch conversation is unavailable.");
        const scope = await harness.snapshot(PatchConversationScope, conversation.id, context);
        if (
          !scope ||
          scope.householdId !== authorization.householdId ||
          scope.issuer !== authorization.identity.issuer ||
          scope.subject !== authorization.identity.subject
        )
          return safeError(404, "That Patch conversation is unavailable.");
        const conversationKey = String(conversation.id);
        const current = active.get(conversationKey);
        const stoppingRequest = current?.requestId;
        const beforeStop = stoppingRequest ? await conversation.context(context) : undefined;
        const inputEntry = beforeStop?.entries
          .slice()
          .reverse()
          .find((entry) => entry.model?.some((message) => message.role === "user"));
        await conversation.abort(context);
        if (inputEntry) {
          const afterStop = await conversation.context(context);
          const following = afterStop.entries.slice(
            afterStop.entries.findIndex((entry) => entry.id === inputEntry.id) + 1,
          );
          const nextInput = following.findIndex((entry) =>
            entry.model?.some((message) => message.role === "user"),
          );
          const turnEntries = nextInput < 0 ? following : following.slice(0, nextInput);
          if (
            !turnEntries.some((entry) =>
              entry.model?.some(
                (message) => message.role === "assistant" && message.stopReason !== "toolUse",
              ),
            )
          ) {
            // Pi has no partial to commit when cancellation precedes its first token.
            // Keep this display-only event out of model context.
            await conversation.commit(
              (tx) =>
                tx.appendEntry(conversation.id, {
                  kind: "yacht.patch.stopped-before-output",
                  data: { afterEntryId: turnEntries.at(-1)?.id ?? inputEntry.id },
                }),
              context,
            );
          }
        }
        // A new turn can be admitted while abort's completion is being delivered.
        // Only release the reservation that this Stop request actually observed.
        current?.releaseInference?.();
        current?.releaseConfiguredProvider?.();
        if (active.get(conversationKey) === current) active.delete(conversationKey);
        retireUnusedProviders();
        return privateResponse(new Response(null, { status: 204 }));
      } catch {
        return safeError(503, "Patch could not stop this response.");
      }
    }
    if (
      request.method === "POST" &&
      body &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.hasOwn(body, "action") &&
      (body as Record<string, unknown>).action === "history"
    ) {
      const record = body as Record<string, unknown>;
      if (
        Object.keys(record).some((key) => !["action", "conversationId"].includes(key)) ||
        typeof record.conversationId !== "string" ||
        !CONVERSATION_ID.test(record.conversationId)
      )
        return safeError(400, "Select a Patch conversation to restore.");
      const modelConfig = options.readModelConfig();
      if (!modelConfig)
        return new Response(null, {
          status: 204,
          headers: { "Cache-Control": "private, no-store" },
        });
      try {
        const harness = await getHarness();
        const conversation = await harness.conversation(
          Number(record.conversationId) as never,
          context,
        );
        if (!conversation) return safeError(404, "That Patch conversation is unavailable.");
        const scope = await harness.snapshot(PatchConversationScope, conversation.id, context);
        if (
          !scope ||
          scope.householdId !== authorization.householdId ||
          scope.issuer !== authorization.identity.issuer ||
          scope.subject !== authorization.identity.subject
        )
          return safeError(404, "That Patch conversation is unavailable.");
        if (
          !retention?.resume(String(conversation.id), {
            householdId: scope.householdId,
            issuer: scope.issuer,
            subject: scope.subject,
          })
        )
          return safeError(404, "That Patch session has ended.");
        const transcript = await conversation.context(context);
        // Model context deliberately omits aborted/error replies. The visible history must
        // preserve them, while still honoring the context's explicit replacements/omissions.
        const edits = new Map(
          transcript.entries.flatMap((entry) =>
            (entry.edits ?? []).map((edit) => [edit.target, edit] as const),
          ),
        );
        const stoppedAfterEntries = new Set(
          transcript.entries.flatMap((entry) => {
            const data = entry.data;
            return entry.kind === "yacht.patch.stopped-before-output" &&
              data &&
              typeof data === "object" &&
              !Array.isArray(data) &&
              typeof data.afterEntryId === "number"
              ? [data.afterEntryId]
              : [];
          }),
        );
        const candidates = transcript.entries.flatMap((entry) => {
          const edit = edits.get(entry.id);
          if (edit?.action === "omit") return [];
          const visibleMessages = edit?.action === "replace" ? edit.messages : (entry.model ?? []);
          const displayed = visibleMessages.flatMap((message) => {
            if (message.role !== "assistant" && message.role !== "user") return [];
            const content = transcriptMessageText(message);
            const incompleteReason =
              message.role === "assistant"
                ? message.stopReason === "pending" || message.stopReason === "deferred"
                  ? "interrupted"
                  : message.stopReason === "aborted" ||
                      message.stopReason === "error" ||
                      message.stopReason === "length"
                    ? message.stopReason
                    : undefined
                : undefined;
            // Stop can happen before the first token. Preserve its status even when
            // there is no assistant text, so reload does not erase the cancellation.
            if (!content.trim() && !incompleteReason) return [];
            return [
              { role: message.role, content, ...(incompleteReason ? { incompleteReason } : {}) },
            ];
          });
          if (stoppedAfterEntries.has(entry.id))
            displayed.push({ role: "assistant", content: "", incompleteReason: "aborted" });
          return displayed;
        });
        // Keep the tail of the transcript. Truncating from the front preserves the most recent
        // user/assistant exchanges when a conversation reaches the response-size bound.
        const messages: (typeof candidates)[number][] = [];
        let characters = 0;
        for (const message of candidates.slice(-MAX_HISTORY_MESSAGES).reverse()) {
          if (characters + message.content.length > MAX_HISTORY_CHARACTERS) break;
          messages.unshift(message);
          characters += message.content.length;
        }
        // Conversation reads can yield while membership is revoked; authorize at the response edge.
        const fresh = await options.authorize(readToken(bounded));
        if (
          fresh.householdId !== scope.householdId ||
          fresh.identity.issuer !== scope.issuer ||
          fresh.identity.subject !== scope.subject
        )
          return safeError(404, "That Patch conversation is unavailable.");
        return privateResponse(
          Response.json({
            conversationId: record.conversationId,
            messages: messages.slice(-MAX_HISTORY_MESSAGES),
          }),
        );
      } catch {
        return safeError(503, "Patch history is temporarily unavailable.");
      }
    }
    if (request.method !== "POST") return safeError(405, "This Patch request is not supported.");
    if (!body || typeof body !== "object" || Array.isArray(body))
      return safeError(400, "Send a valid Patch message.");
    const record = body as Record<string, unknown>;
    if (
      Object.keys(record).some((key) => !["input", "requestId", "conversationId"].includes(key)) ||
      typeof record.input !== "string" ||
      !record.input.trim() ||
      record.input.length > MAX_INPUT ||
      typeof record.requestId !== "string" ||
      !REQUEST_ID.test(record.requestId) ||
      (record.conversationId !== undefined &&
        (typeof record.conversationId !== "string" || !CONVERSATION_ID.test(record.conversationId)))
    ) {
      return safeError(400, "Enter a question of up to 4,000 characters.");
    }
    const modelConfig = options.readModelConfig();
    if (!modelConfig)
      return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
    let harness: Harness;
    try {
      harness = await getHarness();
    } catch {
      return safeError(503, "Patch is temporarily unavailable.");
    }
    const inputDigest = digest(record.input);
    const turnReceiptKey = digest(record.requestId);
    const requestReceiptKey = digest(
      JSON.stringify([
        authorization.householdId,
        authorization.identity.issuer,
        authorization.identity.subject,
        record.requestId,
      ]),
    );
    let conversationId =
      typeof record.conversationId === "string" ? record.conversationId : undefined;
    if (!conversationId) {
      const receipt = await harness.snapshot(PatchRequestReceipt, requestReceiptKey, context);
      if (receipt?.conversationId) {
        if (
          receipt.householdId !== authorization.householdId ||
          receipt.issuer !== authorization.identity.issuer ||
          receipt.subject !== authorization.identity.subject
        )
          return safeError(404, "That Patch conversation is unavailable.");
        if (receipt.inputDigest !== inputDigest)
          return safeError(409, "This Patch request ID was already used for a different message.");
        conversationId = receipt.conversationId;
      }
    }
    const configuredLease = options.models ? undefined : leaseConfiguredModel(modelConfig);
    let releaseProviderLease = configuredLease?.release;
    let deferProviderLeaseRelease = false;
    let selected = options.models
      ? options.models
          .getProviders()
          .flatMap((provider) => provider.getModels())
          .find((item) => item.id === modelConfig.model)
      : configuredLease?.model;
    let thinkingLevel = modelThinkingLevel(modelConfig);
    let conversation: Conversation | undefined;
    let acquiredReservation: (() => void) | undefined;
    try {
      if (conversationId) {
        conversation = await harness.conversation(Number(conversationId) as never, context);
        if (!conversation) return safeError(404, "That Patch conversation is unavailable.");
        const scope = await harness.snapshot(PatchConversationScope, conversation.id, context);
        if (
          !scope ||
          scope.householdId !== authorization.householdId ||
          scope.issuer !== authorization.identity.issuer ||
          scope.subject !== authorization.identity.subject
        )
          return safeError(404, "That Patch conversation is unavailable.");
        if (
          !retention?.resume(String(conversation.id), {
            householdId: scope.householdId,
            issuer: scope.issuer,
            subject: scope.subject,
          })
        )
          return safeError(404, "That Patch session has ended.");
        if (scope.initialRequestId === record.requestId && scope.initialInputDigest !== inputDigest)
          return safeError(409, "This Patch request ID was already used for a different message.");
        // Do not replace the live authorization until the persisted scope has been checked.
        // A rejected cross-principal resume must not clobber the in-flight owner's entry.
        const pending = active.get(String(conversation.id));
        if (pending?.requestId && pending.requestId !== record.requestId) {
          return privateResponse(
            Response.json(
              { error: "Patch is helping with another conversation. Try again shortly." },
              {
                status: 429,
                headers: { "Retry-After": "3", "Cache-Control": "private, no-store" },
              },
            ),
          );
        }
        if (pending?.releaseInference && pending.requestId === record.requestId) {
          selected =
            configuredRegistry.getModel(
              pending.configuredModel?.provider ?? "",
              pending.configuredModel?.id ?? "",
            ) ?? selected;
          thinkingLevel = pending.thinkingLevel ?? thinkingLevel;
        }
        active.set(String(conversation.id), {
          ...authorization,
          expiresAt: Date.now() + 15 * 60_000,
          intent: inputIntent(record.input),
          requestId: record.requestId,
          ...(pending?.releaseInference && pending.configuredProvider
            ? { configuredProvider: pending.configuredProvider }
            : selected
              ? { configuredProvider: selected.provider }
              : {}),
          ...(pending?.releaseInference && pending.configuredModel
            ? { configuredModel: pending.configuredModel }
            : selected
              ? { configuredModel: { provider: selected.provider, id: selected.id } }
              : {}),
          thinkingLevel,
          ...(pending?.releaseInference && pending.releaseConfiguredProvider
            ? { releaseConfiguredProvider: pending.releaseConfiguredProvider }
            : releaseProviderLease
              ? { releaseConfiguredProvider: releaseProviderLease }
              : {}),
          ...(pending?.releaseInference
            ? { releaseInference: pending.releaseInference, requestId: pending.requestId }
            : {}),
        });
      } else {
        conversation = await harness.createConversation(
          {
            ownership: { kind: "ownerless" },
            init: async (tx, id) => {
              const doc = await tx.doc(PatchConversationScope, id);
              doc.householdId = authorization.householdId;
              doc.issuer = authorization.identity.issuer;
              doc.subject = authorization.identity.subject;
              doc.initialRequestId = record.requestId as string;
              doc.initialInputDigest = inputDigest;
              const receipt = await tx.doc(
                PatchRequestReceipt,
                requestReceiptKey,
                requestReceiptKey,
              );
              if (receipt.conversationId)
                throw new PatchRequestConflictError("Duplicate Patch request ID.");
              receipt.conversationId = String(id);
              receipt.householdId = authorization.householdId;
              receipt.issuer = authorization.identity.issuer;
              receipt.subject = authorization.identity.subject;
              receipt.inputDigest = inputDigest;
              const turn = await tx.doc(PatchTurnReceipt, id, turnReceiptKey, turnReceiptKey);
              turn.inputDigest = inputDigest;
            },
          },
          context,
        );
        retention?.track(String(conversation.id), {
          householdId: authorization.householdId,
          issuer: authorization.identity.issuer,
          subject: authorization.identity.subject,
        });
        active.set(String(conversation.id), {
          ...authorization,
          expiresAt: Date.now() + 15 * 60_000,
          intent: inputIntent(record.input),
          requestId: record.requestId,
          ...(selected ? { configuredProvider: selected.provider } : {}),
          ...(selected
            ? { configuredModel: { provider: selected.provider, id: selected.id } }
            : {}),
          thinkingLevel,
          ...(releaseProviderLease ? { releaseConfiguredProvider: releaseProviderLease } : {}),
        });
      }
      if (selected)
        await conversation.setModel({ provider: selected.provider, modelId: selected.id }, context);
      await conversation.setThinkingLevel(thinkingLevel, context);
      const budget = patchContextBudget(
        selected?.contextWindow ?? 32_000,
        selected?.maxTokens ?? 4_000,
      );
      await conversation.setCompaction(budget.compaction, context);
      await conversation.setStreamOptions(
        { timeoutMs: MODEL_CALL_TIMEOUT_MS, maxRetries: 0 },
        context,
      );
      await conversation.setRetryPolicy({ enabled: false, maxRetries: 0, baseDelayMs: 0 }, context);
      await conversation.setActiveTools(
        [
          householdFactToolCatalog.name,
          ...(options.planning ? ["assess_purchase", "manage_tracked_plan"] : []),
        ],
        context,
      );
      // Recheck principal/membership before durable admission; stable requestId deduplicates retries.
      if (!conversation) throw new Error("Patch conversation is unavailable.");
      const currentConversation = conversation;
      await getAuthorized(
        String(currentConversation.id),
        (await harness.snapshot(PatchConversationScope, currentConversation.id, context))!,
      );
      const activeAuthorization = active.get(String(currentConversation.id))!;
      await currentConversation.commit(async (tx) => {
        const turn = await tx.doc(
          PatchTurnReceipt,
          currentConversation.id,
          turnReceiptKey,
          turnReceiptKey,
        );
        if (turn.inputDigest && turn.inputDigest !== inputDigest)
          throw new PatchRequestConflictError();
        turn.inputDigest = inputDigest;
      }, context);
      const samePendingRequest =
        activeAuthorization.requestId === record.requestId && activeAuthorization.releaseInference;
      const releaseInference = samePendingRequest
        ? activeAuthorization.releaseInference
        : sharedInferenceCapacity.acquire();
      if (!releaseInference) {
        active.delete(String(currentConversation.id));
        retireUnusedProviders();
        return privateResponse(
          Response.json(
            { error: "Patch is helping with another conversation. Try again shortly." },
            { status: 429, headers: { "Retry-After": "3", "Cache-Control": "private, no-store" } },
          ),
        );
      }
      if (!samePendingRequest) acquiredReservation = releaseInference;
      activeAuthorization.requestId = record.requestId;
      activeAuthorization.releaseInference = releaseInference;
      harness.resume();
      const submission = await currentConversation.submit(
        { type: "input", content: record.input, requestId: record.requestId, whenBusy: "reject" },
        context,
      );
      const events = await watchEvents(harness, currentConversation.id, context);
      const encoder = new TextEncoder();
      let disconnect = () => {
        void events.stop();
      };
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let settled = false;
          let taskSettled = false;
          let revoked = false;
          let deadlineTriggered = false;
          let streamedText = "";
          const textProjection = createPatchTextProjection(events.snapshot.generation?.message);
          disconnect = () => {
            settled = true;
            void events.stop();
            try {
              controller.close();
            } catch {
              /* cancellation already closed the stream */
            }
          };
          const conversationKey = String(currentConversation.id);
          const send = (value: unknown) =>
            controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
          const emitText = (text: string) => {
            const update = reconcilePatchText(streamedText, text);
            if (!update) return;
            streamedText = text;
            if (update.type === "text-delta") {
              for (let offset = 0; offset < update.text.length; offset += 16_000)
                send({ type: "text-delta", text: update.text.slice(offset, offset + 16_000) });
            } else send(update);
          };
          send({ type: "conversation", conversationId: String(currentConversation.id) });
          const planningLive = active.get(conversationKey);
          if (planningLive) {
            planningLive.notifyPlanning = () => {
              if (!settled) send({ type: "planning-update" });
            };
            if (planningLive.planningChanged) planningLive.notifyPlanning();
          }
          const loseAuthorization = async () => {
            if (revoked) return;
            revoked = true;
            const current = active.get(conversationKey);
            if (current) current.expiresAt = 0;
            try {
              // Pi's abort resolves when this conversation is idle. If it fails,
              // retain the reservation until task settlement or runtime shutdown.
              await currentConversation.abort(context);
              current?.releaseInference?.();
              current?.releaseConfiguredProvider?.();
              if (active.get(conversationKey) === current) active.delete(conversationKey);
              retireUnusedProviders();
            } catch {
              /* keep inference capacity reserved while cancellation is uncertain */
            }
            if (!settled) {
              settled = true;
              send({ type: "error", message: "Patch access changed. Sign in again to continue." });
              controller.close();
            }
          };
          const reauthorize = async () => {
            if (revoked) throw new Error("Patch stream is no longer authorized.");
            try {
              const scope = await harness.snapshot(
                PatchConversationScope,
                currentConversation.id,
                context,
              );
              if (!scope) throw new Error("Conversation scope missing.");
              await getAuthorized(conversationKey, scope);
            } catch {
              await loseAuthorization();
              throw new Error("Patch stream authorization changed.");
            }
          };
          const authCheck = async () => {
            if (taskSettled || revoked) return;
            try {
              await reauthorize();
            } catch {
              /* reauthorize closes the stream on denial */
            }
          };
          try {
            // Snapshot/replay text must be authorized at the point it crosses the response boundary.
            await reauthorize();
            const initialText = assistantText(events.snapshot.generation?.message);
            if (initialText) emitText(initialText);
          } catch {
            await loseAuthorization();
            await events.stop();
            return;
          }
          const authTimer = setInterval(() => {
            void authCheck();
          }, options.authorizationPollIntervalMs ?? 15_000);
          const deadlineTimer = setTimeout(() => {
            if (taskSettled || revoked || deadlineTriggered) return;
            deadlineTriggered = true;
            if (!settled) {
              settled = true;
              try {
                send({
                  type: "error",
                  message: "Patch could not finish that response. Reconnect to continue.",
                });
                controller.close();
              } catch {
                /* the browser may already have disconnected */
              }
            }
            // Keep the global slot reserved until the durable task has actually stopped.
            void currentConversation.abort(context).catch(() => undefined);
          }, options.deadlineMs ?? TURN_DEADLINE_MS);
          deadlineTimer.unref?.();
          const _complete = submission
            .wait(context)
            .then(async (result) => {
              taskSettled = true;
              if (settled) return;
              await reauthorize();
              let completeAnswer = false;
              if (result.status === "done") {
                const answer = await currentConversation.entries(
                  { minEntryId: result.answer, maxEntryId: result.answer },
                  1,
                  undefined,
                  context,
                );
                const answerMessage = answer.items[0]?.model?.[0];
                completeAnswer =
                  answerMessage?.role === "assistant" && answerMessage.stopReason === "stop";
                const answerText = assistantText(answerMessage);
                // Recheck after reading the durable answer, immediately before emitting it.
                await reauthorize();
                emitText(answerText);
                completeAnswer = completeAnswer && answerText.trim().length > 0;
              }
              if (settled) return;
              await reauthorize();
              settled = true;
              if (completeAnswer) send({ type: "done" });
              else
                send({
                  type: "error",
                  message: "Patch could not finish that response. Reconnect to try again.",
                });
              controller.close();
            })
            .catch(() => {
              if (!settled) {
                settled = true;
                send({ type: "error", message: "Patch could not finish that response." });
                controller.close();
              }
            })
            .finally(() => {
              clearInterval(authTimer);
              clearTimeout(deadlineTimer);
              request.signal.removeEventListener("abort", disconnect);
              const current = active.get(conversationKey);
              if (current?.requestId === record.requestId) {
                current?.releaseInference?.();
                current?.releaseConfiguredProvider?.();
                if (current) {
                  current.releaseInference = undefined;
                  current.releaseConfiguredProvider = undefined;
                  current.requestId = undefined;
                }
                active.delete(conversationKey);
                retireUnusedProviders();
              }
              releaseProviderLease?.();
              releaseProviderLease = undefined;
              void events.stop();
            });
          events.start(async (batch) => {
            if (settled || taskSettled) return;
            try {
              if (request.signal.aborted) {
                disconnect();
                return;
              }
              await reauthorize();
              // Completion may have run while authorization was awaiting storage.
              // Its durable answer already fills any missed suffix.
              if (settled || taskSettled) return;
              for (const event of batch) {
                const text = textProjection.apply(event);
                if (text !== null) emitText(text);
              }
            } catch {
              if (!settled) void authCheck();
            }
          });
          request.signal.addEventListener("abort", disconnect, { once: true });
          if (request.signal.aborted) disconnect();
        },
        cancel() {
          disconnect();
        },
      });
      deferProviderLeaseRelease = true;
      return privateResponse(
        new Response(stream, {
          headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "private, no-store",
            "X-Accel-Buffering": "no",
            "X-Patch-Conversation-Id": String(currentConversation.id),
          },
        }),
      );
    } catch (error) {
      const current = conversation ? active.get(String(conversation.id)) : undefined;
      // This request may have reused an already-running reservation. Leave its live state
      // alone on a duplicate/reconnect error; the original submission owns its release.
      if (
        acquiredReservation &&
        current?.requestId === record.requestId &&
        current.releaseInference === acquiredReservation
      ) {
        acquiredReservation();
        active.delete(String(conversation!.id));
        retireUnusedProviders();
      } else if (current?.requestId === record.requestId && !current.releaseInference) {
        active.delete(String(conversation!.id));
        retireUnusedProviders();
      }
      if (error instanceof PatchRequestConflictError)
        return safeError(409, "This Patch request ID was already used for a different message.");
      return safeError(403, "Patch could not access this conversation. Reconnect and try again.");
    } finally {
      if (!deferProviderLeaseRelease) releaseProviderLease?.();
    }
  }

  async function close() {
    closed = true;
    if (retentionTimer) clearInterval(retentionTimer);
    if (opening) {
      // Drain the engine before releasing inference capacity. Clearing the map
      // first loses the reservations needed by submission cleanup.
      await (await opening).close(context);
      opening = undefined;
    }
    for (const current of active.values()) {
      current.releaseInference?.();
      current.releaseConfiguredProvider?.();
    }
    active.clear();
    if (!options.models) {
      for (const provider of configuredProviders) configuredRegistry.deleteProvider(provider);
      configuredProviders.clear();
      lastConfigured = undefined;
      lastConfiguredModel = undefined;
    }
  }
  return {
    handle,
    close,
    async inspectPlanningSession(conversationId: string, identity: VerifiedAccessIdentity) {
      if (!CONVERSATION_ID.test(conversationId)) return null;
      await getHarness();
      return retention?.inspect(conversationId, identity) ?? null;
    },
    /** Synchronous retained-session check for use at the final write boundary. */
    isPlanningSessionActive(
      conversationId: string,
      identity: VerifiedAccessIdentity,
      householdId: string,
    ) {
      if (!CONVERSATION_ID.test(conversationId) || closed) return false;
      return Boolean(
        retention?.inspect(conversationId, {
          ...identity,
          householdId,
        }),
      );
    },
    /** Start retention without invoking inference or admitting a conversation. */
    startMaintenance: async () => {
      await getHarness();
    },
  };
}

function readToken(request: Request): string {
  const header = request.headers.get("cf-access-jwt-assertion");
  if (header) return header.trim();
  const values = (request.headers.get("cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("CF_Authorization="));
  return values.length === 1 ? values[0]!.slice("CF_Authorization=".length) : "";
}

function transcriptMessageText(message: unknown): string {
  if (!message || typeof message !== "object" || !("content" in message)) return "";
  return typeof message.content === "string" ? message.content : assistantText(message);
}
