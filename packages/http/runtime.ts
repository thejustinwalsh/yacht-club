import { createPatchPlanningService } from "../server/patch-planning-service.ts";
import { createSpendingService } from "../server/spending-service.ts";
import { createSpendingHandler } from "./spending-handler.ts";
import { createHouseholdSharingService } from "../server/household-sharing-service.ts";
import { createHouseholdSharingHandler } from "./household-sharing-handler.ts";
import { createPatchPlanningSources } from "../server/patch-planning-sources.ts";
import { createPatchPlanningHandler } from "./patch-planning-handler.ts";
import { createRobinhoodReportService } from "../server/robinhood-report-service.ts";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import type { JWK } from "jose";
import { createLocalAuthService, type LocalAuthService } from "../server/local-auth-service.ts";
import { createLocalAuthHandler } from "./local-auth.ts";
import { createInvestmentMarketService } from "../server/investment-market-service.ts";
import { createAlpacaCredentialService } from "../server/alpaca-credential-service.ts";
import { createSavedMonthEndReviewReader } from "../server/saved-month-end-review.ts";
import { createMonthEndReviewService } from "../server/month-end-review-service.ts";
import { createHouseholdFactsService } from "../server/household-facts-service.ts";
import { createMortgageAssetScenarioApplication } from "../server/mortgage-asset-scenario-application.ts";
import {
  createSavedInvestmentCoverageService,
  validateInvestmentCoverageReferences,
} from "../server/saved-investment-coverage-service.ts";
import { createAgentLedgerImportService } from "../server/agent-ledger-import-service.ts";
import { createAgentProviderTransactionService } from "../server/agent-provider-transaction-service.ts";
import { createAgentGoalPolicyService } from "../server/agent-goal-policy-service.ts";
import { readOfflineSigningConfig } from "../server/offline-signing-config.ts";
import { createOfflineSnapshotService } from "../server/offline-snapshot-service.ts";
import {
  householdStrategyReferences,
  householdStrategyCatalog,
} from "../server/household-strategy-references.ts";
import { createHouseholdStrategyService } from "../server/household-strategy-service.ts";
import { createGoalPolicyService } from "../server/goal-policy-service.ts";
import { createGeneratedSaleComparisonApplication } from "../server/generated-sale-comparison-application.ts";
import { createAdvisoryOrderService } from "../server/advisory-order-service.ts";
import { readPushVapidConfig } from "../server/push-vapid.ts";
import { createProviderConnectionService } from "../server/provider-connection-service.ts";
import { createProviderMappingService } from "../server/provider-mapping-service.ts";
import { createProviderTransactionService } from "../server/provider-transaction-service.ts";
import { createPushService, type PushService } from "../server/push-service.ts";
import { createPushCredentialCrypto } from "../server/push-secrets.ts";
import { readProviderSecretKey } from "../server/provider-secrets.ts";
import { openStorage } from "../storage/index.ts";
import { createCloudflareAccessVerifier } from "../server/access.ts";
import { createSetupService } from "../server/setup-service.ts";
import { createPaycheckReviewService } from "../server/paycheck-review-service.ts";
import { createLedgerService } from "../server/ledger-service.ts";
import { createInvestmentService } from "../server/investment-service.ts";
import { createMortgageService } from "../server/mortgage-service.ts";
import { createCreditCardService } from "../server/credit-card-service.ts";
import {
  createMortgageAssetScenarioService,
  MortgageAssetScenarioAuthorizationError,
} from "../server/mortgage-asset-scenario-service.ts";
import { createTaxAssumptionsService } from "../server/tax-assumptions-service.ts";
import { readRuntimeConfig } from "./config.ts";
import { createAgentPlanService } from "../server/agent-plan-service.ts";
import { createAgentGrantService } from "../server/agent-grant-service.ts";
import { createAgentCredentialAuthenticator } from "../security/agent-credential.ts";
import { createAgentCredentialService } from "../server/agent-credential-service.ts";
import { createAccessAuthorizer, type SecurityLookups } from "../security/access.ts";
import { AgentAuthorizationError } from "../server/agent-plan-service.ts";
import { createYachtMcpHandler } from "./mcp-handler.ts";
import { createPatchDurableRuntime } from "../agent/pi-durable-runtime.ts";
import { readModelConfig } from "./model-config.ts";
import { createPatchModelSettingsService } from "../server/patch-model-settings.ts";
import { environmentKind } from "./environment.ts";

export function providerClaimsEnabledForEnvironment(
  env: Record<string, string | undefined>,
): boolean {
  return environmentKind(env) === "private" && env.YACHT_DISABLE_PROVIDER_CLAIMS !== "1";
}

function readLocalAuthConfig(
  env: Record<string, string | undefined>,
  config: ReturnType<typeof readRuntimeConfig>,
): LocalAuthService | null {
  const names = [
    "YACHT_LOCAL_AUTH_KEY_FILE",
    "YACHT_LOCAL_AUTH_DATABASE",
    "YACHT_LOCAL_AUTH_BOOTSTRAP_FILE",
  ] as const;
  const configured = names.map((name) => env[name]?.trim() || "");
  if (configured.every((value) => !value)) return null;
  if (configured.some((value) => !value))
    throw new Error("Local authentication requires its key, database, and bootstrap files.");
  const [keyFile, databasePath, bootstrapFile] = configured as [string, string, string];
  if ([keyFile, databasePath, bootstrapFile].some((path) => !isAbsolute(path)))
    throw new Error("Local authentication paths must be absolute.");
  const appRoot = realpathSync(process.cwd());
  const canonical = (path: string, mayNotExist = false) => {
    let value: string;
    if (mayNotExist && !exists(path)) {
      value = resolve(realpathSync(dirname(path)), basename(path));
    } else {
      const metadata = lstatSync(path);
      if (metadata.isSymbolicLink() || !metadata.isFile())
        throw new Error("Local authentication paths must not be symbolic links or special files.");
      value = realpathSync(path);
    }
    const withinApp = relative(appRoot, value);
    if (withinApp === "" || (!withinApp.startsWith("..") && !isAbsolute(withinApp)))
      throw new Error("Local authentication files must live outside the application directory.");
    return value;
  };
  const exists = (path: string) => {
    try {
      statSync(path);
      return true;
    } catch {
      return false;
    }
  };
  const canonicalKeyFile = canonical(keyFile);
  const canonicalBootstrapFile = canonical(bootstrapFile);
  const canonicalDatabasePath = canonical(databasePath, true);
  if (canonicalDatabasePath === realpathSync(config.databasePath))
    throw new Error("Local authentication requires a separate persistent database.");
  if (
    !config.bootstrapOwnerSubject ||
    config.accessIssuer !== config.applicationOrigin ||
    !new URL(config.applicationOrigin).hostname.endsWith(".localhost")
  )
    throw new Error("Local authentication requires an explicit localhost owner identity.");
  const privateFile = (path: string, label: string, maxBytes: number) => {
    const metadata = lstatSync(path);
    if (!metadata.isFile() || (metadata.mode & 0o777) !== 0o600 || metadata.size > maxBytes)
      throw new Error(`${label} must be a private regular file with mode 0600.`);
    return readFileSync(path, "utf8");
  };
  const signingJwk = JSON.parse(privateFile(canonicalKeyFile, "Local signing key", 16_384)) as JWK;
  const bootstrapContents = privateFile(canonicalBootstrapFile, "Local bootstrap capability", 64);
  const bootstrapMatch = /^([A-Za-z0-9_-]{43})\n?$/.exec(bootstrapContents);
  if (!bootstrapMatch)
    throw new Error(
      "Local bootstrap capability must contain one base64url key and an optional newline.",
    );
  const bootstrapCapability = bootstrapMatch[1]!;
  return createLocalAuthService({
    databasePath: canonicalDatabasePath,
    origin: config.applicationOrigin,
    audience: config.accessAudience,
    subject: config.bootstrapOwnerSubject,
    bootstrapCapability,
    signingJwk,
  });
}

export function createApplicationRuntime(env: Record<string, string | undefined>) {
  const config = readRuntimeConfig(env);
  const verifier = createCloudflareAccessVerifier({
    issuer: config.accessIssuer,
    audience: config.accessAudience,
    jwksUrl: config.accessJwksUrl,
  });
  const storage = openStorage({ path: config.databasePath });
  let localAuth: LocalAuthService | null = null;
  try {
    localAuth = readLocalAuthConfig(env, config);
    if (config.bootstrapOwnerSubject) {
      const subject = config.bootstrapOwnerSubject;
      storage.transaction(() => {
        if (!storage.getHousehold(config.householdId)) {
          storage.createHousehold({
            id: config.householdId,
            name: "My household",
          });
        }
        if (
          !storage.getMembership({
            householdId: config.householdId,
            issuer: config.accessIssuer,
            subject,
          })
        ) {
          storage.bootstrapMembership({
            householdId: config.householdId,
            issuer: config.accessIssuer,
            subject,
            role: "owner",
            actor: { issuer: config.accessIssuer, subject },
          });
        }
      });
    }
    const service = createSetupService({
      verifier,
      store: {
        getMembership(input) {
          return storage.getMembership(input);
        },
        getSetupDraft(householdId) {
          return storage.getSetupDraft(householdId);
        },
        getSetupSaveReceipt(householdId, requestId) {
          return storage.getSetupSaveReceipt(householdId, requestId);
        },
        getPreparedBudgetReview(householdId) {
          return storage.getPreparedBudgetReview(householdId);
        },
        getPreparedBudgetReviewById(householdId, id) {
          return storage.getPreparedBudgetReviewById(householdId, id);
        },
        discardPreparedBudgetReview(input) {
          return storage.discardPreparedBudgetReview(input);
        },
        saveSetupDraft(input) {
          return storage.saveSetupDraft(input);
        },
        getHouseholdPlan(householdId) {
          return storage.getHouseholdPlan(householdId);
        },
        async getCurrentPaycheckAllocation(householdId, setupRevision, asOfOn) {
          return storage.getCurrentPaycheckAllocation(householdId, setupRevision, asOfOn);
        },
        async getProviderDataHealth(householdId, nowMs) {
          return storage.getProviderDataHealth(householdId, nowMs);
        },
        listAccounts(householdId) {
          return storage.listAccounts(householdId);
        },
        getProviderAccountBalances(householdId, options) {
          return storage.getProviderAccountBalances(householdId, options);
        },
        transaction(work) {
          return storage.transaction(work);
        },
        async completeSetup(input) {
          return storage.completeSetup(input);
        },
      },
    });
    const agentAuthenticator = createAgentCredentialAuthenticator({
      getByDigest: (digest) => storage.agentCredentials().getByDigest(digest),
      getGrant: (id) => storage.agentGrants().get(id),
    });
    const agentLookups: SecurityLookups = {
      async findMembership({ identity, householdId }) {
        return storage.getMembership({ ...identity, householdId });
      },
      async findAgentGrant(id) {
        return storage.agentGrants().get(id);
      },
    };
    const creditCardService = createCreditCardService({ verifier, store: storage });
    const monthEndReader = createSavedMonthEndReviewReader({
      householdTimezone: (id) => {
        const timezone = storage.getHouseholdPlan(id)?.sourceDraft.householdTimeZone;
        return timezone?.status === "known" ? timezone.value : null;
      },
      latestBefore: (id, month) => storage.monthEndReviews().latestBefore(id, month),
    });
    const agentPlanService = createAgentPlanService({
      agentAuthenticator,
      getMonthEndReview: (id) => monthEndReader.read(id),
      lookups: agentLookups,
      getHouseholdPlan: (householdId) => storage.getHouseholdPlan(householdId),
      getCurrentPaycheckAllocation: (householdId, setupRevision, asOfOn) =>
        storage.getCurrentPaycheckAllocation(householdId, setupRevision, asOfOn),
      getHouseholdStrategy: (householdId) =>
        storage.householdStrategy().latestSnapshot(householdId),
      getHouseholdCreditCardBook: (householdId, role) =>
        creditCardService.getBookForAuthorizedHousehold(householdId, role),
      getHouseholdInvestments: (householdId, role) =>
        investmentService.getBookForAuthorizedHousehold(householdId, role),
      getHouseholdInvestmentCoverage: (householdId, role) =>
        savedInvestmentCoverageService.getBookForAuthorizedHousehold(householdId, role),
    });
    const agentAuthorizer = createAccessAuthorizer({ lookups: agentLookups });
    const agentGoalPolicyService = createAgentGoalPolicyService({
      storage,
      householdId: config.householdId,
    });
    const agentProviderTransactionService = createAgentProviderTransactionService({
      storage,
      householdId: config.householdId,
    });
    const mcp = createYachtMcpHandler({
      applicationOrigin: config.applicationOrigin,
      async authorize(token) {
        const principal = await agentAuthenticator.authenticate(token);
        if (principal.householdId !== config.householdId)
          throw new AgentAuthorizationError("Agent access denied.");
        const decision = await agentAuthorizer.authorize({
          identity: principal.identity,
          householdId: config.householdId,
          capability: "read",
          agent: { agentId: principal.agentId, grantId: principal.grantId },
        });
        if (!decision.allowed) throw new AgentAuthorizationError("Agent access denied.");
        const grant = storage.agentGrants().get(principal.grantId);
        if (!grant) throw new AgentAuthorizationError("Agent access denied.");
        // Per-request auth context lifetime, not a new expiration on the persistent credential.
        const expiresAt = Math.min(Date.now() + 60_000, grant.expiresAt?.getTime() ?? Infinity);
        return {
          agentId: principal.agentId,
          expiresAt: Math.floor(expiresAt / 1000),
          canReadProviderTransactions: decision.membership.role === "owner",
          canImportProviderTransactions:
            decision.membership.role === "owner" && grant.capabilities.includes("import:write"),
          canWriteGoalPolicy:
            decision.membership.role === "owner" && grant.capabilities.includes("budget:write"),
        };
      },
      listProviderTransactions: (token, input) =>
        agentProviderTransactionService.list({ accessToken: token, input }),
      commitProviderTransactions: (token, input) =>
        agentProviderTransactionService.commit({ accessToken: token, input }),
      readGoalPolicy: (token) => agentGoalPolicyService.getSnapshot({ accessToken: token }),
      saveGoalPolicy: (token, input) => agentGoalPolicyService.save({ accessToken: token, input }),
      async readPlan(token, intent) {
        const principal = await agentAuthenticator.authenticate(token);
        return agentPlanService.answer({
          accessToken: token,
          householdId: config.householdId,
          agentId: principal.agentId,
          grantId: principal.grantId,
          intent,
        });
      },
    });
    const ledgerService = createLedgerService({
      verifier,
      store: {
        getProviderAccountBalances: (householdId) =>
          storage.getProviderAccountBalances(householdId),
        transaction: (work) => storage.transaction(work),
        getMembership(input) {
          return storage.getMembership(input);
        },
        async listAccounts(householdId) {
          return storage.listAccounts(householdId);
        },
        createAccount(input) {
          return storage.forHousehold(input.householdId).createAccount(input);
        },
        async listLedgerSources(householdId) {
          return storage.listLedgerSources(householdId);
        },
        async listLedgerPairs(householdId) {
          return storage.listLedgerPairs(householdId);
        },
        importLedger(input) {
          return storage.importLedger(input);
        },
      },
    });
    const paycheckReviewService = createPaycheckReviewService({
      verifier,
      store: storage,
    });
    const investmentService = createInvestmentService({
      verifier,
      store: storage,
      clock: () => new Date().toISOString(),
    });
    const robinhoodReportService = createRobinhoodReportService({
      verifier,
      memberships: storage,
      reports: storage.robinhoodReports(),
      activations: storage.robinhoodActivations(),
      clock: () => new Date().toISOString(),
    });
    const scenarioStore = storage.mortgageAssetScenarios();
    const mortgageAssetScenarioService = createMortgageAssetScenarioService({
      verifier,
      store: {
        getMembership: (input) => storage.getMembership(input),
        listMortgageAssetScenarios: (householdId) =>
          scenarioStore.listMortgageAssetScenarios(householdId),
        listMortgageAssetScenarioRevisions: (householdId, scenarioId) =>
          scenarioStore.listMortgageAssetScenarioRevisions(householdId, scenarioId),
        saveMortgageAssetScenario: (input) =>
          storage.transaction(() => {
            const membership = storage.getMembership({
              householdId: input.householdId,
              issuer: input.actor.issuer,
              subject: input.actor.subject,
            });
            if (!membership || (membership.role !== "owner" && membership.role !== "editor")) {
              throw new MortgageAssetScenarioAuthorizationError(
                "Scenario write permission has changed.",
              );
            }
            return scenarioStore.saveMortgageAssetScenario(input);
          }),
      },
    });
    const mortgageService = createMortgageService({ verifier, store: storage });
    const goalPolicyService = createGoalPolicyService({ verifier, store: storage.goalPolicies() });
    const monthlyReviews = storage.monthEndReviews();
    const monthEndReviewService = createMonthEndReviewService({
      verifier,
      store: {
        save: (input) => monthlyReviews.save(input),
        latestBefore: (id, month) => monthlyReviews.latestBefore(id, month),
        latest: (householdId, month) => monthlyReviews.latest(householdId, month),
        atRevision: (householdId, month, revision) =>
          monthlyReviews.atRevision(householdId, month, revision),
        receipt: (householdId, requestId) => monthlyReviews.receipt(householdId, requestId),
        getMembership: (input) => storage.getMembership(input),
        transaction: (work) => storage.transaction(work),
        latestGoalPolicy: (householdId) => storage.goalPolicies().latestSnapshot(householdId),
        latestHouseholdStrategy: (householdId) =>
          storage.householdStrategy().latestSnapshot(householdId),
        householdTimezone: (householdId) => {
          const zone = storage.getHouseholdPlan(householdId)?.sourceDraft.householdTimeZone;
          return zone?.status === "known" ? zone.value : null;
        },
        providerMonthEndEvidence: storage.providerMonthEndEvidence(),
        insertAudit: (householdId, action, entityType, entityId, createdAt, actor) =>
          storage
            .goalPolicies()
            .insertAudit(householdId, action, entityType, entityId, createdAt, actor),
      },
    });
    const householdStrategyService = createHouseholdStrategyService({
      verifier,
      store: storage.householdStrategy(),
      catalog: (householdId) => householdStrategyCatalog(storage, householdId),
      references: (householdId, currency) =>
        householdStrategyReferences(storage, householdId, currency),
      validateInvestmentCoverage: (householdId, policy, currency) =>
        validateInvestmentCoverageReferences(storage, householdId, policy, currency),
    });
    const taxAssumptionsService = createTaxAssumptionsService({ verifier, store: storage });
    const savedInvestmentCoverageService = createSavedInvestmentCoverageService({
      verifier,
      storage,
      investments: investmentService,
      mortgages: mortgageService,
    });
    const householdFactsService = createHouseholdFactsService({
      plan: service,
      strategy: householdStrategyService,
      cards: creditCardService,
      coverage: savedInvestmentCoverageService,
      investments: investmentService,
      monthEnd: monthEndReader,
    });
    const mortgageAssetScenarioApplication = createMortgageAssetScenarioApplication({
      scenarios: mortgageAssetScenarioService,
      mortgages: mortgageService,
      investments: investmentService,
      taxes: taxAssumptionsService,
    });
    const generatedSaleComparisonService = createGeneratedSaleComparisonApplication({
      verifier,
      storage,
      investments: investmentService,
      taxes: taxAssumptionsService,
      goals: goalPolicyService,
      coverage: savedInvestmentCoverageService,
    });
    const advisoryOrderService = createAdvisoryOrderService({
      verifier,
      store: {
        getMembership: (input) => storage.getMembership(input),
        plans: storage.advisoryOrderPlans(),
        listComparisons: (householdId) => storage.generatedSaleComparisons().list(householdId),
        getQuote: (householdId, quoteId) =>
          storage.getInvestmentBook(householdId).quotes.find((entry) => entry.id === quoteId) ??
          null,
      },
    });
    const providerConnectionService = createProviderConnectionService({
      verifier,
      memberships: storage,
      connections: (actor) => storage.providerConnections(actor),
      claimsEnabled: providerClaimsEnabledForEnvironment(env),
      loadKey: () => {
        const file = env.YACHT_PROVIDER_KEY_FILE;
        if (!file) throw new Error("Provider credential encryption is not configured.");
        return readProviderSecretKey(file);
      },
    });
    const providerMappingService = createProviderMappingService({
      verifier,
      memberships: storage,
      store: storage,
    });
    const providerTransactionService = createProviderTransactionService({
      verifier,
      memberships: storage,
      repository: storage,
    });
    const pushVapid = readPushVapidConfig(env);
    let pushService: PushService | null = null;
    const pushKeyFile = env.YACHT_PUSH_KEY_FILE;
    if (pushKeyFile) {
      const pushKey = readProviderSecretKey(pushKeyFile);
      try {
        pushService = createPushService({
          verifier,
          memberships: storage,
          store: storage.pushSubscriptions(createPushCredentialCrypto(pushKey)),
        });
      } finally {
        pushKey.fill(0);
      }
    }
    let offline:
      | Promise<{
          service: ReturnType<typeof createOfflineSnapshotService>;
          keyId: string;
          publicKey: JsonWebKey;
        }>
      | undefined;
    function getOfflineSnapshots() {
      if (!offline) {
        const path = env.YACHT_OFFLINE_KEY_FILE;
        if (!path) throw new Error("Offline snapshots are not configured.");
        offline = readOfflineSigningConfig(path)
          .then((keys) => ({
            keyId: keys.keyId,
            publicKey: keys.publicKey,
            service: createOfflineSnapshotService({
              verifier,
              store: storage,
              bindDevice: keys.bindDevice,
              signer: keys.signer,
              keyId: keys.keyId,
              ttlSeconds: 24 * 60 * 60,
            }),
          }))
          .catch((error) => {
            offline = undefined;
            throw error;
          });
      }
      return offline;
    }
    async function getOfflineCapability(): Promise<boolean> {
      try {
        await getOfflineSnapshots();
        return true;
      } catch {
        return false;
      }
    }
    let patchDurable: ReturnType<typeof createPatchDurableRuntime> | undefined;
    const planningHumanControls = new WeakSet<object>();
    const patchPlanningSources = createPatchPlanningSources({
      storage,
      setupService: service,
      householdStrategyService,
      goalPolicyService,
    });
    const patchPlanningService = createPatchPlanningService({
      verifier,
      storage,
      sources: patchPlanningSources,
      sessions: {
        resume: (id, identity) => getPatchDurable().inspectPlanningSession(id, identity),
        isActive: (id, identity, householdId) =>
          getPatchDurable().isPlanningSessionActive(id, identity, householdId),
      },
      verifyHumanControl: (auth) => planningHumanControls.has(auth),
    });
    const patchPlanningHandler = createPatchPlanningHandler({
      service: patchPlanningService,
      householdId: config.householdId,
      applicationOrigin: config.applicationOrigin,
      humanControls: planningHumanControls,
    });
    function getPatchDurable() {
      return (patchDurable ??= createPatchDurableRuntime({
        databasePath: config.databasePath,
        applicationOrigin: config.applicationOrigin,
        async authorize(accessToken) {
          const identity = await verifier.authenticate(accessToken);
          const authorized = await service.getPlan({
            householdId: config.householdId,
            accessToken,
          });
          return {
            token: accessToken,
            identity,
            householdId: authorized.householdId,
          };
        },
        async readFact(auth, intent) {
          const [answer] = await householdFactsService.read(
            { householdId: auth.householdId, accessToken: auth.token },
            [intent],
          );
          if (!answer) throw new Error("The requested fact is unavailable.");
          return answer;
        },
        readModelConfig: () => readModelConfig(env),
        planning: patchPlanningService,
      }));
    }
    // Retention must run after a process restart even if nobody opens Patch.
    // This opens only its local store; no credential reads or model requests.
    void getPatchDurable()
      .startMaintenance()
      .catch(() => {
        // The chat route will report an unavailable store and retry opening it.
      });
    let closePromise: Promise<void> | undefined;
    const spendingService = createSpendingService({ storage, verifier });
    const householdSharingService = createHouseholdSharingService({ storage, verifier });
    return {
      spendingHandler: createSpendingHandler({
        service: spendingService,
        householdId: config.householdId,
        applicationOrigin: config.applicationOrigin,
      }),
      householdSharingHandler: createHouseholdSharingHandler({
        service: householdSharingService,
        householdId: config.householdId,
        applicationOrigin: config.applicationOrigin,
      }),
      getOfflineSnapshots,
      getOfflineCapability,
      providerMappingService,
      providerTransactionService,
      pushService,
      pushPublicKey: pushVapid?.publicKey ?? null,
      providerConnectionService,
      config,
      verifier,
      localAuth,
      localAuthHandler: localAuth
        ? createLocalAuthHandler({
            origin: config.applicationOrigin,
            service: localAuth,
            verifier,
            validateInviteCapability: (token) =>
              householdSharingService.validateInviteCapability(token),
          })
        : null,
      getPatchDurable,
      patchPlanningService,
      patchPlanningHandler,
      mortgageService,
      savedInvestmentCoverageService,
      creditCardService,
      mortgageAssetScenarioService,
      mortgageAssetScenarioApplication,
      taxAssumptionsService,
      goalPolicyService,
      monthEndReviewService,
      householdStrategyService,
      householdFactsService,
      generatedSaleComparisonService,
      advisoryOrderService,
      service,
      agentPlanService,
      agentGoalPolicyService,
      agentProviderTransactionService,
      agentLedgerImportService: createAgentLedgerImportService({
        storage,
        householdId: config.householdId,
      }),
      mcp,
      agentGrantService: createAgentGrantService({ verifier, storage }),
      agentCredentialService: createAgentCredentialService({ verifier, storage }),
      ledgerService,
      paycheckReviewService,
      investmentService,
      robinhoodReportService,
      investmentMarketService: createInvestmentMarketService({ verifier, storage }),
      patchModelSettingsService: createPatchModelSettingsService({
        verifier,
        storage,
        filePath: env.YACHT_MODEL_CONFIG_FILE,
        environment: env,
      }),
      alpacaCredentialService: createAlpacaCredentialService({
        verifier,
        storage,
        filePath: env.YACHT_ALPACA_KEY_FILE,
        environment: env,
      }),
      close: () =>
        (closePromise ??= (async () => {
          try {
            try {
              await patchDurable?.close();
            } finally {
              try {
                await mcp.close();
              } finally {
                localAuth?.close();
              }
            }
          } finally {
            storage.close();
          }
        })()),
    };
  } catch (error) {
    localAuth?.close();
    storage.close();
    throw error;
  }
}

// Lazy: build/static analysis never opens a database or provisions a household.
const runtimeKey = Symbol.for("yacht-club.application-runtime");
const runtimeClosingKey = Symbol.for("yacht-club.application-runtime.closing");
const runtimeCloseFailedKey = Symbol.for("yacht-club.application-runtime.close-failed");
type RuntimeGlobal = typeof globalThis & {
  [runtimeKey]?: ReturnType<typeof createApplicationRuntime>;
  [runtimeClosingKey]?: Promise<void>;
  [runtimeCloseFailedKey]?: boolean;
};
export function getApplicationRuntime() {
  const globalRuntime = globalThis as RuntimeGlobal;
  if (globalRuntime[runtimeClosingKey] || globalRuntime[runtimeCloseFailedKey])
    throw new Error("Application runtime is restarting.");
  const current = (globalRuntime[runtimeKey] ??= createApplicationRuntime(process.env));
  (
    globalThis as typeof globalThis & {
      [key: symbol]: unknown;
    }
  )[Symbol.for("yacht-club.application-runtime.close")] = current.close;
  return current;
}

// Keep one owner of both SQLite connections during server HMR. New requests
// receive the route's safe 503 until both Pi and app storage finish closing.
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    const globalRuntime = globalThis as RuntimeGlobal;
    const previous = globalRuntime[runtimeKey];
    delete globalRuntime[runtimeKey];
    delete (globalThis as typeof globalThis & { [key: symbol]: unknown })[
      Symbol.for("yacht-club.application-runtime.close")
    ];
    if (!previous) return;
    const closing = previous.close().then(
      () => {
        if (globalRuntime[runtimeClosingKey] === closing) delete globalRuntime[runtimeClosingKey];
      },
      () => {
        // A second owner must not open the database if the previous owner
        // failed to close. Keep the route unavailable until process restart.
        globalRuntime[runtimeCloseFailedKey] = true;
        if (globalRuntime[runtimeClosingKey] === closing) delete globalRuntime[runtimeClosingKey];
      },
    );
    globalRuntime[runtimeClosingKey] = closing;
  });
}
