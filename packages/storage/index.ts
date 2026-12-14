import { RobinhoodReportsStore } from "./robinhood-reports.ts";
import { HouseholdInvitationStore } from "./household-invitations.ts";
import { ChargeCategoryStore } from "./charge-categories.ts";
import { ChargeCategoryJobStore } from "./charge-category-jobs.ts";
import { RobinhoodActivationStore } from "./robinhood-activation.ts";
import { InvestmentReviewSignalStore } from "./investment-review-signals.ts";
import { InvestmentMarketMappingStore } from "./investment-market-mappings.ts";
import {
  correctedAttributionSourceIds,
  CorrectedAttributionReviewRequiredError,
} from "../domain/src/corrected-attributions.ts";
import { completedMonthInTimeZone } from "../domain/src/completed-month.ts";
import { MonthEndReviewStore } from "./month-end-reviews.ts";
import { ProviderMonthEndEvidenceStore } from "./provider-month-end-evidence.ts";
export {
  ProviderMonthEndEvidenceStore,
  type ProviderMonthEndAccountStatus,
  type ProviderMonthEndEvidenceAccount,
  type ProviderMonthEndEvidenceProjection,
  type ProviderMonthEndEvidenceReason,
} from "./provider-month-end-evidence.ts";
import { HouseholdStrategyStore } from "./household-strategy.ts";
import {
  PreparedBudgetReviewStore,
  preparedBudgetUpdateReceiptJson,
  type PreparedBudgetStageUpdate,
} from "./prepared-budget-reviews.ts";
import type { PreparedBudgetReview } from "../domain/src/household-draft-preparation.ts";
import {
  aggregateHouseholdPaychecks,
  type AggregateStrategyOccurrenceScope,
  type HouseholdPaycheckAggregate,
} from "../domain/src/household-paycheck-aggregate.ts";
import { DurableDispatchStore } from "./durable-dispatch.ts";
import {
  ProviderLedgerImportStore,
  type ProviderLedgerImportInput,
  type ProviderLedgerImportResult,
} from "./provider-ledger-import.ts";
import {
  ProviderStagedTransactionsStore,
  type ProviderStagedTransactionsInput,
  type ProviderStagedTransactionsPage,
} from "./provider-staged-transactions.ts";
import { ProviderStagedStatusStore, type ProviderStagedStatus } from "./provider-staged-status.ts";
import { ProviderDataHealthStore, type ProviderDataHealth } from "./provider-data-health.ts";
import {
  ProviderAccountBalancesStore,
  type ProviderAccountBalancesOptions,
  type ProviderAccountBalancesProjection,
} from "./provider-account-balances.ts";
export type {
  ProviderAccountBalance,
  ProviderAccountBalanceProvenance,
  ProviderAccountBalancesOptions,
  ProviderAccountBalancesProjection,
  ProviderBalanceReason,
} from "./provider-account-balances.ts";
export { PROVIDER_ACCOUNT_BALANCE_FRESHNESS_MS } from "./provider-account-balances.ts";
export type { ProviderDataHealth } from "./provider-data-health.ts";
import {
  ProviderAccountMappingStore,
  type ProviderAccountMappingInput,
  type SaveProviderAccountMappingResult,
} from "./provider-account-mappings.ts";
import { ProviderSyncStore } from "./provider-sync.ts";
import {
  ProviderSyncCommitStore,
  type CommitProviderSyncInput,
  type CommitProviderSyncResult,
} from "./provider-sync-commit.ts";
import {
  ProviderConnectionsStore,
  type ProviderConnectionRepository,
} from "./provider-connections.ts";
import { PushSubscriptionStore, type PushCredentialCrypto } from "./push-subscriptions.ts";
import { PushDeliveryStore } from "./push-delivery.ts";
import { AgentGrantStore } from "./agent-grants.ts";
import { PatchPlanningStore } from "./patch-planning.ts";
import { AgentCredentialStore } from "./agent-credentials.ts";
import type { PushDeliveryClaim } from "./push-delivery.ts";
import { GoalPolicyStore } from "./goal-policies.ts";
import {
  GeneratedSaleComparisonStore,
  GeneratedComparisonEvidenceConflictError,
} from "./generated-sale-comparisons.ts";
import { AdvisoryOrderPlanStore } from "./advisory-order-plans.ts";
import { isDeepStrictEqual } from "node:util";
import { calculateLotSaleEconomics } from "../domain/src/lot-sale-economics.ts";
import { PushReviewNotificationReconciler } from "./push-review-notifications.ts";
import {
  pushReviewNotificationId,
  pushMonthEndNotificationId,
  pushInvestmentNotificationId,
} from "./push-review-notifications.ts";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, chmodSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  createSetupPayPeriodPreview,
  isSupportedHouseholdTimeZone,
  recreateLegacySetupPayPeriodPreview,
  evaluateSetupCompleteness,
  type SetupDraftDto,
  type SetupMissingInput,
  type SetupPayPeriodPreviewDto,
} from "../domain/src/setup.ts";
import { parseSetupDraft } from "../domain/src/setup-validation.ts";
import {
  reconcileLedgerImport,
  type CanonicalLedgerEntryDto,
  type LedgerPairDto,
  type LedgerReconciliationResult,
  type ReconcileLedgerImportInput,
} from "../domain/src/ledger-reconciliation.ts";
import {
  completePaycheckReview as completePaycheckReviewDomain,
  createPaycheckReview,
  rebasePaycheckReviewStrategy,
  type PaycheckReviewDto,
  type PayPeriodPlanProposalDto,
  type PaycheckSavingsTreatmentChoice,
} from "../domain/src/paycheck-review.ts";
import {
  composeHouseholdStrategyPreview,
  type HouseholdStrategyPreview,
} from "../domain/src/household-strategy-preview.ts";
import type { AllocationBase, IncomeSchedule } from "../domain/src/household-strategy.ts";
import type { HouseholdStrategy } from "../domain/src/household-strategy.ts";
import {
  calculatePayPeriodActivity,
  type PayPeriodActivitySnapshot,
  type PayPeriodObligationAttribution,
} from "../domain/src/pay-period-activity.ts";
import { parseSavePaycheckAttributionRequestInput } from "../domain/src/paycheck-review-validation.ts";
import {
  CurrencyMismatchError,
  moneyFromDto,
  moneyToDto,
  type MoneyDto,
} from "../domain/src/money.ts";
import type { SetupValue } from "../domain/src/setup.ts";
import {
  assertInvestmentLot,
  assertInvestmentQuote,
  assertSellRule,
  evaluateSellRule,
  DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS,
  selectNewestEligibleInvestmentQuote,
  type InvestmentLotDto,
  type InvestmentQuoteDto,
  type SellRuleDto,
} from "../domain/src/investment-rules.ts";
import {
  createInvestmentDecision,
  type InvestmentDecisionDto,
} from "../domain/src/investment-decisions.ts";
import {
  projectRemainingInvestmentLots,
  type InvestmentSaleAllocationDto,
} from "../domain/src/investment-dispositions.ts";
import {
  parseRecordInvestmentDecisionRequest,
  type RecordInvestmentDecisionRequest,
} from "../domain/src/investment-decision-validation.ts";
import {
  parseSaveTaxLotMetadataRequest,
  type SaveTaxLotMetadataRequest,
  type TaxLotMetadataDto,
} from "../domain/src/tax-lot-metadata.ts";
import {
  parseSaveTaxAssumptionsRequest,
  type SaveTaxAssumptionsRequest,
  type TaxAssumptionSetDto,
} from "../domain/src/tax-assumptions.ts";
import {
  parseSaveMortgageStatementRequest,
  type MortgageStatementDto,
  type SaveMortgageStatementRequest,
} from "../domain/src/mortgage-statement.ts";
import {
  parseSaveMortgageTermsRequest,
  type MortgageTermsDto,
  type SaveMortgageTermsRequest,
} from "../domain/src/mortgage-terms.ts";
import {
  MortgageAssetScenarioStore,
  type MortgageAssetScenarioStoreDatabase,
} from "./mortgage-asset-scenarios.ts";
import {
  CreditCardStatementStore,
  type StoredCreditCardStatement,
  type SaveCreditCardStatementInput,
  type SaveCreditCardStatementResult,
} from "./credit-card-statements.ts";
export {
  CreditCardStatementRequestConflictError,
  CreditCardStatementRevisionConflictError,
  type StoredCreditCardStatement,
  type SaveCreditCardStatementInput,
  type SaveCreditCardStatementResult,
} from "./credit-card-statements.ts";
export {
  MortgageAssetScenarioRequestConflictError,
  MortgageAssetScenarioRevisionConflictError,
  type StoredMortgageAssetScenario,
} from "./mortgage-asset-scenarios.ts";
import { scheduledDatesBetween } from "../domain/src/schedules.ts";
import {
  PreparedInvestmentRuleReviewStore,
  PreparedInvestmentRuleReviewConflictError,
  PreparedInvestmentRuleReviewForbiddenError,
  type PreparedInvestmentRuleReviewInput,
  type PreparedInvestmentRuleReviewResult,
} from "./prepared-investment-rule-reviews.ts";
export {
  PreparedInvestmentRuleReviewConflictError,
  PreparedInvestmentRuleReviewForbiddenError,
  type PreparedInvestmentRuleReviewActor,
  type PreparedInvestmentRuleReview,
  type PreparedInvestmentRuleReviewInput,
  type PreparedInvestmentRuleReviewResult,
} from "./prepared-investment-rule-reviews.ts";

import { migrationVersions, runMigrations } from "./migrations.ts";

const CANONICAL_MINOR = /^(?:0|[1-9]\d*|-[1-9]\d*)$/;
const CURRENCY_CODE = /^[A-Z]{3}$/;
const MAX_REQUEST_ID_LENGTH = 128;
const MAX_SETUP_DRAFT_BYTES = 1_000_000;
const MAX_PLAN_SNAPSHOT_BYTES = 2_000_000;
const MAX_LEDGER_IMPORT_TRANSACTIONS = 10_000;
const MAX_LEDGER_IMPORT_PAIRS = 5_000;
const MAX_LEDGER_IMPORT_BYTES = 4_000_000;
const MAX_PAYCHECK_REVIEW_SNAPSHOT_BYTES = 1_000_000;
const MAX_INVESTMENT_PAYLOAD_BYTES = 1_000_000;
const MAX_MORTGAGE_STATEMENT_PAYLOAD_BYTES = 1_000_000;
const MAX_MORTGAGE_TERMS_PAYLOAD_BYTES = 1_000_000;
const MAX_TAX_ASSUMPTIONS_PAYLOAD_BYTES = 1_000_000;

export interface StorageOptions {
  /** An operator-provided file path. Storage never selects a persistence path. */
  readonly path: string;
  /** SQLite lock wait in milliseconds. Defaults to five seconds. */
  readonly busyTimeoutMs?: number;
}

export interface MoneyValue {
  readonly currency: string;
  /** Canonical base-10 minor units, kept as text to avoid numeric precision loss. */
  readonly minor: string;
}

export interface Household {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
}

export interface Account {
  readonly id: string;
  readonly householdId: string;
  readonly name: string;
  readonly kind: string;
  readonly currency: string;
  readonly externalId?: string;
  readonly createdAt: string;
}

export interface LedgerTransaction {
  readonly id: string;
  readonly householdId: string;
  readonly accountId: string;
  readonly importBatchId?: string;
  readonly externalId: string;
  readonly postedAt: string;
  readonly description: string;
  readonly amount: MoneyValue;
  readonly kind: string;
  readonly createdAt: string;
}

export interface Review {
  readonly id: string;
  readonly householdId: string;
  readonly kind: string;
  readonly status: string;
  readonly periodStart?: string;
  readonly periodEnd?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface AuditEvent {
  readonly id: string;
  readonly householdId: string;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly createdAt: string;
  readonly actor?: AuditActor;
}

/** A verified Access identity; email and display claims are never stored as identity. */
export interface AuditActor {
  readonly issuer: string;
  readonly subject: string;
  readonly agentId?: string;
  readonly grantId?: string;
  readonly credentialId?: string;
}

export type HouseholdRole = "owner" | "editor" | "read-only";

export interface HouseholdMembership {
  readonly householdId: string;
  readonly issuer: string;
  readonly subject: string;
  readonly role: HouseholdRole;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
}

export interface SetupDraftSnapshot {
  readonly householdId: string;
  readonly draft: SetupDraftDto;
  readonly revision: number;
  readonly updatedAt: string;
  readonly updatedBy: AuditActor;
}

export interface SetupSaveReceipt extends SetupDraftSnapshot {
  readonly expectedRevision: number;
  readonly preparedBudgetUpdateJson: string;
  readonly preparedBudgetStageId: string | null;
}

export interface SaveSetupDraftInput {
  readonly householdId: string;
  readonly draft: SetupDraftDto;
  /** Zero creates the draft. Every later write must name the previously read revision. */
  readonly expectedRevision: number;
  readonly actor: AuditActor;
  /** Optional caller-generated id, bounded and scoped to this household. */
  readonly requestId?: string;
  readonly preparedBudgetUpdate?: PreparedBudgetStageUpdate;
}

export interface SaveSetupDraftResult extends SetupDraftSnapshot {
  readonly replayed: boolean;
  readonly preparedBudgetReview: PreparedBudgetReview | null;
}

/** Immutable plan derived from exactly one completed setup revision. */
export interface HouseholdPlanSnapshot {
  readonly householdId: string;
  readonly setupRevision: number;
  readonly sourceDraft: SetupDraftDto;
  /** A point-in-time preview, never a claim that future balances remain current. */
  readonly payPeriodPreview: SetupPayPeriodPreviewDto;
  readonly completedAt: string;
  readonly completedBy: AuditActor;
}

export interface CompleteSetupInput {
  readonly householdId: string;
  readonly expectedRevision: number;
  readonly actor: AuditActor;
}

export interface CompleteSetupResult extends HouseholdPlanSnapshot {
  readonly replayed: boolean;
}

export interface StoredPaycheckReview {
  readonly householdId: string;
  readonly sourceId: string;
  /** Current inbox version required for a later explicit reconfiguration. */
  readonly inboxRevision: number;
  readonly planSetupRevision: number;
  readonly review: PaycheckReviewDto;
  readonly configuredAt: string;
  readonly configuredBy: AuditActor;
  readonly updatedAt: string;
  readonly updatedBy: AuditActor;
}

export interface StoredPaycheckReviewProposal {
  readonly householdId: string;
  readonly proposal: PayPeriodPlanProposalDto;
  readonly proposedAt: string;
  readonly proposedBy: AuditActor;
}

export interface CurrentPaycheckAllocation {
  /** Household totals across concurrent reviews; anchor review identity stays intact. */
  readonly aggregate?: HouseholdPaycheckAggregate;
  /** Confirmed bases from only the reviews represented by a usable household aggregate. */
  readonly budgetConfirmedBases?: readonly AllocationBase[];
  /** Reservation union used to project the same household budget window. */
  readonly budgetReservations?: readonly Readonly<{
    obligationId: string;
    dueOn: string;
    amount: MoneyDto;
    essential: boolean;
  }>[];
  readonly activity?: PayPeriodActivitySnapshot | null;
  readonly activityUnavailable?:
    | "overlapping-periods"
    | "mixed-currencies"
    | "corrected-attribution"
    | null;
  readonly updatedAt?: string;
  readonly review: PaycheckReviewDto;
  readonly proposal: PayPeriodPlanProposalDto;
  readonly savedAt: string;
  readonly savedBy: AuditActor;
  /**
   * A read-only projection of the latest budget against this confirmed
   * paycheck. It is deliberately separate from the stored proposal: changing
   * the budget must never rewrite a completed historical review.
   */
  readonly strategyProjection?: Readonly<{
    readonly status: "current" | "review-needed" | "unavailable";
    readonly strategyProposalRevision?: number;
    readonly preview: HouseholdStrategyPreview;
  }>;
}

export interface PaycheckAttribution {
  readonly householdId: string;
  readonly reviewId: string;
  readonly sourceId: string;
  readonly revision: number;
  readonly splits: readonly Omit<PayPeriodObligationAttribution, "sourceId">[];
  readonly updatedAt: string;
  readonly updatedBy: AuditActor;
}

export interface SavePaycheckAttributionInput {
  readonly householdId: string;
  readonly reviewId: string;
  readonly sourceId: string;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly splits: readonly Omit<PayPeriodObligationAttribution, "sourceId">[];
  readonly actor: AuditActor;
}

export interface ConfigurePaycheckReviewInput {
  readonly householdId: string;
  readonly sourceId: string;
  /** This mapping is deliberately supplied by a person; storage never guesses it. */
  readonly sourceIncomeId: string;
  /** Explicit gross amount observed for this confirmed paycheck, when supplied. */
  readonly confirmedGrossPay?: MoneyDto;
  readonly savingsAllocation: SetupValue<MoneyDto>;
  /** Must be the current immutable household plan revision. */
  readonly expectedPlanRevision: number;
  /** The pending inbox item starts at one and changes on each configuration. */
  readonly expectedInboxRevision: number;
  /** Null creates the source review; later edits name its currently observed revision. */
  readonly expectedReviewRevision: number | null;
  readonly actor: AuditActor;
  readonly requestId?: string;
}

export interface ConfigurePaycheckReviewResult extends StoredPaycheckReview {
  readonly replayed: boolean;
}

export interface CompletePaycheckReviewStorageInput {
  readonly householdId: string;
  readonly reviewId: string;
  readonly expectedPlanRevision: number;
  readonly expectedReviewRevision: number;
  readonly proposalId: string;
  readonly proposalVersion: number;
  readonly actor: AuditActor;
  readonly requestId?: string;
}

export interface CompletePaycheckReviewStorageResult {
  readonly review: StoredPaycheckReview;
  readonly proposal: StoredPaycheckReviewProposal;
  readonly replayed: boolean;
}

export interface RebasePaycheckReviewStrategyInput {
  readonly householdId: string;
  readonly reviewId: string;
  readonly expectedPlanRevision: number;
  readonly expectedReviewRevision: number;
  readonly expectedStrategyRevision: number;
  readonly proposalId: string;
  readonly proposalVersion: number;
  readonly savingsTreatment?: PaycheckSavingsTreatmentChoice;
  readonly actor: AuditActor;
  readonly requestId?: string;
}

export interface RebasePaycheckReviewStrategyResult {
  readonly review: StoredPaycheckReview;
  readonly proposal: StoredPaycheckReviewProposal;
  readonly replayed: boolean;
}

export class PaycheckReviewRevisionConflictError extends Error {
  readonly expectedRevision: number | null;
  readonly actualRevision: number | null;

  constructor(expectedRevision: number | null, actualRevision: number | null) {
    super(
      `Paycheck review revision conflict: expected ${expectedRevision ?? "none"}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "PaycheckReviewRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class PaycheckReviewPlanRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Paycheck review plan revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "PaycheckReviewPlanRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class PaycheckStrategyProposalConflictError extends Error {
  readonly reviewId: string;
  readonly strategyRevision: number;

  constructor(reviewId: string, strategyRevision: number) {
    super(
      `A strategy proposal already exists for paycheck review ${reviewId} at strategy revision ${strategyRevision}.`,
    );
    this.name = "PaycheckStrategyProposalConflictError";
    this.reviewId = reviewId;
    this.strategyRevision = strategyRevision;
  }
}

export class PaycheckReviewRequestConflictError extends Error {
  constructor() {
    super("Paycheck review request id was already used with a different payload or actor.");
    this.name = "PaycheckReviewRequestConflictError";
  }
}

export class PaycheckAttributionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaycheckAttributionError";
  }
}

export class PaycheckAttributionRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number;

  constructor(expectedRevision: number, actualRevision: number) {
    super(
      `Paycheck attribution revision conflict: expected ${expectedRevision}, found ${actualRevision}.`,
    );
    this.name = "PaycheckAttributionRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class PaycheckAttributionRequestConflictError extends Error {
  constructor() {
    super("Paycheck attribution request id was already used with a different payload or actor.");
    this.name = "PaycheckAttributionRequestConflictError";
  }
}

export interface StoredInvestmentLot {
  readonly lot: InvestmentLotDto;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
}

/** An immutable quote fact identified separately from the provider/source DTO. */
export interface InvestmentQuoteObservation {
  readonly id: string;
  readonly quote: InvestmentQuoteDto;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
}

export interface StoredSellRule {
  readonly rule: SellRuleDto;
  readonly revision: number;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
  readonly updatedAt: string;
  readonly updatedBy: AuditActor;
}

export interface InvestmentBook {
  readonly lots: readonly StoredInvestmentLot[];
  readonly quotes: readonly InvestmentQuoteObservation[];
  readonly rules: readonly StoredSellRule[];
}

export interface SaveInvestmentLotInput {
  readonly householdId: string;
  readonly lot: InvestmentLotDto;
  readonly actor: AuditActor;
  readonly requestId?: string;
}

export interface AppendInvestmentQuoteInput {
  readonly householdId: string;
  readonly id: string;
  readonly quote: InvestmentQuoteDto;
  readonly actor: AuditActor;
  readonly requestId?: string;
}

export interface SaveSellRuleInput {
  readonly householdId: string;
  readonly rule: SellRuleDto;
  /** Zero creates a rule; later writes name the prior immutable saved revision. */
  readonly expectedRevision: number;
  readonly actor: AuditActor;
  readonly requestId?: string;
}

export interface SaveInvestmentLotResult extends StoredInvestmentLot {
  readonly replayed: boolean;
}
export interface AppendInvestmentQuoteResult extends InvestmentQuoteObservation {
  readonly replayed: boolean;
}
export interface SaveSellRuleResult extends StoredSellRule {
  readonly replayed: boolean;
}

/** A durable, evidence-only decision. It cannot execute an order or mutate a lot. */
export interface StoredInvestmentDecision {
  readonly decision: InvestmentDecisionDto;
  readonly recordedBy: AuditActor;
}

export interface RecordInvestmentDecisionInput extends RecordInvestmentDecisionRequest {
  readonly actor: AuditActor;
  /** Server policy, never a public request field. */
  readonly maxQuoteAgeSeconds: number;
  /** Trusted server time source; injectable only for deterministic tests. */
  readonly clock?: () => string;
}

export interface RecordInvestmentDecisionResult extends StoredInvestmentDecision {
  readonly replayed: boolean;
}

/** Current immutable revision of the account-linked tax evidence overlay for a lot. */
export interface StoredTaxLotMetadata {
  readonly metadata: TaxLotMetadataDto;
  readonly revision: number;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
}

export interface SaveTaxLotMetadataInput extends SaveTaxLotMetadataRequest {
  readonly actor: AuditActor;
}

export interface SaveTaxLotMetadataResult extends StoredTaxLotMetadata {
  readonly replayed: boolean;
}

export interface StoredTaxAssumptions {
  readonly householdId: string;
  readonly assumptions: TaxAssumptionSetDto;
  readonly revision: number;
  readonly recordedAt: string;
  readonly recordedBy: AuditActor;
}

export interface SaveTaxAssumptionsInput extends SaveTaxAssumptionsRequest {
  readonly actor: AuditActor;
}

export interface SaveTaxAssumptionsResult extends StoredTaxAssumptions {
  readonly replayed: boolean;
}

/** Latest immutable statement revision for a household mortgage. */
export interface StoredMortgageStatement {
  readonly statement: MortgageStatementDto;
  readonly revision: number;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
}

export interface SaveMortgageStatementInput extends SaveMortgageStatementRequest {
  readonly actor: AuditActor;
}

export interface SaveMortgageStatementResult extends StoredMortgageStatement {
  readonly replayed: boolean;
}

/** Latest immutable terms evidence, pinned to one current statement revision. */
export interface StoredMortgageTerms {
  readonly terms: MortgageTermsDto;
  readonly revision: number;
  readonly createdAt: string;
  readonly createdBy: AuditActor;
}

export interface SaveMortgageTermsInput extends SaveMortgageTermsRequest {
  readonly actor: AuditActor;
}

export interface SaveMortgageTermsResult extends StoredMortgageTerms {
  readonly replayed: boolean;
}

export class InvestmentImmutableConflictError extends Error {
  constructor(kind: "lot" | "quote", id: string) {
    super(`Investment ${kind} ${id} already exists with a different immutable payload.`);
    this.name = "InvestmentImmutableConflictError";
  }
}

export class InvestmentRuleRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Investment rule revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "InvestmentRuleRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class InvestmentRequestConflictError extends Error {
  constructor() {
    super("Investment request id was already used with a different payload or actor.");
    this.name = "InvestmentRequestConflictError";
  }
}

/** The rule or newest server-eligible quote changed after the client rendered its evidence. */
export class InvestmentDecisionEvidenceConflictError extends Error {
  constructor(message = "Investment decision evidence is no longer current.") {
    super(message);
    this.name = "InvestmentDecisionEvidenceConflictError";
  }
}

export class TaxLotMetadataRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Tax-lot metadata revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "TaxLotMetadataRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class TaxAssumptionsRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;
  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Tax assumptions revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "TaxAssumptionsRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class TaxAssumptionsRequestConflictError extends Error {
  constructor() {
    super("Tax assumptions request id was already used with a different payload or actor.");
    this.name = "TaxAssumptionsRequestConflictError";
  }
}

export class TaxAssumptionsOverlapError extends Error {
  constructor() {
    super(
      "Approved tax assumptions overlap another approved policy for an account and asset tax profile.",
    );
    this.name = "TaxAssumptionsOverlapError";
  }
}

export class MortgageStatementRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Mortgage statement revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "MortgageStatementRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class MortgageStatementPlanRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Mortgage statement plan revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "MortgageStatementPlanRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class MortgageTermsRevisionConflictError extends Error {
  readonly expectedRevision: number;
  readonly actualRevision: number | null;
  constructor(expectedRevision: number, actualRevision: number | null) {
    super(
      `Mortgage terms revision conflict: expected ${expectedRevision}, found ${actualRevision ?? "none"}.`,
    );
    this.name = "MortgageTermsRevisionConflictError";
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

export class MortgageTermsRequestConflictError extends Error {
  constructor() {
    super("Mortgage terms request id was already used with a different payload or actor.");
    this.name = "MortgageTermsRequestConflictError";
  }
}

export class MortgageTermsStatementConflictError extends Error {
  constructor(message = "Mortgage terms must reference the current matching mortgage statement.") {
    super(message);
    this.name = "MortgageTermsStatementConflictError";
  }
}

export class MortgageStatementRequestConflictError extends Error {
  constructor() {
    super("Mortgage statement request id was already used with a different payload or actor.");
    this.name = "MortgageStatementRequestConflictError";
  }
}

/**
 * Import-stage canonical facts. Legacy `transactions` remain available for
 * migration compatibility but are intentionally not read by this flow.
 */
export type LedgerSourceObservation = CanonicalLedgerEntryDto;
export type LedgerReconciliationPair = LedgerPairDto;

/** A confirmed paycheck fact awaiting explicit income-source and savings input. */
export interface PendingPaycheckReviewInboxItem {
  readonly householdId: string;
  readonly sourceId: string;
  readonly accountId: string;
  readonly postedAt: string;
  readonly amount: MoneyValue;
  readonly classification: "paycheck";
  readonly postingStatus: "posted";
  /** Reserved for later explicit mapping/proposal updates. */
  readonly revision: 1;
  readonly createdAt: string;
}

export interface ImportLedgerInput extends ReconcileLedgerImportInput {
  readonly householdId: string;
  readonly actor: AuditActor;
  /** Optional caller key. Reuse requires the same canonical ordered payload. */
  readonly requestId?: string;
}

export interface LedgerImportResult extends LedgerReconciliationResult {
  readonly replayed: boolean;
}

export class LedgerImportRequestConflictError extends Error {
  constructor() {
    super("Ledger import request id was already used with a different payload or actor.");
    this.name = "LedgerImportRequestConflictError";
  }
}

export class SetupCompletionIncompleteError extends Error {
  readonly missing: readonly SetupMissingInput[];

  constructor(missing: readonly SetupMissingInput[]) {
    super("Setup cannot be completed until required inputs are supplied.");
    this.name = "SetupCompletionIncompleteError";
    this.missing = missing;
  }
}

export interface BootstrapMembershipInput {
  readonly householdId: string;
  readonly issuer: string;
  readonly subject: string;
  readonly role: HouseholdRole;
  readonly actor: AuditActor;
  readonly createdAt?: string;
}

/** Raised instead of silently overwriting a newer setup draft. */
export class SetupDraftRevisionConflictError extends Error {
  readonly householdId: string;
  readonly expectedRevision: number;
  readonly actualRevision: number | null;

  constructor(householdId: string, expectedRevision: number, actualRevision: number | null) {
    super(
      `Setup draft revision conflict for household ${householdId}: expected ${expectedRevision}, found ${actualRevision ?? 0}.`,
    );
    this.name = "SetupDraftRevisionConflictError";
    this.householdId = householdId;
    this.expectedRevision = expectedRevision;
    this.actualRevision = actualRevision;
  }
}

/** Async adapter consumed by service code while SQLite remains deliberately synchronous. */
export interface SetupDraftRepository {
  read(householdId: string): Promise<SetupDraftSnapshot | null>;
  save(input: SaveSetupDraftInput): Promise<SaveSetupDraftResult>;
}

export interface CreateHouseholdInput {
  readonly id: string;
  readonly name: string;
  readonly createdAt?: string;
}

export interface CreateAccountInput {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
  readonly currency: string;
  readonly externalId?: string;
  readonly createdAt?: string;
  /** Verified actor recorded with the immutable creation audit event. */
  readonly actor?: AuditActor;
}

export class AccountConflictError extends Error {
  constructor(accountId: string) {
    super(`Account ${accountId} already exists with a different immutable creation payload.`);
    this.name = "AccountConflictError";
  }
}

export interface ImportTransactionInput {
  readonly id?: string;
  readonly accountId: string;
  readonly externalId: string;
  readonly postedAt: string;
  readonly description: string;
  readonly amount: MoneyValue;
  readonly kind: string;
  readonly createdAt?: string;
}

export interface ImportTransactionsInput {
  readonly id?: string;
  readonly source: string;
  readonly idempotencyKey: string;
  readonly importedAt?: string;
  readonly transactions: readonly ImportTransactionInput[];
}

export interface ImportTransactionsResult {
  readonly batchId: string;
  readonly alreadyProcessed: boolean;
  readonly inserted: number;
  readonly duplicates: number;
}

export interface CreateReviewInput {
  readonly id: string;
  readonly kind: string;
  readonly status: string;
  readonly periodStart?: string;
  readonly periodEnd?: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
}

export interface HouseholdRepository {
  createAccount(input: CreateAccountInput): Account;
  getAccount(accountId: string): Account | undefined;
  importTransactions(input: ImportTransactionsInput): ImportTransactionsResult;
  listTransactions(): readonly LedgerTransaction[];
  createReview(input: CreateReviewInput): Review;
  listReviews(): readonly Review[];
  listAuditEvents(): readonly AuditEvent[];
}

export interface StorageDatabase {
  householdInvitations(): HouseholdInvitationStore;
  chargeCategories(): ChargeCategoryStore;
  chargeCategoryJobs(): ChargeCategoryJobStore;
  queryOne(sql: string, ...parameters: SQLInputValue[]): Record<string, unknown> | undefined;
  run(sql: string, ...parameters: SQLInputValue[]): number;

  advisoryOrderPlans(): AdvisoryOrderPlanStore;
  patchPlanning(): PatchPlanningStore;
  agentGrants(): AgentGrantStore;
  agentCredentials(): AgentCredentialStore;
  generatedSaleComparisons(): GeneratedSaleComparisonStore;
  mortgageAssetScenarios(): MortgageAssetScenarioStore;
  pushSubscriptions(crypto: PushCredentialCrypto): PushSubscriptionStore;
  pushDelivery(crypto: PushCredentialCrypto): PushDeliveryStore;
  monthEndReviews(): MonthEndReviewStore;
  providerMonthEndEvidence(): Pick<ProviderMonthEndEvidenceStore, "read">;
  goalPolicies(): Pick<
    GoalPolicyStore,
    "latestSnapshot" | "saveSnapshot" | "pendingReserveReview" | "stageReserve"
  > & {
    getMembership(
      input: Readonly<{ householdId: string; issuer: string; subject: string }>,
    ): HouseholdMembership | null;
    transaction<T>(work: () => T): T;
    insertAudit(
      householdId: string,
      action: string,
      entityType: string,
      entityId: string,
      createdAt?: string,
      actor?: AuditActor,
    ): void;
  };
  householdStrategy(): Pick<
    HouseholdStrategyStore,
    "latestSnapshot" | "snapshotAtRevision" | "saveSnapshot"
  > & {
    consumePreparedBudgetReview(
      input: Readonly<{
        householdId: string;
        preparedBudgetId: string;
        strategyRevision: number;
        requestId: string;
        actor: AuditActor & Readonly<{ role: "owner" }>;
      }>,
    ): void;
    getMembership(
      input: Readonly<{ householdId: string; issuer: string; subject: string }>,
    ): HouseholdMembership | null;
    transaction<T>(work: () => T): T;
    insertAudit(
      householdId: string,
      action: string,
      entityType: string,
      entityId: string,
      createdAt?: string,
      actor?: AuditActor,
    ): void;
  };
  reconcilePushReviews(
    crypto: PushCredentialCrypto,
    nowMs: number,
  ): { intents: number; devices: number; skipped: number };
  listPatchPlanningReviewRecipients(householdId: string): readonly Readonly<{
    identity: Readonly<{ issuer: string; subject: string }>;
    role: HouseholdRole;
    deviceIds: readonly string[];
  }>[];
  listPatchPlanningHouseholdIds(): readonly string[];
  isPushReviewCurrent(claim: PushDeliveryClaim, nowMs?: number): boolean;
  reconcileInvestmentReviews(nowMs: number): number;
  commitProviderLedgerImport(
    input: Omit<ProviderLedgerImportInput, "actor">,
    auditActor: AuditActor,
  ): ProviderLedgerImportResult;
  listStagedTransactions(input: ProviderStagedTransactionsInput): ProviderStagedTransactionsPage;
  listStaged(householdId: string, localConnectionId: string): ProviderStagedStatus;
  getProviderAccountBalances(
    householdId: string,
    options?: ProviderAccountBalancesOptions,
  ): ProviderAccountBalancesProjection;
  getProviderDataHealth(householdId: string, nowMs?: number): ProviderDataHealth;
  providerAccountMappings(auditActor: AuditActor): Pick<
    ProviderAccountMappingStore,
    "getCurrent" | "listRevisions" | "getRequest"
  > & {
    saveMapping(
      input: Omit<ProviderAccountMappingInput, "actor">,
    ): SaveProviderAccountMappingResult;
  };
  robinhoodReports(): RobinhoodReportsStore;
  robinhoodActivations(): RobinhoodActivationStore;
  investmentMarketMappings(): InvestmentMarketMappingStore;
  commitInvestmentMarketQuote(input: {
    householdId: string;
    assetId: string;
    mappingRevision: number;
    sourceId: string;
    quote: InvestmentQuoteDto;
    receivedAt: string;
  }): { id: string; replayed: boolean } | null;
  durableDispatch(): DurableDispatchStore;
  providerSync(): ProviderSyncStore;
  commitProviderSync(
    input: CommitProviderSyncInput,
    auditActor: AuditActor,
  ): CommitProviderSyncResult;
  providerConnections(auditActor: AuditActor): ProviderConnectionRepository;
  readonly path: string;
  createHousehold(input: CreateHouseholdInput): Household;
  getHousehold(householdId: string): Household | undefined;
  getHouseholdChangeVersion(householdId: string): string;
  forHousehold(householdId: string): HouseholdRepository;
  bootstrapMembership(input: BootstrapMembershipInput): HouseholdMembership;
  getMembership(
    input: Readonly<{ householdId: string; issuer: string; subject: string }>,
  ): HouseholdMembership | null;
  getSetupDraft(householdId: string): SetupDraftSnapshot | null;
  getPreparedBudgetReview(householdId: string): PreparedBudgetReview | null;
  getPreparedBudgetReviewById(householdId: string, id: string): PreparedBudgetReview | null;
  discardPreparedBudgetReview(
    input: Readonly<{
      householdId: string;
      expectedStageId: string;
      requestId: string;
      actor: AuditActor;
    }>,
  ): boolean;
  getSetupSaveReceipt(householdId: string, requestId: string): SetupSaveReceipt | null;
  saveSetupDraft(input: SaveSetupDraftInput): SaveSetupDraftResult;
  getHouseholdPlan(householdId: string): HouseholdPlanSnapshot | null;
  latestHouseholdStrategy(householdId: string): HouseholdStrategy | null;
  completeSetup(input: CompleteSetupInput): CompleteSetupResult;
  listAccounts(householdId: string): readonly Account[];
  listLedgerSources(householdId: string): readonly LedgerSourceObservation[];
  listLedgerPairs(householdId: string): readonly LedgerReconciliationPair[];
  listPendingPaycheckReviewInbox(householdId: string): readonly PendingPaycheckReviewInboxItem[];
  getPaycheckReview(householdId: string, reviewId: string): StoredPaycheckReview | null;
  listPaycheckReviews(householdId: string): readonly StoredPaycheckReview[];
  listEffectiveCompletedPaycheckBases(householdId: string): readonly AllocationBase[];
  listUnfinishedPaycheckReviews(householdId: string): readonly StoredPaycheckReview[];
  listPaycheckReviewProposals(householdId: string): readonly StoredPaycheckReviewProposal[];
  getCurrentPaycheckAllocation(
    householdId: string,
    setupRevision: number,
    asOfOn: string,
  ): CurrentPaycheckAllocation | null;
  listPaycheckAttributions(householdId: string, reviewId: string): readonly PaycheckAttribution[];
  savePaycheckAttribution(input: SavePaycheckAttributionInput): PaycheckAttribution;
  getPaycheckActivity(householdId: string, reviewId: string): PayPeriodActivitySnapshot;
  configurePaycheckReview(input: ConfigurePaycheckReviewInput): ConfigurePaycheckReviewResult;
  completePaycheckReview(
    input: CompletePaycheckReviewStorageInput,
  ): CompletePaycheckReviewStorageResult;
  rebasePaycheckReviewStrategy(
    input: RebasePaycheckReviewStrategyInput,
  ): RebasePaycheckReviewStrategyResult;
  getInvestmentBook(householdId: string): InvestmentBook;
  getPendingInvestmentRuleReview(householdId: string): Readonly<{
    id: string;
    candidates: readonly import("../domain/src/prepared-investment-rule-candidates.ts").PreparedInvestmentRuleCandidate[];
  }> | null;
  stageInvestmentRuleReview(
    input: PreparedInvestmentRuleReviewInput,
  ): PreparedInvestmentRuleReviewResult;
  getOriginalInvestmentLots(householdId: string): readonly StoredInvestmentLot[];
  saveInvestmentLot(input: SaveInvestmentLotInput): SaveInvestmentLotResult;
  appendInvestmentQuote(input: AppendInvestmentQuoteInput): AppendInvestmentQuoteResult;
  saveSellRule(input: SaveSellRuleInput): SaveSellRuleResult;
  listInvestmentDecisions(householdId: string): readonly StoredInvestmentDecision[];
  recordInvestmentDecision(input: RecordInvestmentDecisionInput): RecordInvestmentDecisionResult;
  listTaxLotMetadata(householdId: string): readonly StoredTaxLotMetadata[];
  saveTaxLotMetadata(input: SaveTaxLotMetadataInput): SaveTaxLotMetadataResult;
  listTaxAssumptions(householdId: string): readonly StoredTaxAssumptions[];
  listTaxAssumptionRevisions(householdId: string, id: string): readonly StoredTaxAssumptions[];
  saveTaxAssumptions(input: SaveTaxAssumptionsInput): SaveTaxAssumptionsResult;
  listMortgageStatements(householdId: string): readonly StoredMortgageStatement[];
  saveMortgageStatement(input: SaveMortgageStatementInput): SaveMortgageStatementResult;
  listCreditCardStatements(householdId: string): readonly StoredCreditCardStatement[];
  saveCreditCardStatement(input: SaveCreditCardStatementInput): SaveCreditCardStatementResult;
  listMortgageTerms(householdId: string): readonly StoredMortgageTerms[];
  saveMortgageTerms(input: SaveMortgageTermsInput): SaveMortgageTermsResult;
  importLedger(input: ImportLedgerInput): LedgerImportResult;
  transaction<T>(work: () => T): T;
  migrationVersions(): readonly number[];
  close(): void;
}

export {
  PreparedBudgetReviewConflictError,
  type PreparedBudgetStageUpdate,
} from "./prepared-budget-reviews.ts";

function confirmedBudgetBases(reviews: readonly PaycheckReviewDto[]): readonly AllocationBase[] {
  const grouped = new Map<
    string,
    {
      incomeSourceId: string;
      on: string;
      netCurrency: string;
      netMinor: bigint;
      grossCurrency: string | null;
      grossMinor: bigint;
      allGrossConfirmed: boolean;
    }
  >();
  for (const review of reviews) {
    const { sourceIncomeId, confirmedOn } = review.deposit;
    const key = `${sourceIncomeId}:${confirmedOn}`;
    let entry = grouped.get(key);
    if (entry === undefined) {
      entry = {
        incomeSourceId: sourceIncomeId,
        on: confirmedOn,
        netCurrency: review.actualIncome.currency,
        netMinor: 0n,
        grossCurrency: review.confirmedGrossPay?.currency ?? null,
        grossMinor: 0n,
        allGrossConfirmed: review.confirmedGrossPay !== undefined,
      };
      grouped.set(key, entry);
    }
    if (entry.netCurrency !== review.actualIncome.currency) entry.netCurrency = "";
    else entry.netMinor += BigInt(review.actualIncome.minor);
    if (review.confirmedGrossPay === undefined) {
      entry.allGrossConfirmed = false;
    } else if (entry.grossCurrency === null) {
      entry.grossCurrency = review.confirmedGrossPay.currency;
      entry.grossMinor = BigInt(review.confirmedGrossPay.minor);
    } else if (entry.grossCurrency !== review.confirmedGrossPay.currency) {
      entry.grossCurrency = "";
    } else {
      entry.grossMinor += BigInt(review.confirmedGrossPay.minor);
    }
  }
  return [...grouped.values()]
    .flatMap((entry): AllocationBase[] => {
      if (entry.netCurrency === "") return [];
      const bases: AllocationBase[] = [
        {
          incomeSourceId: entry.incomeSourceId,
          on: entry.on,
          basis: "confirmed-net-pay",
          amount: { currency: entry.netCurrency, minor: String(entry.netMinor) },
        },
      ];
      if (entry.allGrossConfirmed && entry.grossCurrency && entry.grossCurrency !== "")
        bases.push({
          incomeSourceId: entry.incomeSourceId,
          on: entry.on,
          basis: "gross-pay",
          amount: { currency: entry.grossCurrency, minor: String(entry.grossMinor) },
        });
      return bases;
    })
    .sort(
      (left, right) =>
        left.incomeSourceId.localeCompare(right.incomeSourceId) ||
        left.on.localeCompare(right.on) ||
        left.basis.localeCompare(right.basis),
    );
}

/** Provides the promise-shaped repository boundary expected by server handlers. */
export function createSetupDraftRepository(storage: StorageDatabase): SetupDraftRepository {
  return {
    async read(householdId) {
      return storage.getSetupDraft(householdId);
    },
    async save(input) {
      return storage.saveSetupDraft(input);
    },
  };
}

/**
 * Opens an explicit, file-backed household ledger. The directory is created with
 * owner-only permissions when absent; no sample data is written.
 */
export function openStorage(options: StorageOptions): StorageDatabase {
  const path = assertStoragePath(options.path);
  const parentDirectory = dirname(path);
  mkdirSync(parentDirectory, { recursive: true, mode: 0o700 });
  const wasPresent = existsSync(path);
  const database = new DatabaseSync(path, {
    enableForeignKeyConstraints: true,
    timeout: validateTimeout(options.busyTimeoutMs),
    defensive: true,
  });

  try {
    database.exec("PRAGMA journal_mode = WAL");
    database.exec("PRAGMA foreign_keys = ON");
    runMigrations(database);
    if (!wasPresent) {
      chmodSync(path, 0o600);
    }
    return new SqliteStorage(path, database);
  } catch (error) {
    database.close();
    throw error;
  }
}

/** Throws unless a value is safe to persist as exact base-10 minor units. */
export function assertCanonicalMinor(value: string): string {
  if (typeof value !== "string" || !CANONICAL_MINOR.test(value)) {
    throw new TypeError("Money minor units must be a canonical base-10 integer string.");
  }
  return value;
}

class SqliteStorage implements StorageDatabase {
  readonly path: string;
  private readonly database: DatabaseSync;

  constructor(path: string, database: DatabaseSync) {
    this.path = path;
    this.database = database;
  }

  advisoryOrderPlans(): AdvisoryOrderPlanStore {
    return new AdvisoryOrderPlanStore(this.database, {
      transaction: <T>(work: () => T): T => this.transaction(work),
      audit: (householdId, action, entityId, createdAt, auditActor) =>
        this.insertAudit(
          householdId,
          action,
          "advisory_order_plan",
          entityId,
          createdAt,
          auditActor,
        ),
    });
  }

  getPendingInvestmentRuleReview(householdId: string) {
    return new PreparedInvestmentRuleReviewStore(this.database).getPending(householdId);
  }

  stageInvestmentRuleReview(
    input: PreparedInvestmentRuleReviewInput,
  ): PreparedInvestmentRuleReviewResult {
    return this.transaction(() => {
      const membership = this.getMembership({
        householdId: input.householdId,
        issuer: input.actor.issuer,
        subject: input.actor.subject,
      });
      if (!membership || membership.role !== "owner")
        throw new PreparedInvestmentRuleReviewForbiddenError(
          "Only a household owner can prepare investment rule reviews.",
        );
      const result = new PreparedInvestmentRuleReviewStore(this.database).stage(input);
      if (!result.replayed) {
        this.insertAudit(
          input.householdId,
          input.candidates === null
            ? "investment.rule-review.discarded"
            : "investment.rule-review.staged",
          "investment_rule_review",
          result.pending?.id ?? "discarded",
          input.createdAt,
          { issuer: input.actor.issuer, subject: input.actor.subject },
        );
      }
      return result;
    });
  }

  pushSubscriptions(crypto: PushCredentialCrypto): PushSubscriptionStore {
    return new PushSubscriptionStore(this.database, crypto);
  }
  pushDelivery(crypto: PushCredentialCrypto): PushDeliveryStore {
    return new PushDeliveryStore(this.database, crypto);
  }
  agentGrants(): AgentGrantStore {
    return new AgentGrantStore(this.database, {
      transaction: <T>(work: () => T): T => this.transaction(work),
      audit: (householdId, action, entityType, entityId, createdAt, actor) =>
        this.insertAudit(householdId, action, entityType, entityId, createdAt, actor),
    });
  }
  patchPlanning(): PatchPlanningStore {
    return new PatchPlanningStore(this.database, {
      transaction: <T>(work: () => T): T => this.transaction(work),
      audit: (householdId, action, entityType, entityId, createdAt, actor) =>
        this.insertAudit(householdId, action, entityType, entityId, createdAt, actor),
    });
  }
  agentCredentials(): AgentCredentialStore {
    return new AgentCredentialStore(this.database, {
      transaction: <T>(work: () => T): T => this.transaction(work),
      audit: (householdId, action, entityType, entityId, createdAt, actor) =>
        this.insertAudit(householdId, action, entityType, entityId, createdAt, actor),
    });
  }
  monthEndReviews(): MonthEndReviewStore {
    return new MonthEndReviewStore(this.database);
  }
  providerMonthEndEvidence(): Pick<ProviderMonthEndEvidenceStore, "read"> {
    return new ProviderMonthEndEvidenceStore(this.database);
  }
  goalPolicies() {
    const store = new GoalPolicyStore(this.database);
    return {
      latestSnapshot: store.latestSnapshot.bind(store),
      saveSnapshot: store.saveSnapshot.bind(store),
      pendingReserveReview: store.pendingReserveReview.bind(store),
      stageReserve: store.stageReserve.bind(store),
      getMembership: (
        input: Readonly<{
          householdId: string;
          issuer: string;
          subject: string;
        }>,
      ) => this.getMembership(input),
      transaction: <T>(work: () => T): T => this.transaction(work),
      insertAudit: (
        householdId: string,
        action: string,
        entityType: string,
        entityId: string,
        createdAt?: string,
        actor?: AuditActor,
      ): void => this.insertAudit(householdId, action, entityType, entityId, createdAt, actor),
    };
  }
  householdStrategy() {
    const store = new HouseholdStrategyStore(this.database);
    return {
      latestSnapshot: store.latestSnapshot.bind(store),
      snapshotAtRevision: store.snapshotAtRevision.bind(store),
      saveSnapshot: store.saveSnapshot.bind(store),
      consumePreparedBudgetReview: (
        input: Readonly<{
          householdId: string;
          preparedBudgetId: string;
          strategyRevision: number;
          requestId: string;
          actor: AuditActor & Readonly<{ role: "owner" }>;
        }>,
      ) =>
        this.transaction(() => {
          store.consumePreparedBudgetReview(input);
          this.insertAudit(
            input.householdId,
            "prepared-budget-review.applied",
            "prepared_budget_review",
            input.preparedBudgetId,
            undefined,
            input.actor,
          );
        }),
      getMembership: (
        input: Readonly<{
          householdId: string;
          issuer: string;
          subject: string;
        }>,
      ) => this.getMembership(input),
      transaction: <T>(work: () => T): T => this.transaction(work),
      insertAudit: (
        householdId: string,
        action: string,
        entityType: string,
        entityId: string,
        createdAt?: string,
        actor?: AuditActor,
      ): void => this.insertAudit(householdId, action, entityType, entityId, createdAt, actor),
    };
  }
  generatedSaleComparisons() {
    const store = new GeneratedSaleComparisonStore(this.database, {
      transaction: <T>(work: () => T): T => this.transaction(work),
      assertCurrentEvidence: (input, evidence) => {
        const book = this.getInvestmentBook(input.householdId);
        const lot = book.lots.find((entry) => entry.lot.id === input.lotId);
        const explicitQuantity = input.ruleId === null;
        const rule = explicitQuantity
          ? undefined
          : book.rules.find((entry) => entry.rule.id === input.ruleId);
        const ruleIsCurrent = explicitQuantity
          ? evidence.rule === null
          : rule !== undefined &&
            evidence.rule !== null &&
            rule.revision === input.expectedRuleRevision &&
            rule.rule.lotId === input.lotId &&
            isDeepStrictEqual(rule.rule, evidence.rule);
        const quote = selectNewestEligibleInvestmentQuote(
          book.quotes.filter((entry) => entry.quote.assetId === evidence.lot.assetId),
          new Date().toISOString(),
        );
        const metadata = this.listTaxLotMetadata(input.householdId).find(
          (entry) => entry.metadata.lotId === input.lotId,
        );
        const tax = this.listTaxAssumptions(input.householdId).find(
          (entry) => entry.assumptions.id === evidence.tax.id,
        );
        const goal = this.goalPolicies().latestSnapshot(input.householdId);
        const savedCoverage = evidence.savedMortgageCoverage;
        const strategy = savedCoverage
          ? this.householdStrategy().latestSnapshot(input.householdId)
          : null;
        const mortgage =
          savedCoverage?.policy === null || !savedCoverage?.policy
            ? null
            : (this.listMortgageStatements(input.householdId).find(
                (entry) => entry.statement.id === savedCoverage.policy!.mortgageId,
              ) ?? null);
        const savedCoverageSourcesCurrent =
          savedCoverage === undefined ||
          savedCoverage.entries.every((entry) => {
            const source = entry.provenance;
            if (!source) return true;
            const selectedLot = book.lots.find((candidate) => candidate.lot.id === entry.lotId);
            const selectedQuote = book.quotes.find((candidate) => candidate.id === source.quoteId);
            const selectedMetadata = this.listTaxLotMetadata(input.householdId).find(
              (candidate) => candidate.metadata.lotId === entry.lotId,
            );
            const selectedTax = this.listTaxAssumptions(input.householdId).find(
              (candidate) => candidate.assumptions.id === source.taxAssumptionsId,
            );
            const selectedRule = source.ruleId
              ? book.rules.find((candidate) => candidate.rule.id === source.ruleId)
              : null;
            if (
              !selectedLot ||
              !selectedQuote ||
              !selectedMetadata ||
              !selectedTax ||
              selectedMetadata.revision !== source.metadataRevision ||
              selectedTax.revision !== source.taxAssumptionsRevision ||
              selectedQuote.quote.observedAt !== source.quoteObservedAt ||
              (source.ruleId !== null &&
                (!selectedRule ||
                  selectedRule.revision !== source.ruleRevision ||
                  selectedRule.rule.lotId !== entry.lotId))
            )
              return false;
            try {
              if (!savedCoverage.evaluatedAt) return false;
              const latest = selectNewestEligibleInvestmentQuote(
                book.quotes.filter(
                  (candidate) => candidate.quote.assetId === selectedLot.lot.assetId,
                ),
                savedCoverage.evaluatedAt,
              );
              return latest?.id === source.quoteId;
            } catch {
              return false;
            }
          });
        let explicitQuantityValid = true;
        if (explicitQuantity) {
          if (evidence.rule !== null || !input.saleQuantity || !lot || !metadata) {
            explicitQuantityValid = false;
          } else {
            try {
              calculateLotSaleEconomics({
                lotId: lot.lot.id,
                lotQuantity: lot.lot.quantity,
                saleQuantity: input.saleQuantity,
                basis: metadata.metadata.adjustedCostBasis,
                unitPrice: evidence.quote.unitPrice,
                fees: input.fees,
              });
            } catch {
              explicitQuantityValid = false;
            }
          }
        }
        if (
          !lot ||
          (!explicitQuantity && !rule) ||
          !quote ||
          !metadata ||
          !tax ||
          quote.id !== input.quoteId ||
          !ruleIsCurrent ||
          metadata.revision !== evidence.metadataRevision ||
          tax.revision !== evidence.assumptionsRevision ||
          !isDeepStrictEqual(lot.lot, evidence.lot) ||
          (explicitQuantity && !explicitQuantityValid) ||
          !isDeepStrictEqual(quote.quote, evidence.quote) ||
          !isDeepStrictEqual(metadata.metadata, evidence.taxLotMetadata) ||
          !isDeepStrictEqual(tax.assumptions, evidence.tax) ||
          !isDeepStrictEqual(goal, evidence.goal) ||
          (savedCoverage !== undefined &&
            ((strategy?.revision ?? null) !== savedCoverage.strategyRevision ||
              !isDeepStrictEqual(strategy?.investmentCoverage ?? null, savedCoverage.policy) ||
              (goal?.revision ?? null) !== savedCoverage.goalRevision ||
              (savedCoverage.mortgage === null
                ? mortgage !== null
                : !mortgage ||
                  mortgage.revision !== savedCoverage.mortgage.revision ||
                  mortgage.statement.asOfOn !== savedCoverage.mortgage.asOfOn ||
                  !isDeepStrictEqual(
                    mortgage.statement.principal,
                    savedCoverage.mortgage.principal,
                  )) ||
              !savedCoverageSourcesCurrent))
        )
          throw new GeneratedComparisonEvidenceConflictError();
      },
      audit: (comparison, recordedActor) =>
        this.insertAudit(
          comparison.householdId,
          "investment.comparison-generated",
          "investment_generated_comparison",
          comparison.id,
          comparison.recordedAt,
          actor(recordedActor, "Generated comparison actor"),
        ),
    });
    return store;
  }
  mortgageAssetScenarios(): MortgageAssetScenarioStore {
    const database = this.database as unknown as MortgageAssetScenarioStoreDatabase;
    return new MortgageAssetScenarioStore(database, {
      transaction: <T>(work: () => T): T => this.transaction(work),
      timestamp: () => timestamp(),
      audit: (householdId, action, entityType, entityId, createdAt, actor) =>
        this.insertAudit(householdId, action, entityType, entityId, createdAt, actor),
    });
  }
  private pendingMonthEnd(householdId: string, nowMs: number): string | null {
    const zone = this.getHouseholdPlan(householdId)?.sourceDraft.householdTimeZone;
    const month = completedMonthInTimeZone(
      zone?.status === "known" ? zone.value : null,
      new Date(nowMs),
    );
    return month && !this.monthEndReviews().latest(householdId, month) ? month : null;
  }
  private reconcileHouseholdInvestmentReviews(householdId: string, nowMs: number) {
    return this.transaction(() => {
      const signals = new InvestmentReviewSignalStore(this.database);
      const book = this.getInvestmentBook(householdId);
      const allRules = this.queryAll(
        `SELECT rule_json, revision, created_at, created_by_issuer, created_by_subject,
                updated_at, updated_by_issuer, updated_by_subject
         FROM investment_rules WHERE household_id = ? ORDER BY updated_at DESC, id`,
        householdId,
      ).map(investmentRuleFromRow);
      const decisions = this.listInvestmentDecisions(householdId);
      const activeLots = new Map(book.lots.map((item) => [item.lot.id, item.lot] as const));
      const evaluatedAt = new Date(nowMs).toISOString();
      for (const stored of allRules) {
        const lot = activeLots.get(stored.rule.lotId);
        if (!lot) {
          signals.reconcile({
            householdId,
            ruleId: stored.rule.id,
            ruleRevision: stored.revision,
            lotId: stored.rule.lotId,
            quoteId: null,
            status: "unavailable",
            evaluatedAt,
            acknowledged: false,
          });
          continue;
        }
        const quote = selectNewestEligibleInvestmentQuote(
          book.quotes.filter((item) => item.quote.assetId === lot.assetId),
          evaluatedAt,
        );
        const evaluation = evaluateSellRule({
          rule: stored.rule,
          lot,
          quote: quote?.quote,
          evaluatedAt,
          maxAgeSeconds: DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS,
        });
        const acknowledged = decisions.some(
          ({ decision }) =>
            decision.ruleId === stored.rule.id &&
            decision.ruleRevision === stored.revision &&
            decision.quoteId === quote?.id &&
            Date.parse(decision.recordedAt) <= nowMs,
        );
        signals.reconcile({
          householdId,
          ruleId: stored.rule.id,
          ruleRevision: stored.revision,
          lotId: lot.id,
          quoteId: quote?.id ?? null,
          status: evaluation.status,
          evaluatedAt,
          acknowledged,
        });
      }
      return signals.listPending(householdId);
    });
  }
  reconcileInvestmentReviews(nowMs: number) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new TypeError("Invalid review time.");
    if (this.durableDispatch().blockedUntil() > nowMs) return 0;
    let pending = 0;
    for (const row of this.database.prepare("SELECT id FROM households ORDER BY id").all()) {
      if (typeof row.id !== "string") throw new Error("Invalid household identity.");
      pending += this.reconcileHouseholdInvestmentReviews(row.id, nowMs).length;
    }
    return pending;
  }
  reconcilePushReviews(crypto: PushCredentialCrypto, nowMs: number) {
    const delivery = this.pushDelivery(crypto);
    const reconciler = new PushReviewNotificationReconciler(delivery);
    const totals = { intents: 0, devices: 0, skipped: 0 };
    const households = this.database.prepare("SELECT id FROM households ORDER BY id").all() as {
      id: string;
    }[];
    for (const { id: householdId } of households) {
      const recipients = this.database
        .prepare(
          "SELECT s.actor_issuer,s.actor_subject,s.device_id FROM push_subscriptions s INNER JOIN household_memberships m ON m.household_id=s.household_id AND m.issuer=s.actor_issuer AND m.subject=s.actor_subject WHERE s.household_id=? AND s.enabled=1 ORDER BY s.actor_issuer,s.actor_subject,s.device_id",
        )
        .all(householdId) as {
        actor_issuer: string;
        actor_subject: string;
        device_id: string;
      }[];
      const grouped = new Map<
        string,
        { actor: { issuer: string; subject: string }; deviceIds: string[] }
      >();
      for (const row of recipients) {
        const key = `${row.actor_issuer}\0${row.actor_subject}`;
        const current = grouped.get(key) ?? {
          actor: { issuer: row.actor_issuer, subject: row.actor_subject },
          deviceIds: [],
        };
        current.deviceIds.push(row.device_id);
        grouped.set(key, current);
      }
      const result = reconciler.reconcile({
        householdId,
        pendingReviews: this.listPendingPaycheckReviewInbox(householdId),
        pendingMonthEnd: this.pendingMonthEnd(householdId, nowMs),
        pendingInvestments: this.reconcileHouseholdInvestmentReviews(householdId, nowMs),
        recipients: [...grouped.values()],
        nowMs,
      });
      totals.intents += result.intents;
      totals.devices += result.devices;
      totals.skipped += result.skipped;
    }
    return totals;
  }
  listPatchPlanningReviewRecipients(householdId: string) {
    const household = required(householdId, "Household id");
    const rows = this.database
      .prepare(`
      SELECT m.issuer,m.subject,m.role,s.device_id
      FROM household_memberships m
      LEFT JOIN push_subscriptions s
        ON s.household_id=m.household_id AND s.actor_issuer=m.issuer AND s.actor_subject=m.subject AND s.enabled=1
      WHERE m.household_id=?
      ORDER BY m.issuer,m.subject,s.device_id
    `)
      .all(household) as {
      issuer: string;
      subject: string;
      role: HouseholdRole;
      device_id: string | null;
    }[];
    const recipients = new Map<
      string,
      { identity: { issuer: string; subject: string }; role: HouseholdRole; deviceIds: string[] }
    >();
    for (const row of rows) {
      const key = `${row.issuer}\0${row.subject}`;
      const current = recipients.get(key) ?? {
        identity: { issuer: row.issuer, subject: row.subject },
        role: householdRole(row.role),
        deviceIds: [],
      };
      if (row.device_id !== null) current.deviceIds.push(row.device_id);
      recipients.set(key, current);
    }
    return [...recipients.values()];
  }
  listPatchPlanningHouseholdIds() {
    return (
      this.database
        .prepare(
          "SELECT DISTINCT household_id FROM patch_planning_proposals WHERE status='pending' ORDER BY household_id",
        )
        .all() as { household_id: string }[]
    ).map((row) => row.household_id);
  }
  isPushReviewCurrent(claim: PushDeliveryClaim, nowMs = Date.now()): boolean {
    if (claim.notificationId.startsWith("investment-review:")) {
      if (this.durableDispatch().blockedUntil() > nowMs) return false;
      let url: URL;
      try {
        url = new URL(claim.path, "https://yacht-club.invalid");
      } catch {
        return false;
      }
      if (
        url.origin !== "https://yacht-club.invalid" ||
        url.pathname !== "/investments" ||
        url.hash ||
        [...url.searchParams.keys()].sort().join(",") !== "lot,rule,signal"
      )
        return false;
      const signal = this.reconcileHouseholdInvestmentReviews(claim.householdId, nowMs).find(
        (item) =>
          item.ruleId === url.searchParams.get("rule") &&
          item.lotId === url.searchParams.get("lot") &&
          String(item.episode) === url.searchParams.get("signal"),
      );
      if (
        !signal ||
        pushInvestmentNotificationId(
          claim.householdId,
          signal.ruleId,
          signal.ruleRevision,
          signal.episode,
          claim.recipient,
          claim.deviceId,
        ) !== claim.notificationId
      )
        return false;
      const device = this.database
        .prepare(
          "SELECT enabled,actor_issuer,actor_subject FROM push_subscriptions WHERE household_id=? AND device_id=?",
        )
        .get(claim.householdId, claim.deviceId);
      return (
        !!device &&
        device.enabled === 1 &&
        device.actor_issuer === claim.recipient.issuer &&
        device.actor_subject === claim.recipient.subject
      );
    }
    const monthly = claim.notificationId.startsWith("month-end-review:");
    if (!monthly && !claim.notificationId.startsWith("paycheck-review:")) return true;
    let url: URL;
    try {
      url = new URL(claim.path, "https://yacht-club.invalid");
    } catch {
      return false;
    }
    if (
      url.origin !== "https://yacht-club.invalid" ||
      url.pathname !== (monthly ? "/month-end-reviews" : "/paycheck-reviews")
    )
      return false;
    const key = monthly ? "month" : "source";
    const sourceId = url.searchParams.get(key);
    if (!sourceId || url.searchParams.getAll(key).length !== 1) return false;
    if (monthly && !/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(sourceId)) return false;
    const expected = (monthly ? pushMonthEndNotificationId : pushReviewNotificationId)(
      claim.householdId,
      sourceId,
      claim.recipient,
      claim.deviceId,
    );
    if (expected !== claim.notificationId) return false;
    const pending = monthly
      ? this.pendingMonthEnd(claim.householdId, nowMs) === sourceId
      : this.listPendingPaycheckReviewInbox(claim.householdId).some(
          (review) => review.sourceId === sourceId,
        );
    if (!pending) return false;
    const device = this.database
      .prepare(
        "SELECT enabled,actor_issuer,actor_subject FROM push_subscriptions WHERE household_id=? AND device_id=?",
      )
      .get(claim.householdId, claim.deviceId) as
      | { enabled: number; actor_issuer: string; actor_subject: string }
      | undefined;
    return (
      !!device &&
      device.enabled === 1 &&
      device.actor_issuer === claim.recipient.issuer &&
      device.actor_subject === claim.recipient.subject
    );
  }

  listStagedTransactions(input: ProviderStagedTransactionsInput): ProviderStagedTransactionsPage {
    return new ProviderStagedTransactionsStore(this.database).list(input);
  }

  commitProviderLedgerImport(
    input: Omit<ProviderLedgerImportInput, "actor">,
    auditActor: AuditActor,
  ): ProviderLedgerImportResult {
    const verifiedActor = actor(auditActor, "Provider ledger import actor");
    return this.transaction(() =>
      new ProviderLedgerImportStore(this.database, (ledger) => this.importLedger(ledger)).commit({
        ...input,
        actor: verifiedActor,
      }),
    );
  }

  listStaged(householdId: string, localConnectionId: string): ProviderStagedStatus {
    return new ProviderStagedStatusStore(this.database).read(householdId, localConnectionId);
  }

  getProviderAccountBalances(
    householdId: string,
    options?: ProviderAccountBalancesOptions,
  ): ProviderAccountBalancesProjection {
    return new ProviderAccountBalancesStore(this.database).read(householdId, options);
  }

  getProviderDataHealth(householdId: string, nowMs?: number): ProviderDataHealth {
    return new ProviderDataHealthStore(this.database).read(householdId, nowMs);
  }

  commitInvestmentMarketQuote(input: {
    householdId: string;
    assetId: string;
    mappingRevision: number;
    sourceId: string;
    quote: InvestmentQuoteDto;
    receivedAt: string;
  }) {
    return this.transaction(() => {
      if (this.durableDispatch().blockedUntil() > Date.now()) return null;
      const mapping = this.investmentMarketMappings().get(input.householdId, input.assetId);
      if (
        !mapping?.enabled ||
        mapping.revision !== input.mappingRevision ||
        mapping.sourceId !== input.sourceId
      )
        return null;
      assertInvestmentQuote(input.quote, input.assetId, mapping.currency);
      const received = Date.parse(input.receivedAt);
      if (
        !Number.isSafeInteger(received) ||
        received > Date.now() ||
        Date.parse(input.quote.observedAt) > received
      )
        throw new TypeError("Invalid market observation time.");
      const id = `market-${createHash("sha256")
        .update(
          JSON.stringify([
            input.householdId,
            input.assetId,
            input.mappingRevision,
            input.sourceId,
            input.quote,
          ]),
        )
        .digest("hex")}`;
      const result = this.appendInvestmentQuote({
        householdId: input.householdId,
        id,
        quote: input.quote,
        requestId: id,
        actor: { issuer: "yacht-club:market-collector", subject: "observations" },
      });
      this.run(
        `INSERT INTO investment_market_quote_receipts
        (household_id,quote_id,asset_id,mapping_revision,source_id,received_at)
        VALUES (?,?,?,?,?,?) ON CONFLICT(household_id,quote_id) DO NOTHING`,
        input.householdId,
        id,
        input.assetId,
        input.mappingRevision,
        input.sourceId,
        input.receivedAt,
      );
      return { id, replayed: result.replayed };
    });
  }

  robinhoodReports() {
    return new RobinhoodReportsStore(this.database);
  }

  robinhoodActivations() {
    return new RobinhoodActivationStore(this.database, {
      saveLot: (input) => this.saveInvestmentLot(input),
      saveTaxMetadata: (input) => this.saveTaxLotMetadata(input),
    });
  }

  investmentMarketMappings() {
    return new InvestmentMarketMappingStore(this.database);
  }

  providerAccountMappings(auditActor: AuditActor) {
    const verifiedActor = actor(auditActor, "Provider mapping actor");
    const store = new ProviderAccountMappingStore(this.database);
    return {
      getCurrent: store.getCurrent.bind(store),
      getRequest: store.getRequest.bind(store),
      listRevisions: store.listRevisions.bind(store),
      saveMapping: (input: Omit<ProviderAccountMappingInput, "actor">) =>
        this.transaction(() => {
          const result = store.saveMapping({ ...input, actor: verifiedActor });
          if (!result.replayed)
            this.insertAudit(
              input.householdId,
              "provider.account-mapped",
              "provider_account_mapping",
              input.requestId,
              result.mapping.mappedAt,
              verifiedActor,
            );
          return result;
        }),
    };
  }

  durableDispatch(): DurableDispatchStore {
    return new DurableDispatchStore(this.database);
  }

  providerSync(): ProviderSyncStore {
    return new ProviderSyncStore(this.database);
  }

  commitProviderSync(
    input: CommitProviderSyncInput,
    auditActor: AuditActor,
  ): CommitProviderSyncResult {
    const verifiedActor = actor(auditActor, "Provider sync actor");
    return this.transaction(() => {
      const result = new ProviderSyncCommitStore(this.database).commit(input);
      if (!result.replayed)
        this.insertAudit(
          input.householdId,
          result.state === "complete" ? "provider.sync-completed" : "provider.sync-partial",
          "provider_sync",
          input.attemptId,
          new Date(input.nowMs).toISOString(),
          verifiedActor,
        );
      return result;
    });
  }

  providerConnections(auditActor: AuditActor): ProviderConnectionRepository {
    const verifiedActor = actor(auditActor, "Connection actor");
    const store = new ProviderConnectionsStore(this.database);
    const mutate = <T>(
      householdId: string,
      connectionId: string,
      action: string,
      at: string,
      work: () => T,
    ): T =>
      this.transaction(() => {
        const before = store
          .listConnections(householdId)
          .find((item) => item.connectionId === connectionId)?.state;
        const result = work();
        const after = store
          .listConnections(householdId)
          .find((item) => item.connectionId === connectionId)?.state;
        if (after !== before)
          this.insertAudit(
            householdId,
            action,
            "provider_connection",
            connectionId,
            at,
            verifiedActor,
          );
        return result;
      });
    return {
      beginClaim: (h, c, fingerprint, at) =>
        mutate(h, c, "provider.claim-started", at, () => store.beginClaim(h, c, fingerprint, at)),
      completeClaim: (h, c, envelope, at) =>
        mutate(h, c, "provider.claim-completed", at, () => store.completeClaim(h, c, envelope, at)),
      failClaim: (h, c, at) =>
        mutate(h, c, "provider.claim-failed", at, () => store.failClaim(h, c, at)),
      disconnect: (h, c, at) =>
        mutate(h, c, "provider.disconnected", at, () => store.disconnect(h, c, at)),
      listConnections: (h) => store.listConnections(h),
      getCredential: (h, c) => store.getCredential(h, c),
    };
  }

  createHousehold(input: CreateHouseholdInput): Household {
    const id = required(input.id, "Household id");
    const name = required(input.name, "Household name");
    const createdAt = timestamp(input.createdAt);

    return this.transaction(() => {
      this.database
        .prepare("INSERT INTO households (id, name, created_at) VALUES (?, ?, ?)")
        .run(id, name, createdAt);
      this.insertAudit(id, "household.created", "household", id, createdAt);
      return { id, name, createdAt };
    });
  }

  getHousehold(householdId: string): Household | undefined {
    const id = required(householdId, "Household id");
    const row = this.database
      .prepare("SELECT id, name, created_at FROM households WHERE id = ?")
      .get(id);
    return row === undefined ? undefined : householdFromRow(row);
  }

  getHouseholdChangeVersion(householdId: string): string {
    const normalizedHouseholdId = required(householdId, "Household id");
    const row = this.queryOne(
      "SELECT version FROM household_change_versions WHERE household_id = ?",
      normalizedHouseholdId,
    );
    if (row === undefined) return "0";
    const value = row.version;
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
      return String(value);
    }
    throw new Error("Persisted household change version is invalid.");
  }

  forHousehold(householdId: string): HouseholdRepository {
    const householdIdValue = required(householdId, "Household id");
    if (this.getHousehold(householdIdValue) === undefined) {
      throw new RangeError(`Unknown household: ${householdIdValue}.`);
    }
    return new SqliteHouseholdRepository(this, householdIdValue);
  }

  bootstrapMembership(input: BootstrapMembershipInput): HouseholdMembership {
    const householdId = required(input.householdId, "Household id");
    const identity = actor(input, "Membership identity");
    const createdBy = actor(input.actor, "Membership bootstrap actor");
    const role = householdRole(input.role);
    const createdAt = timestamp(input.createdAt);

    return this.transaction(() => {
      if (this.getHousehold(householdId) === undefined) {
        throw new RangeError(`Unknown household: ${householdId}.`);
      }
      this.run(
        `INSERT INTO household_memberships
          (household_id, issuer, subject, role, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        householdId,
        identity.issuer,
        identity.subject,
        role,
        createdAt,
        createdBy.issuer,
        createdBy.subject,
      );
      this.insertAudit(
        householdId,
        "membership.bootstrapped",
        "membership",
        `${identity.issuer}:${identity.subject}`,
        createdAt,
        createdBy,
      );
      return {
        householdId,
        issuer: identity.issuer,
        subject: identity.subject,
        role,
        createdAt,
        createdBy,
      };
    });
  }

  getMembership(
    input: Readonly<{ householdId: string; issuer: string; subject: string }>,
  ): HouseholdMembership | null {
    const row = this.queryOne(
      `SELECT household_id, issuer, subject, role, created_at, created_by_issuer, created_by_subject
       FROM household_memberships
       WHERE household_id = ? AND issuer = ? AND subject = ?`,
      required(input.householdId, "Household id"),
      required(input.issuer, "Membership issuer"),
      required(input.subject, "Membership subject"),
    );
    return row === undefined ? null : membershipFromRow(row);
  }

  getSetupDraft(householdId: string): SetupDraftSnapshot | null {
    const row = this.queryOne(
      `SELECT household_id, revision, draft_json, updated_at, updated_by_issuer, updated_by_subject
       FROM setup_drafts WHERE household_id = ?`,
      required(householdId, "Household id"),
    );
    return row === undefined ? null : setupDraftFromRow(row);
  }

  getPreparedBudgetReview(householdId: string): PreparedBudgetReview | null {
    return new PreparedBudgetReviewStore(this.database).getPending(
      required(householdId, "Household id"),
    );
  }

  getPreparedBudgetReviewById(householdId: string, id: string): PreparedBudgetReview | null {
    return new PreparedBudgetReviewStore(this.database).getPendingById(
      required(householdId, "Household id"),
      required(id, "Prepared budget review id"),
    );
  }

  discardPreparedBudgetReview(
    input: Readonly<{
      householdId: string;
      expectedStageId: string;
      requestId: string;
      actor: AuditActor;
    }>,
  ): boolean {
    const householdId = required(input.householdId, "Household id");
    const expectedStageId = required(input.expectedStageId, "Prepared budget review id");
    const requestId = optionalRequestId(input.requestId);
    if (!requestId) throw new TypeError("Prepared budget discard requires a request id.");
    const auditActor = actor(input.actor, "Prepared budget review actor");
    return this.transaction(() => {
      const discarded = new PreparedBudgetReviewStore(this.database).discard({
        householdId,
        expectedStageId,
        requestId,
        actor: auditActor,
        createdAt: timestamp(),
      });
      if (discarded)
        this.insertAudit(
          householdId,
          "prepared-budget-review.discarded",
          "prepared_budget_review",
          expectedStageId,
          undefined,
          auditActor,
        );
      return discarded;
    });
  }

  getSetupSaveReceipt(householdId: string, requestId: string): SetupSaveReceipt | null {
    const row = this.queryOne(
      `SELECT household_id, expected_revision, revision, draft_json, created_at,
              actor_issuer, actor_subject, prepared_budget_update_json, prepared_budget_stage_id
       FROM setup_save_requests WHERE household_id = ? AND request_id = ?`,
      required(householdId, "Household id"),
      required(requestId, "Setup request id"),
    );
    return row === undefined
      ? null
      : {
          householdId: text(row, "household_id"),
          expectedRevision: revision(row.expected_revision, "expected_revision", true),
          revision: revision(row.revision, "revision"),
          draft: deserializeSetupDraft(text(row, "draft_json")),
          updatedAt: text(row, "created_at"),
          updatedBy: {
            issuer: text(row, "actor_issuer"),
            subject: text(row, "actor_subject"),
          },
          preparedBudgetUpdateJson: text(row, "prepared_budget_update_json"),
          preparedBudgetStageId: nullableText(row, "prepared_budget_stage_id") ?? null,
        };
  }

  saveSetupDraft(input: SaveSetupDraftInput): SaveSetupDraftResult {
    const householdId = required(input.householdId, "Household id");
    const expectedRevision = revision(
      input.expectedRevision,
      "Expected setup draft revision",
      true,
    );
    const saveActor = actor(input.actor, "Setup draft actor");
    const requestId = optionalRequestId(input.requestId);
    const draftJson = serializeSetupDraft(input.draft);
    const preparedBudgetUpdateJson = preparedBudgetUpdateReceiptJson(input.preparedBudgetUpdate);
    if (input.preparedBudgetUpdate && !requestId)
      throw new TypeError("Prepared budget staging requires a stable setup request id.");

    return this.transaction(() => {
      if (this.getHousehold(householdId) === undefined) {
        throw new RangeError(`Unknown household: ${householdId}.`);
      }

      if (requestId !== undefined) {
        const prior = this.queryOne(
          `SELECT expected_revision, draft_json, actor_issuer, actor_subject, revision, created_at,
                  prepared_budget_update_json, prepared_budget_stage_id
           FROM setup_save_requests WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (prior !== undefined) {
          assertSameSetupRequest(
            prior,
            expectedRevision,
            draftJson,
            preparedBudgetUpdateJson,
            saveActor,
          );
          return {
            householdId,
            draft: deserializeSetupDraft(text(prior, "draft_json")),
            revision: revision(prior.revision, "Persisted setup draft revision"),
            updatedAt: text(prior, "created_at"),
            updatedBy: {
              issuer: text(prior, "actor_issuer"),
              subject: text(prior, "actor_subject"),
            },
            replayed: true,
            preparedBudgetReview:
              nullableText(prior, "prepared_budget_stage_id") === undefined
                ? null
                : new PreparedBudgetReviewStore(this.database).getPendingById(
                    householdId,
                    text(prior, "prepared_budget_stage_id"),
                  ),
          };
        }
      }

      const current = this.queryOne(
        "SELECT revision FROM setup_drafts WHERE household_id = ?",
        householdId,
      );
      const actualRevision =
        current === undefined ? null : revision(current.revision, "Persisted setup draft revision");
      if ((actualRevision ?? 0) !== expectedRevision) {
        throw new SetupDraftRevisionConflictError(householdId, expectedRevision, actualRevision);
      }

      const nextRevision = expectedRevision + 1;
      const updatedAt = timestamp();
      const budgetReviews = new PreparedBudgetReviewStore(this.database);
      if (actualRevision === null) {
        this.run(
          `INSERT INTO setup_drafts
            (household_id, revision, draft_json, updated_at, updated_by_issuer, updated_by_subject)
           VALUES (?, ?, ?, ?, ?, ?)`,
          householdId,
          nextRevision,
          draftJson,
          updatedAt,
          saveActor.issuer,
          saveActor.subject,
        );
      } else {
        this.run(
          `UPDATE setup_drafts
           SET revision = ?, draft_json = ?, updated_at = ?, updated_by_issuer = ?, updated_by_subject = ?
           WHERE household_id = ? AND revision = ?`,
          nextRevision,
          draftJson,
          updatedAt,
          saveActor.issuer,
          saveActor.subject,
          householdId,
          expectedRevision,
        );
      }
      let preparedBudgetReview = budgetReviews.getPending(householdId);
      if (input.preparedBudgetUpdate) {
        preparedBudgetReview = budgetReviews.applyStageUpdate({
          householdId,
          setupRevision: nextRevision,
          update: input.preparedBudgetUpdate,
          actor: saveActor,
          createdAt: updatedAt,
        });
        if (
          preparedBudgetReview ||
          (input.preparedBudgetUpdate.budget === null &&
            input.preparedBudgetUpdate.expectedStageId !== null)
        )
          this.insertAudit(
            householdId,
            input.preparedBudgetUpdate.budget === null
              ? "prepared-budget-review.discarded"
              : "prepared-budget-review.staged",
            "prepared_budget_review",
            preparedBudgetReview?.id ?? input.preparedBudgetUpdate.expectedStageId ?? householdId,
            updatedAt,
            saveActor,
          );
      }
      if (requestId !== undefined) {
        this.run(
          `INSERT INTO setup_save_requests
            (household_id, request_id, expected_revision, draft_json, actor_issuer, actor_subject,
             revision, created_at, prepared_budget_update_json, prepared_budget_stage_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          expectedRevision,
          draftJson,
          saveActor.issuer,
          saveActor.subject,
          nextRevision,
          updatedAt,
          preparedBudgetUpdateJson,
          preparedBudgetReview?.id ?? null,
        );
      }
      this.insertAudit(
        householdId,
        "setup-draft.saved",
        "setup_draft",
        householdId,
        updatedAt,
        saveActor,
      );
      return {
        householdId,
        draft: deserializeSetupDraft(draftJson),
        revision: nextRevision,
        updatedAt,
        updatedBy: saveActor,
        replayed: false,
        preparedBudgetReview,
      };
    });
  }

  getHouseholdPlan(householdId: string): HouseholdPlanSnapshot | null {
    const row = this.queryOne(
      `SELECT household_id, setup_revision, snapshot_json, completed_at, completed_by_issuer, completed_by_subject
       FROM household_plan_snapshots WHERE household_id = ?
       ORDER BY setup_revision DESC LIMIT 1`,
      required(householdId, "Household id"),
    );
    return row === undefined ? null : householdPlanFromRow(row);
  }

  latestHouseholdStrategy(householdId: string): HouseholdStrategy | null {
    return this.householdStrategy().latestSnapshot(householdId);
  }

  completeSetup(input: CompleteSetupInput): CompleteSetupResult {
    const householdId = required(input.householdId, "Household id");
    const expectedRevision = revision(input.expectedRevision, "Expected setup revision", true);
    const completedBy = actor(input.actor, "Setup completion actor");
    return this.transaction(() => {
      const current = this.queryOne(
        "SELECT revision, draft_json FROM setup_drafts WHERE household_id = ?",
        householdId,
      );
      const actualRevision =
        current === undefined ? null : revision(current.revision, "Persisted setup draft revision");
      if (actualRevision !== expectedRevision) {
        throw new SetupDraftRevisionConflictError(householdId, expectedRevision, actualRevision);
      }
      const sourceDraft = deserializeSetupDraft(text(current!, "draft_json"));
      const preview = createSetupPayPeriodPreview(sourceDraft);
      if (preview.status === "incomplete")
        throw new SetupCompletionIncompleteError(preview.missing);

      const existing = this.queryOne(
        `SELECT household_id, setup_revision, snapshot_json, completed_at, completed_by_issuer, completed_by_subject
         FROM household_plan_snapshots WHERE household_id = ? AND setup_revision = ?`,
        householdId,
        expectedRevision,
      );
      if (existing !== undefined) return { ...householdPlanFromRow(existing), replayed: true };

      const completedAt = timestamp();
      const snapshotJson = serializeHouseholdPlanSnapshot(sourceDraft, preview);
      this.run(
        `INSERT INTO household_plan_snapshots
          (household_id, setup_revision, snapshot_json, completed_at, completed_by_issuer, completed_by_subject)
         VALUES (?, ?, ?, ?, ?, ?)`,
        householdId,
        expectedRevision,
        snapshotJson,
        completedAt,
        completedBy.issuer,
        completedBy.subject,
      );
      this.insertAudit(
        householdId,
        "setup.completed",
        "household_plan",
        `${householdId}:${expectedRevision}`,
        completedAt,
        completedBy,
      );
      return {
        householdId,
        setupRevision: expectedRevision,
        sourceDraft,
        payPeriodPreview: preview,
        completedAt,
        completedBy,
        replayed: false,
      };
    });
  }

  listAccounts(householdId: string): readonly Account[] {
    return this.queryAll(
      `SELECT id, household_id, name, kind, currency, external_id, created_at
       FROM accounts WHERE household_id = ? ORDER BY created_at, id`,
      required(householdId, "Household id"),
    ).map(accountFromRow);
  }

  householdInvitations() {
    return new HouseholdInvitationStore(this.database, {
      transaction: <T>(work: () => T) => this.transaction(work),
      audit: (...args) => this.insertAudit(...args),
    });
  }

  chargeCategories() {
    return new ChargeCategoryStore(this.database, {
      transaction: <T>(work: () => T) => this.transaction(work),
      timestamp: () => new Date().toISOString(),
      audit: (...args) => this.insertAudit(...args),
    });
  }

  chargeCategoryJobs() {
    return new ChargeCategoryJobStore(this.database, {
      transaction: <T>(work: () => T) => this.transaction(work),
    });
  }

  listLedgerSources(householdId: string): readonly LedgerSourceObservation[] {
    return this.queryAll(
      `SELECT source_id, account_id, posted_at, amount_minor, currency, posting_status, classification, supersedes_source_id
       FROM ledger_source_observations WHERE household_id = ? ORDER BY posted_at, source_id`,
      required(householdId, "Household id"),
    ).map(ledgerSourceFromRow);
  }

  listLedgerPairs(householdId: string): readonly LedgerReconciliationPair[] {
    return this.queryAll(
      `SELECT id, kind, debit_source_id, credit_source_id
       FROM ledger_reconciliation_pairs WHERE household_id = ? ORDER BY id`,
      required(householdId, "Household id"),
    ).map(ledgerPairFromRow);
  }

  private isEffectivePostedPaycheckSource(householdId: string, sourceId: string): boolean {
    return (
      this.queryOne(
        `SELECT source.source_id
         FROM ledger_source_observations AS source
         WHERE source.household_id = ? AND source.source_id = ?
           AND source.posting_status = 'posted' AND source.classification = 'paycheck'
           AND NOT EXISTS (
             SELECT 1 FROM ledger_source_observations AS successor
             WHERE successor.household_id = source.household_id
               AND successor.posting_status = 'posted'
               AND successor.supersedes_source_id = source.source_id
           )`,
        required(householdId, "Household id"),
        required(sourceId, "Paycheck source id"),
      ) !== undefined
    );
  }

  listPendingPaycheckReviewInbox(householdId: string): readonly PendingPaycheckReviewInboxItem[] {
    return this.queryAll(
      `SELECT inbox.household_id, inbox.source_id, inbox.revision, inbox.created_at,
              source.account_id, source.posted_at, source.amount_minor, source.currency,
              source.classification, source.posting_status
       FROM paycheck_review_inbox AS inbox
       INNER JOIN ledger_source_observations AS source
         ON source.household_id = inbox.household_id AND source.source_id = inbox.source_id
       WHERE inbox.household_id = ? AND inbox.status = 'pending'
         AND source.posting_status = 'posted' AND source.classification = 'paycheck'
         AND NOT EXISTS (
           SELECT 1 FROM ledger_source_observations AS successor
           WHERE successor.household_id = source.household_id
             AND successor.posting_status = 'posted'
             AND successor.supersedes_source_id = source.source_id
         )
       ORDER BY source.posted_at, inbox.created_at, inbox.source_id`,
      required(householdId, "Household id"),
    ).map(paycheckInboxFromRow);
  }

  getPaycheckReview(householdId: string, reviewId: string): StoredPaycheckReview | null {
    const row = this.queryOne(
      `SELECT review.household_id, review.id, review.source_id, inbox.revision AS inbox_revision, review.plan_setup_revision, review.revision, review.review_json,
              configured_at, configured_by_issuer, configured_by_subject,
              updated_at, updated_by_issuer, updated_by_subject
       FROM paycheck_reviews AS review
       INNER JOIN paycheck_review_inbox AS inbox
         ON inbox.household_id = review.household_id AND inbox.source_id = review.source_id
       WHERE review.household_id = ? AND review.id = ?`,
      required(householdId, "Household id"),
      required(reviewId, "Paycheck review id"),
    );
    return row === undefined ? null : paycheckReviewFromRow(row);
  }

  listPaycheckReviews(householdId: string): readonly StoredPaycheckReview[] {
    return this.queryAll(
      `SELECT review.household_id, review.id, review.source_id, inbox.revision AS inbox_revision, review.plan_setup_revision, review.revision, review.review_json,
              configured_at, configured_by_issuer, configured_by_subject,
              updated_at, updated_by_issuer, updated_by_subject
       FROM paycheck_reviews AS review
       INNER JOIN paycheck_review_inbox AS inbox
         ON inbox.household_id = review.household_id AND inbox.source_id = review.source_id
       WHERE review.household_id = ? ORDER BY review.updated_at DESC, review.id`,
      required(householdId, "Household id"),
    ).map(paycheckReviewFromRow);
  }

  /** Confirmed bases from completed reviews whose posted paycheck source is still effective. */
  listEffectiveCompletedPaycheckBases(householdId: string): readonly AllocationBase[] {
    const reviews = this.queryAll(
      `SELECT review.review_json
       FROM paycheck_reviews AS review
       INNER JOIN ledger_source_observations AS source
         ON source.household_id = review.household_id AND source.source_id = review.source_id
       WHERE review.household_id = ? AND review.status = 'completed'
         AND source.posting_status = 'posted' AND source.classification = 'paycheck'
         AND NOT EXISTS (
           SELECT 1 FROM ledger_source_observations AS successor
           WHERE successor.household_id = source.household_id
             AND successor.posting_status = 'posted'
             AND successor.supersedes_source_id = source.source_id
         )
       ORDER BY review.source_id`,
      required(householdId, "Household id"),
    );
    const grouped = new Map<
      string,
      {
        incomeSourceId: string;
        on: string;
        netCurrency: string;
        netMinor: bigint;
        grossCurrency: string | null;
        grossMinor: bigint;
        allGrossConfirmed: boolean;
      }
    >();
    for (const row of reviews) {
      const review = deserializePaycheckReview(text(row, "review_json"));
      const key = `${review.deposit.sourceIncomeId}:${review.deposit.confirmedOn}`;
      let entry = grouped.get(key);
      if (entry === undefined) {
        entry = {
          incomeSourceId: review.deposit.sourceIncomeId,
          on: review.deposit.confirmedOn,
          netCurrency: review.actualIncome.currency,
          netMinor: 0n,
          grossCurrency: review.confirmedGrossPay?.currency ?? null,
          grossMinor: 0n,
          allGrossConfirmed: review.confirmedGrossPay !== undefined,
        };
        grouped.set(key, entry);
      }
      if (entry.netCurrency !== review.actualIncome.currency) {
        entry.netCurrency = "";
      } else entry.netMinor += BigInt(review.actualIncome.minor);
      if (review.confirmedGrossPay === undefined) {
        entry.allGrossConfirmed = false;
      } else if (entry.grossCurrency === null) {
        entry.grossCurrency = review.confirmedGrossPay.currency;
        entry.grossMinor = BigInt(review.confirmedGrossPay.minor);
      } else if (entry.grossCurrency !== review.confirmedGrossPay.currency) {
        entry.grossCurrency = "";
      } else entry.grossMinor += BigInt(review.confirmedGrossPay.minor);
    }
    return Array.from(grouped.values()).flatMap((entry): AllocationBase[] => {
      if (entry.netCurrency === "") return [];
      const bases: AllocationBase[] = [
        {
          incomeSourceId: entry.incomeSourceId,
          on: entry.on,
          basis: "confirmed-net-pay",
          amount: { currency: entry.netCurrency, minor: String(entry.netMinor) },
        },
      ];
      if (entry.allGrossConfirmed && entry.grossCurrency && entry.grossCurrency !== "")
        bases.push({
          incomeSourceId: entry.incomeSourceId,
          on: entry.on,
          basis: "gross-pay",
          amount: { currency: entry.grossCurrency, minor: String(entry.grossMinor) },
        });
      return bases;
    });
  }

  listUnfinishedPaycheckReviews(householdId: string): readonly StoredPaycheckReview[] {
    return this.queryAll(
      `SELECT review.household_id, review.id, review.source_id, inbox.revision AS inbox_revision, review.plan_setup_revision, review.revision, review.review_json,
              configured_at, configured_by_issuer, configured_by_subject,
              updated_at, updated_by_issuer, updated_by_subject
       FROM paycheck_reviews AS review
       INNER JOIN paycheck_review_inbox AS inbox
         ON inbox.household_id = review.household_id AND inbox.source_id = review.source_id
       INNER JOIN ledger_source_observations AS source
         ON source.household_id = review.household_id AND source.source_id = review.source_id
       WHERE review.household_id = ? AND review.status <> 'completed'
         AND source.posting_status = 'posted' AND source.classification = 'paycheck'
         AND NOT EXISTS (
           SELECT 1 FROM ledger_source_observations AS successor
           WHERE successor.household_id = source.household_id
             AND successor.posting_status = 'posted'
             AND successor.supersedes_source_id = source.source_id
         )
       ORDER BY review.updated_at DESC, review.id`,
      required(householdId, "Household id"),
    ).map(paycheckReviewFromRow);
  }

  listPaycheckReviewProposals(householdId: string): readonly StoredPaycheckReviewProposal[] {
    const completed = this.queryAll(
      `SELECT household_id, proposal_json, proposed_at, proposed_by_issuer, proposed_by_subject
       FROM paycheck_review_proposals WHERE household_id = ? ORDER BY proposed_at DESC, id`,
      required(householdId, "Household id"),
    ).map(paycheckProposalFromRow);
    const strategy = this.queryAll(
      `SELECT household_id, proposal_json, proposed_at, proposed_by_issuer, proposed_by_subject
       FROM paycheck_review_strategy_proposals WHERE household_id = ? ORDER BY proposed_at DESC, id`,
      required(householdId, "Household id"),
    ).map(paycheckProposalFromRow);
    return [...completed, ...strategy].sort((left, right) =>
      right.proposedAt.localeCompare(left.proposedAt),
    );
  }

  getCurrentPaycheckAllocation(
    householdId: string,
    setupRevision: number,
    asOfOn: string,
  ): CurrentPaycheckAllocation | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOfOn)) throw new TypeError("As-of date is invalid.");
    const plan = this.getHouseholdPlan(householdId);
    const reviews = this.listPaycheckReviews(householdId);
    const effectivePaycheckSourceIds = new Set(
      this.queryAll(
        `SELECT source.source_id
         FROM ledger_source_observations AS source
         WHERE source.household_id = ?
           AND source.posting_status = 'posted'
           AND source.classification = 'paycheck'
           AND NOT EXISTS (
             SELECT 1 FROM ledger_source_observations AS successor
             WHERE successor.household_id = source.household_id
               AND successor.posting_status = 'posted'
               AND successor.supersedes_source_id = source.source_id
           )`,
        required(householdId, "Household id"),
      ).map((row) => text(row, "source_id")),
    );
    const sortedCandidates = this.listPaycheckReviewProposals(householdId)
      .map((storedProposal) => {
        const storedReview = reviews.find(
          (item) => item.review.id === storedProposal.proposal.sourceReviewId,
        );
        return { storedProposal, storedReview };
      })
      .filter(
        ({ storedReview }) =>
          storedReview &&
          effectivePaycheckSourceIds.has(storedReview.sourceId) &&
          storedReview.planSetupRevision === setupRevision &&
          storedReview.review.status === "completed" &&
          storedReview.review.period !== null &&
          storedReview.review.period.startsOn <= asOfOn &&
          asOfOn <= storedReview.review.period.endsOn,
      )
      .sort((left, right) => {
        const periodOrder = right.storedReview!.review.period!.startsOn.localeCompare(
          left.storedReview!.review.period!.startsOn,
        );
        return (
          periodOrder ||
          right.storedProposal.proposedAt.localeCompare(left.storedProposal.proposedAt)
        );
      });
    // A strategy rebase creates a new proposal for the same completed review.
    // Keep only that review's newest proposal when selecting the current period;
    // distinct overlapping reviews remain an activity ambiguity.
    const candidates = Array.from(
      sortedCandidates.reduce((latest, candidate) => {
        const reviewId = candidate.storedReview?.review.id;
        if (reviewId !== undefined && !latest.has(reviewId)) latest.set(reviewId, candidate);
        return latest;
      }, new Map<string, (typeof sortedCandidates)[number]>()),
    ).map(([, candidate]) => candidate);
    const aggregateEntries = candidates.flatMap(({ storedReview, storedProposal }) =>
      storedReview ? [{ review: storedReview.review, proposal: storedProposal.proposal }] : [],
    );
    const aggregateScopes: AggregateStrategyOccurrenceScope[] = [];
    for (const { proposal } of aggregateEntries) {
      if (proposal.strategyRevision === undefined) continue;
      const approvedStrategy = this.householdStrategy().snapshotAtRevision(
        householdId,
        proposal.strategyRevision,
      );
      for (const allocation of approvedStrategy?.allocations ?? []) {
        if (!proposal.strategyAllocations?.some((entry) => entry.allocationId === allocation.id))
          continue;
        aggregateScopes.push(
          allocation.schedule.kind === "per-paycheck"
            ? {
                allocationId: allocation.id,
                scope: "per-paycheck",
                incomeSourceId: allocation.schedule.incomeSourceId,
              }
            : { allocationId: allocation.id, scope: "global" },
        );
      }
    }
    // The same recorded payment can be linked from two overlapping reviews.
    // Union identical evidence before the domain validates total source coverage.
    const aggregateAttributions = new Map<
      string,
      {
        sourceId: string;
        splits: readonly { obligationId: string; dueOn: string; amount: MoneyDto }[];
      }
    >();
    for (const { review } of aggregateEntries) {
      for (const attribution of this.listPaycheckAttributions(householdId, review.id)) {
        for (const split of attribution.splits) {
          const key = JSON.stringify([
            attribution.sourceId,
            split.obligationId,
            split.dueOn,
            split.amount,
          ]);
          aggregateAttributions.set(key, { sourceId: attribution.sourceId, splits: [split] });
        }
      }
    }
    const correctionsNeedReview =
      correctedAttributionSourceIds(this.listLedgerSources(householdId), [
        ...aggregateAttributions.values(),
      ]).size > 0;
    const aggregate =
      aggregateEntries.length > 1 && !correctionsNeedReview
        ? aggregateHouseholdPaychecks({
            reviews: aggregateEntries,
            sources: this.listLedgerSources(householdId),
            attributions: [...aggregateAttributions.values()],
            householdTimeZone:
              plan?.sourceDraft.householdTimeZone.status === "known"
                ? plan.sourceDraft.householdTimeZone.value
                : "UTC",
            strategyOccurrenceScopes: aggregateScopes,
          })
        : undefined;
    const aggregateBudgetBases =
      aggregate?.status === "combined-period"
        ? confirmedBudgetBases(aggregateEntries.map((entry) => entry.review))
        : undefined;
    const aggregateBudgetReservations =
      aggregate?.status === "combined-period"
        ? aggregate.reservationOccurrences.map((occurrence) => ({
            ...occurrence,
            essential: aggregateEntries.some(({ review }) =>
              review.reservations.some(
                (reservation) =>
                  reservation.obligationId === occurrence.obligationId &&
                  reservation.dueOn === occurrence.dueOn &&
                  reservation.essential,
              ),
            ),
          }))
        : undefined;
    const currentStrategy = this.householdStrategy().latestSnapshot(householdId);
    // Surface a review that still needs the current budget before an already
    // updated anchor. Completing one review must not hide another pending one.
    const actionCandidates = [...candidates].sort(
      (left, right) =>
        Number(
          Boolean(
            currentStrategy &&
            right.storedProposal.proposal.strategyRevision !== currentStrategy.revision,
          ),
        ) -
        Number(
          Boolean(
            currentStrategy &&
            left.storedProposal.proposal.strategyRevision !== currentStrategy.revision,
          ),
        ),
    );
    for (const { storedProposal, storedReview } of actionCandidates) {
      if (storedReview) {
        let activity: PayPeriodActivitySnapshot | null = null;
        let activityUnavailable:
          | "overlapping-periods"
          | "mixed-currencies"
          | "corrected-attribution"
          | null = null;
        if (correctionsNeedReview) {
          activityUnavailable = "corrected-attribution";
        } else if (aggregate) {
          activityUnavailable =
            aggregate.status === "mixed-currencies"
              ? "mixed-currencies"
              : aggregate.status === "unavailable"
                ? "overlapping-periods"
                : null;
        } else {
          try {
            activity = this.getPaycheckActivity(
              householdId,
              storedReview.review.id,
              storedProposal.proposal,
            );
          } catch (error) {
            if (error instanceof CorrectedAttributionReviewRequiredError)
              activityUnavailable = "corrected-attribution";
            else if (error instanceof CurrencyMismatchError)
              activityUnavailable = "mixed-currencies";
            else throw error;
          }
        }
        const updatedAt = [
          ...candidates.map((candidate) => candidate.storedProposal.proposedAt),
          ...aggregateEntries.flatMap(({ review }) =>
            this.listPaycheckAttributions(householdId, review.id).map((item) => item.updatedAt),
          ),
          ...this.queryAll(
            "SELECT source_id, observed_at FROM ledger_source_observations WHERE household_id = ?",
            householdId,
          )
            .filter((item) =>
              (aggregate?.sourceIds ?? activity?.sourceIds)?.includes(text(item, "source_id")),
            )
            .map((item) => text(item, "observed_at")),
        ]
          .sort()
          .at(-1)!;
        const strategy = this.householdStrategy().latestSnapshot(householdId);
        const latestStrategyProposal = strategy
          ? this.queryOne(
              `SELECT strategy_revision FROM paycheck_review_strategy_proposals
               WHERE household_id = ? AND source_review_id = ? ORDER BY strategy_revision DESC, proposed_at DESC LIMIT 1`,
              householdId,
              storedReview.review.id,
            )
          : undefined;
        const strategyProposalRevision =
          latestStrategyProposal === undefined
            ? undefined
            : revision(
                latestStrategyProposal.strategy_revision,
                "Stored strategy proposal revision",
              );
        const strategyProjection =
          strategy && storedReview.review.period
            ? (() => {
                const preview = composeHouseholdStrategyPreview({
                  period: storedReview.review.period,
                  availableFunds: storedReview.review.actualIncome,
                  alreadyReserved: storedReview.review.reservations,
                  strategy,
                  confirmedBases: [
                    {
                      incomeSourceId: storedReview.review.deposit.sourceIncomeId,
                      on: storedReview.review.deposit.confirmedOn,
                      basis: "confirmed-net-pay" as const,
                      amount: storedReview.review.actualIncome,
                    },
                    ...(storedReview.review.confirmedGrossPay === undefined
                      ? []
                      : [
                          {
                            incomeSourceId: storedReview.review.deposit.sourceIncomeId,
                            on: storedReview.review.deposit.confirmedOn,
                            basis: "gross-pay" as const,
                            amount: storedReview.review.confirmedGrossPay,
                          },
                        ]),
                  ],
                  incomeSchedules:
                    plan?.sourceDraft.incomeSources.status === "not-entered"
                      ? []
                      : (plan?.sourceDraft.incomeSources.value ?? []).map(
                          (source): IncomeSchedule => ({
                            incomeSourceId: source.id,
                            schedule: source.schedule,
                          }),
                        ),
                });
                return {
                  status:
                    preview.remainingCash === null ||
                    preview.committedCash === null ||
                    preview.payrollWithheld === null ||
                    preview.strategyAllocations.some((entry) => entry.amount === null)
                      ? ("unavailable" as const)
                      : strategyProposalRevision === strategy.revision
                        ? ("current" as const)
                        : ("review-needed" as const),
                  ...(strategyProposalRevision === undefined ? {} : { strategyProposalRevision }),
                  preview,
                };
              })()
            : undefined;
        return {
          ...(aggregate ? { aggregate } : {}),
          ...(aggregateBudgetBases === undefined
            ? {}
            : { budgetConfirmedBases: aggregateBudgetBases }),
          ...(aggregateBudgetReservations === undefined
            ? {}
            : { budgetReservations: aggregateBudgetReservations }),
          activity,
          activityUnavailable,
          updatedAt,
          review: storedReview.review,
          proposal: storedProposal.proposal,
          savedAt: storedProposal.proposedAt,
          savedBy: storedProposal.proposedBy,
          ...(strategyProjection ? { strategyProjection } : {}),
        };
      }
    }
    return null;
  }

  private getPaycheckReviewProposal(
    householdId: string,
    proposalId: string,
  ): StoredPaycheckReviewProposal | null {
    const row = this.queryOne(
      `SELECT household_id, proposal_json, proposed_at, proposed_by_issuer, proposed_by_subject
       FROM paycheck_review_proposals WHERE household_id = ? AND id = ?`,
      required(householdId, "Household id"),
      required(proposalId, "Paycheck proposal id"),
    );
    if (row !== undefined) return paycheckProposalFromRow(row);
    const strategyRow = this.queryOne(
      `SELECT household_id, proposal_json, proposed_at, proposed_by_issuer, proposed_by_subject
       FROM paycheck_review_strategy_proposals WHERE household_id = ? AND id = ?`,
      required(householdId, "Household id"),
      required(proposalId, "Paycheck proposal id"),
    );
    return strategyRow === undefined ? null : paycheckProposalFromRow(strategyRow);
  }

  listPaycheckAttributions(householdId: string, reviewId: string): readonly PaycheckAttribution[] {
    return this.queryAll(
      `SELECT household_id, review_id, source_id, revision, splits_json, updated_at,
              updated_by_issuer, updated_by_subject
       FROM paycheck_attributions WHERE household_id = ? AND review_id = ?
       ORDER BY source_id`,
      required(householdId, "Household id"),
      required(reviewId, "Paycheck review id"),
    ).map(paycheckAttributionFromRow);
  }

  savePaycheckAttribution(input: SavePaycheckAttributionInput): PaycheckAttribution {
    const parsed = parseSavePaycheckAttributionRequestInput({
      householdId: input.householdId,
      reviewId: input.reviewId,
      sourceId: input.sourceId,
      expectedRevision: input.expectedRevision,
      requestId: input.requestId,
      splits: input.splits,
    });
    const actorValue = actor(input.actor, "Paycheck attribution actor");
    const payload = canonicalLedgerPayload(parsed);
    return this.transaction(() => {
      const priorRequest = this.queryOne(
        `SELECT payload_json, result_json, actor_issuer, actor_subject
         FROM paycheck_attribution_requests WHERE household_id = ? AND request_id = ?`,
        parsed.householdId,
        parsed.requestId,
      );
      if (priorRequest !== undefined) {
        if (
          text(priorRequest, "payload_json") !== payload ||
          text(priorRequest, "actor_issuer") !== actorValue.issuer ||
          text(priorRequest, "actor_subject") !== actorValue.subject
        )
          throw new PaycheckAttributionRequestConflictError();
        return paycheckAttributionFromJson(text(priorRequest, "result_json"));
      }
      const review = this.getPaycheckReview(parsed.householdId, parsed.reviewId);
      if (review === null || review.review.status !== "completed")
        throw new PaycheckAttributionError("A completed paycheck review is required.");
      if (!this.isEffectivePostedPaycheckSource(parsed.householdId, review.sourceId))
        throw new PaycheckAttributionError(
          "A superseded paycheck review cannot receive payment assignments.",
        );
      const plan = this.getHouseholdPlan(parsed.householdId);
      if (plan === null || plan.setupRevision !== review.planSetupRevision)
        throw new PaycheckAttributionError(
          "The paycheck review is not the current household plan.",
        );
      const existingRow = this.queryOne(
        `SELECT revision FROM paycheck_attributions
         WHERE household_id = ? AND review_id = ? AND source_id = ?`,
        parsed.householdId,
        parsed.reviewId,
        parsed.sourceId,
      );
      const actualRevision =
        existingRow === undefined ? 0 : revision(existingRow.revision, "Attribution revision");
      if (parsed.expectedRevision !== actualRevision)
        throw new PaycheckAttributionRevisionConflictError(parsed.expectedRevision, actualRevision);
      const splits = parsed.splits;
      const sources = this.listLedgerSources(parsed.householdId);
      const source = sources.find((item) => item.sourceId === parsed.sourceId);
      if (
        source === undefined ||
        source.status !== "posted" ||
        (source.classification !== "purchase" && source.classification !== "refund")
      )
        throw new PaycheckAttributionError(
          "Attribution source must be a posted purchase or refund.",
        );
      const superseded = new Set(
        sources.flatMap((item) =>
          item.status === "posted" && item.supersedesSourceId ? [item.supersedesSourceId] : [],
        ),
      );
      if (superseded.has(parsed.sourceId) && splits.length > 0)
        throw new PaycheckAttributionError(
          "A superseded payment assignment must be cleared before assigning its corrected entry.",
        );
      const attributions = this.listPaycheckAttributions(parsed.householdId, parsed.reviewId)
        .filter((item) => item.sourceId !== parsed.sourceId && !superseded.has(item.sourceId))
        .flatMap((item) => item.splits.map((split) => ({ sourceId: item.sourceId, ...split })));
      attributions.push(...splits.map((split) => ({ sourceId: parsed.sourceId, ...split })));
      const householdTimeZone =
        plan.sourceDraft.householdTimeZone.status === "known"
          ? plan.sourceDraft.householdTimeZone.value
          : "UTC";
      calculatePayPeriodActivity({
        review: review.review,
        sources,
        attributions,
        householdTimeZone,
      });
      const updatedAt = timestamp();
      const result: PaycheckAttribution = Object.freeze({
        householdId: parsed.householdId,
        reviewId: parsed.reviewId,
        sourceId: parsed.sourceId,
        revision: actualRevision + 1,
        splits,
        updatedAt,
        updatedBy: actorValue,
      });
      this.run(
        `INSERT INTO paycheck_attributions
          (household_id, review_id, source_id, revision, splits_json, updated_at, updated_by_issuer, updated_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (household_id, review_id, source_id) DO UPDATE SET
           revision = excluded.revision, splits_json = excluded.splits_json,
           updated_at = excluded.updated_at, updated_by_issuer = excluded.updated_by_issuer,
           updated_by_subject = excluded.updated_by_subject`,
        result.householdId,
        result.reviewId,
        result.sourceId,
        result.revision,
        JSON.stringify(result.splits),
        result.updatedAt,
        result.updatedBy.issuer,
        result.updatedBy.subject,
      );
      this.insertAudit(
        result.householdId,
        "paycheck-attribution.saved",
        "paycheck_attribution",
        `${result.reviewId}:${result.sourceId}`,
        result.updatedAt,
        actorValue,
      );
      this.run(
        `INSERT INTO paycheck_attribution_requests
          (household_id, request_id, payload_json, result_json, actor_issuer, actor_subject, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        result.householdId,
        parsed.requestId,
        payload,
        JSON.stringify(result),
        actorValue.issuer,
        actorValue.subject,
        result.updatedAt,
      );
      return result;
    });
  }

  getPaycheckActivity(
    householdId: string,
    reviewId: string,
    proposal?: PayPeriodPlanProposalDto,
  ): PayPeriodActivitySnapshot {
    const review = this.getPaycheckReview(householdId, reviewId);
    if (review === null) throw new RangeError("Paycheck review was not found.");
    const plan = this.getHouseholdPlan(householdId);
    if (plan === null || plan.setupRevision !== review.planSetupRevision)
      throw new PaycheckAttributionError("The paycheck review is not the current household plan.");
    const householdTimeZone =
      plan.sourceDraft.householdTimeZone.status === "known"
        ? plan.sourceDraft.householdTimeZone.value
        : "UTC";
    const additionalProtectedMinor =
      proposal?.strategyRevision === undefined
        ? null
        : (proposal.strategyAllocations ?? [])
            .filter(
              (entry) => entry.funding === "available-cash" && entry.target.kind !== "obligation",
            )
            .reduce((total, entry) => total + BigInt(entry.amount.minor), 0n);
    const additionalProtected =
      additionalProtectedMinor === null
        ? undefined
        : {
            currency: review.review.actualIncome.currency,
            minor: String(additionalProtectedMinor),
          };
    const additionalSpendableMinor =
      proposal?.strategyRevision === undefined
        ? null
        : (proposal.strategyAllocations ?? [])
            .filter(
              (entry) =>
                entry.funding === "available-cash" && entry.target.kind === "budget-category",
            )
            .reduce((total, entry) => total + BigInt(entry.amount.minor), 0n);
    const additionalSpendable =
      additionalSpendableMinor === null
        ? undefined
        : {
            currency: review.review.actualIncome.currency,
            minor: String(additionalSpendableMinor),
          };
    const effectiveReservations =
      proposal?.strategyRevision === undefined
        ? review.review.reservations
        : (() => {
            const reservations = review.review.reservations.map((item) => ({ ...item }));
            for (const entry of proposal.strategyAllocations ?? []) {
              if (entry.target.kind !== "obligation") continue;
              const existing = reservations.find(
                (item) => item.obligationId === entry.target.id && item.dueOn === entry.on,
              );
              if (existing) {
                if (BigInt(existing.amount.minor) < BigInt(entry.amount.minor))
                  existing.amount = entry.amount;
              } else {
                reservations.push({
                  obligationId: entry.target.id,
                  dueOn: entry.on,
                  amount: entry.amount,
                  essential: false,
                });
              }
            }
            return reservations;
          })();
    const effectiveReview =
      proposal?.strategyRevision === undefined
        ? review.review
        : {
            ...review.review,
            allocation: {
              reserved:
                proposal.allocations.find((item) => item.id === "obligations")?.amount ?? null,
              savings: proposal.allocations.find((item) => item.id === "savings")?.amount ?? null,
              flexibleRemainder:
                proposal.allocations.find((item) => item.id === "flexible-remainder")?.amount ??
                null,
            },
            reservations: effectiveReservations,
          };
    if (
      correctedAttributionSourceIds(
        this.listLedgerSources(householdId),
        this.listPaycheckAttributions(householdId, reviewId),
      ).size
    )
      throw new CorrectedAttributionReviewRequiredError();
    return calculatePayPeriodActivity({
      review: effectiveReview,
      additionalProtected,
      additionalSpendable,
      sources: this.listLedgerSources(householdId),
      attributions: this.listPaycheckAttributions(householdId, reviewId).flatMap((item) =>
        item.splits.map((split) => ({ sourceId: item.sourceId, ...split })),
      ),
      householdTimeZone,
    });
  }

  configurePaycheckReview(input: ConfigurePaycheckReviewInput): ConfigurePaycheckReviewResult {
    const householdId = required(input.householdId, "Household id");
    const sourceId = required(input.sourceId, "Paycheck source id");
    const sourceIncomeId = required(input.sourceIncomeId, "Income source id");
    const expectedPlanRevision = revision(input.expectedPlanRevision, "Expected plan revision");
    const expectedInboxRevision = revision(
      input.expectedInboxRevision,
      "Expected paycheck inbox revision",
    );
    const expectedReviewRevision =
      input.expectedReviewRevision === null
        ? null
        : revision(input.expectedReviewRevision, "Expected paycheck review revision", true);
    const configuredBy = actor(input.actor, "Paycheck review configuration actor");
    const requestId = optionalRequestId(input.requestId);
    const payload = canonicalLedgerPayload({
      sourceId,
      sourceIncomeId,
      savingsAllocation: input.savingsAllocation,
      ...(input.confirmedGrossPay === undefined
        ? {}
        : { confirmedGrossPay: input.confirmedGrossPay }),
      expectedPlanRevision,
      expectedInboxRevision,
      expectedReviewRevision,
    });

    return this.transaction(() => {
      if (requestId !== undefined) {
        const prior = this.queryOne(
          `SELECT payload_json, actor_issuer, actor_subject, review_id
           FROM paycheck_review_config_requests WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (prior !== undefined) {
          assertSamePaycheckReviewRequest(prior, payload, configuredBy);
          const review = this.getPaycheckReview(householdId, text(prior, "review_id"));
          if (review === null)
            throw new Error("Persisted paycheck review request references a missing review.");
          return { ...review, replayed: true };
        }
      }

      const plan = this.getHouseholdPlan(householdId);
      if (plan === null || plan.setupRevision !== expectedPlanRevision) {
        throw new PaycheckReviewPlanRevisionConflictError(
          expectedPlanRevision,
          plan?.setupRevision ?? null,
        );
      }
      const inbox = this.queryOne(
        `SELECT revision, status, review_id FROM paycheck_review_inbox
         WHERE household_id = ? AND source_id = ?`,
        householdId,
        sourceId,
      );
      if (inbox === undefined)
        throw new RangeError("Paycheck source is not present in this household inbox.");
      const actualInboxRevision = revision(inbox.revision, "Persisted paycheck inbox revision");
      if (actualInboxRevision !== expectedInboxRevision) {
        throw new PaycheckReviewRevisionConflictError(expectedInboxRevision, actualInboxRevision);
      }
      const sourceRow = this.queryOne(
        `SELECT source_id, account_id, posted_at, amount_minor, currency, posting_status, classification, supersedes_source_id
         FROM ledger_source_observations WHERE household_id = ? AND source_id = ?`,
        householdId,
        sourceId,
      );
      if (sourceRow === undefined)
        throw new Error("Paycheck inbox references a missing source observation.");
      const source = ledgerSourceFromRow(sourceRow);
      if (source.status !== "posted" || source.classification !== "paycheck") {
        throw new Error("Paycheck review source must remain a posted paycheck observation.");
      }
      if (!this.isEffectivePostedPaycheckSource(householdId, sourceId)) {
        throw new TypeError("A superseded paycheck source cannot be configured or revised.");
      }
      if (input.confirmedGrossPay !== undefined) {
        const gross = moneyFromDto(input.confirmedGrossPay);
        const deposit = moneyFromDto(source.amount);
        if (gross.currency !== deposit.currency)
          throw new CurrencyMismatchError(deposit.currency, gross.currency);
        if (gross.minor < 0n) throw new TypeError("Confirmed gross pay cannot be negative.");
      }
      const existing =
        nullableText(inbox, "review_id") === undefined
          ? null
          : this.getPaycheckReview(householdId, nullableText(inbox, "review_id")!);
      if (existing === null && expectedReviewRevision !== null) {
        throw new PaycheckReviewRevisionConflictError(expectedReviewRevision, null);
      }
      if (existing !== null && existing.review.revision !== expectedReviewRevision) {
        throw new PaycheckReviewRevisionConflictError(
          expectedReviewRevision,
          existing.review.revision,
        );
      }
      const completedReview = existing?.review.status === "completed" ? existing.review : null;
      const sameSavings =
        completedReview?.allocation.savings !== null &&
        completedReview?.allocation.savings !== undefined &&
        input.savingsAllocation.status === "known" &&
        input.savingsAllocation.value.currency === completedReview.allocation.savings.currency &&
        input.savingsAllocation.value.minor === completedReview.allocation.savings.minor;
      const grossEvidenceOnly =
        completedReview !== null &&
        completedReview.confirmedGrossPay === undefined &&
        input.confirmedGrossPay !== undefined &&
        existing?.planSetupRevision === expectedPlanRevision &&
        sourceIncomeId === completedReview.deposit.sourceIncomeId &&
        sameSavings;
      if (completedReview !== null && !grossEvidenceOnly) {
        throw new TypeError(
          "A completed paycheck review only accepts a missing gross-pay evidence update with unchanged settings.",
        );
      }

      const reviewId = existing?.review.id ?? paycheckReviewId(householdId, sourceId);
      const created = grossEvidenceOnly
        ? {
            ...completedReview!,
            confirmedGrossPay: moneyToDto(moneyFromDto(input.confirmedGrossPay!)),
          }
        : createPaycheckReview({
            reviewId,
            setup: plan.sourceDraft,
            deposit: {
              eventId: source.sourceId,
              kind: "paycheck",
              confirmedOn: calendarDateInHouseholdTimeZone(source.postedAt, plan.sourceDraft),
              sourceIncomeId,
              amount: source.amount,
            },
            ...(input.confirmedGrossPay === undefined
              ? {}
              : { confirmedGrossPay: input.confirmedGrossPay }),
            savingsAllocation: input.savingsAllocation,
          }).review;
      const review =
        existing === null ? created : { ...created, revision: existing.review.revision + 1 };
      const reviewJson = serializePaycheckReview(review);
      const now = timestamp();
      if (existing === null) {
        this.run(
          `INSERT INTO paycheck_reviews
            (household_id, id, source_id, plan_setup_revision, revision, status, review_json,
             configured_at, configured_by_issuer, configured_by_subject, updated_at, updated_by_issuer, updated_by_subject)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          review.id,
          sourceId,
          expectedPlanRevision,
          review.revision,
          review.status,
          reviewJson,
          now,
          configuredBy.issuer,
          configuredBy.subject,
          now,
          configuredBy.issuer,
          configuredBy.subject,
        );
      } else {
        this.run(
          `UPDATE paycheck_reviews
           SET plan_setup_revision = ?, revision = ?, status = ?, review_json = ?, updated_at = ?, updated_by_issuer = ?, updated_by_subject = ?
           WHERE household_id = ? AND id = ? AND revision = ?`,
          expectedPlanRevision,
          review.revision,
          review.status,
          reviewJson,
          now,
          configuredBy.issuer,
          configuredBy.subject,
          householdId,
          review.id,
          existing.review.revision,
        );
      }
      this.run(
        `UPDATE paycheck_review_inbox
         SET status = 'reviewed', revision = ?, review_id = ?
         WHERE household_id = ? AND source_id = ? AND revision = ?`,
        actualInboxRevision + 1,
        review.id,
        householdId,
        sourceId,
        actualInboxRevision,
      );
      if (requestId !== undefined) {
        this.run(
          `INSERT INTO paycheck_review_config_requests
            (household_id, request_id, payload_json, actor_issuer, actor_subject, review_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          payload,
          configuredBy.issuer,
          configuredBy.subject,
          review.id,
          now,
        );
      }
      this.insertAudit(
        householdId,
        grossEvidenceOnly ? "paycheck-review.gross-pay-confirmed" : "paycheck-review.configured",
        "paycheck_review",
        review.id,
        now,
        configuredBy,
      );
      return {
        householdId,
        sourceId,
        inboxRevision: actualInboxRevision + 1,
        planSetupRevision: expectedPlanRevision,
        review,
        configuredAt: existing?.configuredAt ?? now,
        configuredBy: existing?.configuredBy ?? configuredBy,
        updatedAt: now,
        updatedBy: configuredBy,
        replayed: false,
      };
    });
  }

  completePaycheckReview(
    input: CompletePaycheckReviewStorageInput,
  ): CompletePaycheckReviewStorageResult {
    const householdId = required(input.householdId, "Household id");
    const reviewId = required(input.reviewId, "Paycheck review id");
    const expectedPlanRevision = revision(input.expectedPlanRevision, "Expected plan revision");
    const expectedReviewRevision = revision(
      input.expectedReviewRevision,
      "Expected paycheck review revision",
      true,
    );
    const proposalId = required(input.proposalId, "Paycheck proposal id");
    const proposalVersion = revision(input.proposalVersion, "Paycheck proposal version");
    const completedBy = actor(input.actor, "Paycheck review completion actor");
    const requestId = optionalRequestId(input.requestId);
    const payload = canonicalLedgerPayload({
      reviewId,
      expectedPlanRevision,
      expectedReviewRevision,
      proposalId,
      proposalVersion,
    });

    return this.transaction(() => {
      if (requestId !== undefined) {
        const prior = this.queryOne(
          `SELECT payload_json, actor_issuer, actor_subject, review_id, proposal_id
           FROM paycheck_review_completion_requests WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (prior !== undefined) {
          assertSamePaycheckReviewRequest(prior, payload, completedBy);
          const review = this.getPaycheckReview(householdId, text(prior, "review_id"));
          const proposal = this.getPaycheckReviewProposal(householdId, text(prior, "proposal_id"));
          if (review === null || proposal === null)
            throw new Error("Persisted paycheck completion request references missing data.");
          return { review, proposal, replayed: true };
        }
      }
      const plan = this.getHouseholdPlan(householdId);
      if (plan === null || plan.setupRevision !== expectedPlanRevision) {
        throw new PaycheckReviewPlanRevisionConflictError(
          expectedPlanRevision,
          plan?.setupRevision ?? null,
        );
      }
      const stored = this.getPaycheckReview(householdId, reviewId);
      if (stored === null)
        throw new RangeError("Paycheck review does not belong to this household.");
      if (stored.planSetupRevision !== expectedPlanRevision) {
        throw new PaycheckReviewPlanRevisionConflictError(
          expectedPlanRevision,
          stored.planSetupRevision,
        );
      }
      if (!this.isEffectivePostedPaycheckSource(householdId, stored.sourceId)) {
        throw new TypeError("A superseded paycheck review cannot be completed.");
      }
      if (stored.review.revision !== expectedReviewRevision) {
        throw new PaycheckReviewRevisionConflictError(
          expectedReviewRevision,
          stored.review.revision,
        );
      }
      const completed = completePaycheckReviewDomain({
        review: stored.review,
        expectedRevision: expectedReviewRevision,
        proposalId,
        proposalVersion,
      });
      const existingProposal = this.getPaycheckReviewProposal(householdId, proposalId);
      if (existingProposal !== null) throw new TypeError("Paycheck proposal id already exists.");
      const proposalForReview = this.queryOne(
        "SELECT id FROM paycheck_review_proposals WHERE household_id = ? AND source_review_id = ?",
        householdId,
        reviewId,
      );
      if (proposalForReview !== undefined)
        throw new TypeError("Paycheck review already has a proposal.");

      const now = timestamp();
      const updatedReview: StoredPaycheckReview = {
        ...stored,
        review: completed.review,
        updatedAt: now,
        updatedBy: completedBy,
      };
      const proposal: StoredPaycheckReviewProposal = {
        householdId,
        proposal: completed.proposal,
        proposedAt: now,
        proposedBy: completedBy,
      };
      this.run(
        `UPDATE paycheck_reviews
         SET revision = ?, status = ?, review_json = ?, updated_at = ?, updated_by_issuer = ?, updated_by_subject = ?
         WHERE household_id = ? AND id = ? AND revision = ?`,
        completed.review.revision,
        completed.review.status,
        serializePaycheckReview(completed.review),
        now,
        completedBy.issuer,
        completedBy.subject,
        householdId,
        reviewId,
        expectedReviewRevision,
      );
      this.run(
        `INSERT INTO paycheck_review_proposals
          (household_id, id, source_review_id, review_revision, proposal_json, proposed_at, proposed_by_issuer, proposed_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        householdId,
        completed.proposal.id,
        reviewId,
        completed.review.revision,
        serializePaycheckProposal(completed.proposal),
        now,
        completedBy.issuer,
        completedBy.subject,
      );
      if (requestId !== undefined) {
        this.run(
          `INSERT INTO paycheck_review_completion_requests
            (household_id, request_id, payload_json, actor_issuer, actor_subject, review_id, proposal_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          payload,
          completedBy.issuer,
          completedBy.subject,
          reviewId,
          proposalId,
          now,
        );
      }
      this.insertAudit(
        householdId,
        "paycheck-review.completed",
        "paycheck_review",
        reviewId,
        now,
        completedBy,
      );
      return { review: updatedReview, proposal, replayed: false };
    });
  }

  rebasePaycheckReviewStrategy(
    input: RebasePaycheckReviewStrategyInput,
  ): RebasePaycheckReviewStrategyResult {
    const householdId = required(input.householdId, "Household id");
    const reviewId = required(input.reviewId, "Paycheck review id");
    const expectedPlanRevision = revision(input.expectedPlanRevision, "Expected plan revision");
    const expectedReviewRevision = revision(
      input.expectedReviewRevision,
      "Expected paycheck review revision",
    );
    const expectedStrategyRevision = revision(
      input.expectedStrategyRevision,
      "Expected strategy revision",
    );
    const proposalId = required(input.proposalId, "Paycheck proposal id");
    const proposalVersion = revision(input.proposalVersion, "Paycheck proposal version");
    const rebasedBy = actor(input.actor, "Paycheck strategy proposal actor");
    const requestId = optionalRequestId(input.requestId);
    const payload = canonicalLedgerPayload({
      reviewId,
      expectedPlanRevision,
      expectedReviewRevision,
      expectedStrategyRevision,
      proposalId,
      proposalVersion,
      savingsTreatment: input.savingsTreatment ?? null,
    });
    return this.transaction(() => {
      if (requestId !== undefined) {
        const prior = this.queryOne(
          `SELECT payload_json, actor_issuer, actor_subject, review_id, proposal_id
           FROM paycheck_review_strategy_requests WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (prior !== undefined) {
          assertSamePaycheckReviewRequest(prior, payload, rebasedBy);
          const review = this.getPaycheckReview(householdId, text(prior, "review_id"));
          const proposal = this.getPaycheckReviewProposal(householdId, text(prior, "proposal_id"));
          if (review === null || proposal === null)
            throw new Error("Persisted strategy proposal request references missing data.");
          return { review, proposal, replayed: true };
        }
      }
      const plan = this.getHouseholdPlan(householdId);
      if (plan === null || plan.setupRevision !== expectedPlanRevision)
        throw new PaycheckReviewPlanRevisionConflictError(
          expectedPlanRevision,
          plan?.setupRevision ?? null,
        );
      const stored = this.getPaycheckReview(householdId, reviewId);
      if (stored === null)
        throw new RangeError("Paycheck review does not belong to this household.");
      if (stored.planSetupRevision !== expectedPlanRevision)
        throw new PaycheckReviewPlanRevisionConflictError(
          expectedPlanRevision,
          stored.planSetupRevision,
        );
      if (!this.isEffectivePostedPaycheckSource(householdId, stored.sourceId))
        throw new TypeError("A superseded paycheck review cannot be rebased.");
      if (stored.review.revision !== expectedReviewRevision)
        throw new PaycheckReviewRevisionConflictError(
          expectedReviewRevision,
          stored.review.revision,
        );
      if (stored.review.status !== "completed")
        throw new TypeError("Only a completed paycheck review can accept a strategy proposal.");
      const strategy = this.householdStrategy().latestSnapshot(householdId);
      if (strategy === null || strategy.revision !== expectedStrategyRevision)
        throw new PaycheckReviewRevisionConflictError(
          expectedStrategyRevision,
          strategy?.revision ?? null,
        );
      const existingProposal = this.getPaycheckReviewProposal(householdId, proposalId);
      if (existingProposal !== null) throw new TypeError("Paycheck proposal id already exists.");
      const priorStrategyProposal = this.queryAll(
        `SELECT proposal_json FROM paycheck_review_strategy_proposals
         WHERE household_id = ? AND source_review_id = ?`,
        householdId,
        reviewId,
      )
        .map((row) => deserializePaycheckProposal(text(row, "proposal_json")))
        .find((proposal) => proposal.strategyRevision === expectedStrategyRevision);
      if (priorStrategyProposal !== undefined)
        throw new PaycheckStrategyProposalConflictError(reviewId, expectedStrategyRevision);
      const activity = this.getPaycheckActivity(householdId, reviewId);
      const incomeSchedules =
        plan.sourceDraft.incomeSources.status === "not-entered"
          ? []
          : plan.sourceDraft.incomeSources.value.map((source): IncomeSchedule => ({
              incomeSourceId: source.id,
              schedule: source.schedule,
            }));
      const preview = composeHouseholdStrategyPreview({
        period: stored.review.period!,
        availableFunds: stored.review.actualIncome,
        alreadyReserved: stored.review.reservations,
        strategy,
        confirmedBases: [
          {
            incomeSourceId: stored.review.deposit.sourceIncomeId,
            on: stored.review.deposit.confirmedOn,
            basis: "confirmed-net-pay",
            amount: stored.review.actualIncome,
          },
          ...(stored.review.confirmedGrossPay === undefined
            ? []
            : [
                {
                  incomeSourceId: stored.review.deposit.sourceIncomeId,
                  on: stored.review.deposit.confirmedOn,
                  basis: "gross-pay" as const,
                  amount: stored.review.confirmedGrossPay,
                },
              ]),
        ],
        incomeSchedules,
      });
      if (preview.reserved === null || preview.committedCash === null)
        throw new TypeError("The current strategy has unresolved schedule or income bases.");
      const proposal = rebasePaycheckReviewStrategy({
        review: stored.review,
        strategyRevision: expectedStrategyRevision,
        reserved: preview.reserved,
        strategyAllocations: preview.strategyAllocations.map((entry) => {
          if (entry.amount === null)
            throw new TypeError("The current strategy has unresolved allocation amounts.");
          return { ...entry, amount: entry.amount };
        }),
        ...(input.savingsTreatment === undefined
          ? {}
          : { savingsTreatment: input.savingsTreatment }),
        spentSinceDeposit: activity.netSpending,
        proposalId,
        proposalVersion,
      });
      const now = timestamp();
      const storedProposal: StoredPaycheckReviewProposal = {
        householdId,
        proposal,
        proposedAt: now,
        proposedBy: rebasedBy,
      };
      this.run(
        `INSERT INTO paycheck_review_strategy_proposals
          (household_id, id, source_review_id, review_revision, strategy_revision, proposal_json,
           proposed_at, proposed_by_issuer, proposed_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        householdId,
        proposal.id,
        reviewId,
        expectedReviewRevision,
        expectedStrategyRevision,
        serializePaycheckProposal(proposal),
        now,
        rebasedBy.issuer,
        rebasedBy.subject,
      );
      if (requestId !== undefined) {
        this.run(
          `INSERT INTO paycheck_review_strategy_requests
            (household_id, request_id, payload_json, actor_issuer, actor_subject, review_id, proposal_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          payload,
          rebasedBy.issuer,
          rebasedBy.subject,
          reviewId,
          proposal.id,
          now,
        );
      }
      this.insertAudit(
        householdId,
        "paycheck-review.strategy-proposed",
        "paycheck_proposal",
        proposal.id,
        now,
        rebasedBy,
      );
      return { review: stored, proposal: storedProposal, replayed: false };
    });
  }

  getInvestmentBook(householdId: string): InvestmentBook {
    const scopedHouseholdId = required(householdId, "Household id");
    const originalLots = this.getOriginalInvestmentLots(scopedHouseholdId);
    const allocations = this.queryAll(
      `SELECT allocation_json FROM investment_sale_allocations
       WHERE household_id = ? ORDER BY created_at, id`,
      scopedHouseholdId,
    ).map((row) => investmentAllocationFromJson(text(row, "allocation_json")));
    const remaining = projectRemainingInvestmentLots({
      lots: originalLots.map((entry) => entry.lot),
      allocations,
    }).remainingLots;
    const remainingById = new Map<string, InvestmentLotDto>();
    for (const lot of remaining) remainingById.set(lot.id, lot);
    const lots = originalLots.flatMap((stored) => {
      const lot = remainingById.get(stored.lot.id);
      return lot ? [{ ...stored, lot }] : [];
    });
    const activeLotIds = new Set(lots.map((entry) => entry.lot.id));
    return {
      lots,
      quotes: this.queryAll(
        `SELECT id, quote_json, created_at, created_by_issuer, created_by_subject
         FROM investment_quotes WHERE household_id = ? ORDER BY observed_at DESC, id`,
        scopedHouseholdId,
      ).map(investmentQuoteFromRow),
      rules: this.queryAll(
        `SELECT rule_json, revision, created_at, created_by_issuer, created_by_subject, updated_at, updated_by_issuer, updated_by_subject
         FROM investment_rules WHERE household_id = ? ORDER BY updated_at DESC, id`,
        scopedHouseholdId,
      )
        .map(investmentRuleFromRow)
        .filter((entry) => activeLotIds.has(entry.rule.lotId)),
    };
  }

  getOriginalInvestmentLots(householdId: string): readonly StoredInvestmentLot[] {
    const scopedHouseholdId = required(householdId, "Household id");
    return this.queryAll(
      `SELECT lot_json, created_at, created_by_issuer, created_by_subject
       FROM investment_lots WHERE household_id = ? ORDER BY acquired_on, id`,
      scopedHouseholdId,
    ).map(investmentLotFromRow);
  }

  saveInvestmentLot(input: SaveInvestmentLotInput): SaveInvestmentLotResult {
    const householdId = required(input.householdId, "Household id");
    const lotActor = actor(input.actor, "Investment lot actor");
    assertInvestmentLot(input.lot);
    const requestId = optionalRequestId(input.requestId);
    const payload = investmentPayload({ lot: input.lot });
    return this.transaction(() => {
      if (requestId !== undefined) {
        const prior = this.queryOne(
          `SELECT payload_json, actor_issuer, actor_subject, lot_id FROM investment_lot_requests
           WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (prior !== undefined) {
          assertSameInvestmentRequest(prior, payload, lotActor);
          const row = this.queryOne(
            `SELECT lot_json, created_at, created_by_issuer, created_by_subject
             FROM investment_lots WHERE household_id = ? AND id = ?`,
            householdId,
            text(prior, "lot_id"),
          );
          if (row === undefined)
            throw new Error("Investment lot request references a missing lot.");
          return { ...investmentLotFromRow(row), replayed: true };
        }
      }
      if (this.getHousehold(householdId) === undefined)
        throw new RangeError(`Unknown household: ${householdId}.`);
      const prior = this.queryOne(
        `SELECT lot_json, created_at, created_by_issuer, created_by_subject FROM investment_lots
         WHERE household_id = ? AND id = ?`,
        householdId,
        input.lot.id,
      );
      if (prior !== undefined) {
        const existing = investmentLotFromRow(prior);
        if (investmentPayload({ lot: existing.lot }) !== payload)
          throw new InvestmentImmutableConflictError("lot", input.lot.id);
        return { ...existing, replayed: true };
      }
      // Keep every lot and quote for an asset compatible. Checking only one
      // existing lot can miss inconsistent historical observations, and a
      // newly accepted lot must remain evaluable against the asset's quotes.
      const currencyConflict = this.queryOne(
        `SELECT cost_basis_currency AS currency FROM investment_lots
           WHERE household_id = ? AND asset_id = ? AND cost_basis_currency <> ?
         UNION ALL
         SELECT currency FROM investment_quotes
           WHERE household_id = ? AND asset_id = ? AND currency <> ?
         LIMIT 1`,
        householdId,
        input.lot.assetId,
        input.lot.costBasis.currency,
        householdId,
        input.lot.assetId,
        input.lot.costBasis.currency,
      );
      if (currencyConflict !== undefined) {
        throw new TypeError("All lots for an investment asset must use one cost-basis currency.");
      }
      const createdAt = timestamp();
      const stored: StoredInvestmentLot = {
        lot: input.lot,
        createdAt,
        createdBy: lotActor,
      };
      this.run(
        `INSERT INTO investment_lots
          (household_id, id, asset_id, acquired_on, cost_basis_currency, lot_json, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        householdId,
        input.lot.id,
        input.lot.assetId,
        input.lot.acquiredOn,
        input.lot.costBasis.currency,
        serializeInvestmentDto(input.lot),
        createdAt,
        lotActor.issuer,
        lotActor.subject,
      );
      if (requestId !== undefined)
        this.run(
          `INSERT INTO investment_lot_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, lot_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          payload,
          lotActor.issuer,
          lotActor.subject,
          input.lot.id,
          createdAt,
        );
      this.insertAudit(
        householdId,
        "investment-lot.saved",
        "investment_lot",
        input.lot.id,
        createdAt,
        lotActor,
      );
      return { ...stored, replayed: false };
    });
  }

  appendInvestmentQuote(input: AppendInvestmentQuoteInput): AppendInvestmentQuoteResult {
    const householdId = required(input.householdId, "Household id");
    const quoteId = required(input.id, "Investment quote id");
    const quoteActor = actor(input.actor, "Investment quote actor");
    assertInvestmentQuote(input.quote);
    const requestId = optionalRequestId(input.requestId);
    const payload = investmentPayload({ id: quoteId, quote: input.quote });
    return this.transaction(() => {
      if (requestId !== undefined) {
        const receipt = this.queryOne(
          `SELECT payload_json, actor_issuer, actor_subject, quote_id FROM investment_quote_requests
           WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (receipt !== undefined) {
          assertSameInvestmentRequest(receipt, payload, quoteActor);
          const row = this.queryOne(
            `SELECT id, quote_json, created_at, created_by_issuer, created_by_subject
             FROM investment_quotes WHERE household_id = ? AND id = ?`,
            householdId,
            text(receipt, "quote_id"),
          );
          if (row === undefined)
            throw new Error("Investment quote request references a missing quote.");
          return { ...investmentQuoteFromRow(row), replayed: true };
        }
      }
      if (this.getHousehold(householdId) === undefined)
        throw new RangeError(`Unknown household: ${householdId}.`);
      const prior = this.queryOne(
        `SELECT id, quote_json, created_at, created_by_issuer, created_by_subject FROM investment_quotes
         WHERE household_id = ? AND id = ?`,
        householdId,
        quoteId,
      );
      if (prior !== undefined) {
        const existing = investmentQuoteFromRow(prior);
        if (investmentPayload({ id: existing.id, quote: existing.quote }) !== payload)
          throw new InvestmentImmutableConflictError("quote", quoteId);
        return { ...existing, replayed: true };
      }
      const asset = this.queryOne(
        `SELECT cost_basis_currency FROM investment_lots WHERE household_id = ? AND asset_id = ? LIMIT 1`,
        householdId,
        input.quote.assetId,
      );
      if (asset === undefined)
        throw new RangeError("Investment quote asset has no household-scoped immutable lot.");
      assertInvestmentQuote(input.quote, input.quote.assetId, text(asset, "cost_basis_currency"));
      const createdAt = timestamp();
      const stored: InvestmentQuoteObservation = {
        id: quoteId,
        quote: input.quote,
        createdAt,
        createdBy: quoteActor,
      };
      this.run(
        `INSERT INTO investment_quotes
          (household_id, id, asset_id, observed_at, currency, source, delayed, quote_json, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        householdId,
        quoteId,
        input.quote.assetId,
        input.quote.observedAt,
        input.quote.unitPrice.currency,
        input.quote.source,
        input.quote.delayed ? 1 : 0,
        serializeInvestmentDto(input.quote),
        createdAt,
        quoteActor.issuer,
        quoteActor.subject,
      );
      if (requestId !== undefined)
        this.run(
          `INSERT INTO investment_quote_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, quote_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          payload,
          quoteActor.issuer,
          quoteActor.subject,
          quoteId,
          createdAt,
        );
      this.insertAudit(
        householdId,
        "investment-quote.appended",
        "investment_quote",
        quoteId,
        createdAt,
        quoteActor,
      );
      this.reconcileHouseholdInvestmentReviews(householdId, Date.parse(createdAt));
      return { ...stored, replayed: false };
    });
  }

  saveSellRule(input: SaveSellRuleInput): SaveSellRuleResult {
    const householdId = required(input.householdId, "Household id");
    const ruleActor = actor(input.actor, "Investment rule actor");
    assertSellRule(input.rule);
    const expectedRevision = revision(
      input.expectedRevision,
      "Expected investment rule revision",
      true,
    );
    const requestId = optionalRequestId(input.requestId);
    const payload = investmentPayload({ rule: input.rule, expectedRevision });
    return this.transaction(() => {
      if (requestId !== undefined) {
        const receipt = this.queryOne(
          `SELECT payload_json, actor_issuer, actor_subject, rule_id, result_revision, result_json FROM investment_rule_requests
           WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (receipt !== undefined) {
          assertSameInvestmentRequest(receipt, payload, ruleActor);
          return {
            ...deserializeStoredInvestmentRule(text(receipt, "result_json")),
            replayed: true,
          };
        }
      }
      const lot = this.queryOne(
        `SELECT asset_id, cost_basis_currency FROM investment_lots WHERE household_id = ? AND id = ?`,
        householdId,
        input.rule.lotId,
      );
      if (lot === undefined)
        throw new RangeError("Investment rule lot does not belong to this household.");
      if (
        !this.getInvestmentBook(householdId).lots.some((entry) => entry.lot.id === input.rule.lotId)
      )
        throw new RangeError("Investment rule lot has no remaining shares.");
      if (
        (input.rule.kind === "price-above" || input.rule.kind === "price-below") &&
        input.rule.threshold.currency !== text(lot, "cost_basis_currency")
      ) {
        throw new TypeError(
          "Investment price rule threshold currency must match the lot cost-basis currency.",
        );
      }
      const prior = this.queryOne(
        `SELECT rule_json, revision, created_at, created_by_issuer, created_by_subject, updated_at, updated_by_issuer, updated_by_subject
         FROM investment_rules WHERE household_id = ? AND id = ?`,
        householdId,
        input.rule.id,
      );
      const existing = prior === undefined ? null : investmentRuleFromRow(prior);
      const actualRevision = existing?.revision ?? null;
      if ((actualRevision ?? 0) !== expectedRevision)
        throw new InvestmentRuleRevisionConflictError(expectedRevision, actualRevision);
      const nextRevision = expectedRevision + 1;
      const now = timestamp();
      const stored: StoredSellRule = {
        rule: input.rule,
        revision: nextRevision,
        createdAt: existing?.createdAt ?? now,
        createdBy: existing?.createdBy ?? ruleActor,
        updatedAt: now,
        updatedBy: ruleActor,
      };
      if (existing === null)
        this.run(
          `INSERT INTO investment_rules
          (household_id, id, lot_id, asset_id, revision, rule_json, created_at, created_by_issuer, created_by_subject, updated_at, updated_by_issuer, updated_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          input.rule.id,
          input.rule.lotId,
          text(lot, "asset_id"),
          nextRevision,
          serializeInvestmentDto(input.rule),
          now,
          ruleActor.issuer,
          ruleActor.subject,
          now,
          ruleActor.issuer,
          ruleActor.subject,
        );
      else
        this.run(
          `UPDATE investment_rules SET lot_id = ?, asset_id = ?, revision = ?, rule_json = ?, updated_at = ?, updated_by_issuer = ?, updated_by_subject = ?
         WHERE household_id = ? AND id = ? AND revision = ?`,
          input.rule.lotId,
          text(lot, "asset_id"),
          nextRevision,
          serializeInvestmentDto(input.rule),
          now,
          ruleActor.issuer,
          ruleActor.subject,
          householdId,
          input.rule.id,
          expectedRevision,
        );
      if (requestId !== undefined)
        this.run(
          `INSERT INTO investment_rule_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, rule_id, result_revision, result_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          payload,
          ruleActor.issuer,
          ruleActor.subject,
          input.rule.id,
          nextRevision,
          serializeInvestmentDto(stored),
          now,
        );
      this.insertAudit(
        householdId,
        "investment-rule.saved",
        "investment_rule",
        input.rule.id,
        now,
        ruleActor,
      );
      this.reconcileHouseholdInvestmentReviews(householdId, Date.parse(now));
      return { ...stored, replayed: false };
    });
  }

  listInvestmentDecisions(householdId: string): readonly StoredInvestmentDecision[] {
    const scopedHouseholdId = required(householdId, "Household id");
    return this.queryAll(
      `SELECT decision_json, recorded_by_issuer, recorded_by_subject
       FROM investment_decisions WHERE household_id = ? ORDER BY recorded_at DESC, id`,
      scopedHouseholdId,
    ).map(investmentDecisionFromRow);
  }

  recordInvestmentDecision(input: RecordInvestmentDecisionInput): RecordInvestmentDecisionResult {
    const { actor: decisionActorInput, maxQuoteAgeSeconds, clock, ...publicInput } = input;
    const request = parseRecordInvestmentDecisionRequest(publicInput);
    const decisionActor = actor(decisionActorInput, "Investment decision actor");
    assertDecisionMaxQuoteAge(maxQuoteAgeSeconds);
    const payload = investmentPayload(request);

    return this.transaction(() => {
      if (this.getHousehold(request.householdId) === undefined) {
        throw new RangeError(`Unknown household: ${request.householdId}.`);
      }

      const receipt = this.queryOne(
        `SELECT payload_json, actor_issuer, actor_subject, decision_id
         FROM investment_decision_requests WHERE household_id = ? AND request_id = ?`,
        request.householdId,
        request.requestId,
      );
      if (receipt !== undefined) {
        assertSameInvestmentRequest(receipt, payload, decisionActor);
        const row = this.queryOne(
          `SELECT decision_json, recorded_by_issuer, recorded_by_subject
           FROM investment_decisions WHERE household_id = ? AND id = ?`,
          request.householdId,
          text(receipt, "decision_id"),
        );
        if (row === undefined)
          throw new Error("Investment decision request references a missing decision.");
        return { ...investmentDecisionFromRow(row), replayed: true };
      }

      const prior = this.queryOne(
        `SELECT decision_json, recorded_by_issuer, recorded_by_subject
         FROM investment_decisions WHERE household_id = ? AND id = ?`,
        request.householdId,
        request.id,
      );
      if (prior !== undefined) {
        throw new InvestmentDecisionEvidenceConflictError("Investment decision id already exists.");
      }

      const now = trustedDecisionTimestamp(clock);

      const ruleRow = this.queryOne(
        `SELECT rule_json, revision FROM investment_rules WHERE household_id = ? AND id = ?`,
        request.householdId,
        request.ruleId,
      );
      if (ruleRow === undefined) {
        throw new InvestmentDecisionEvidenceConflictError(
          "Investment decision rule is not available in this household.",
        );
      }
      const storedRule = deserializeInvestmentDto(
        text(ruleRow, "rule_json"),
        "rule",
      ) as SellRuleDto;
      assertSellRule(storedRule);
      const actualRuleRevision = revision(ruleRow.revision, "Persisted investment rule revision");
      if (actualRuleRevision !== request.expectedRuleRevision) {
        throw new InvestmentDecisionEvidenceConflictError(
          "Investment decision rule revision is no longer current.",
        );
      }

      const lot = this.getInvestmentBook(request.householdId).lots.find(
        (entry) => entry.lot.id === storedRule.lotId,
      )?.lot;
      if (lot === undefined) {
        throw new InvestmentDecisionEvidenceConflictError(
          "Investment decision lot has no remaining shares in this household.",
        );
      }

      const newestQuote = selectNewestEligibleInvestmentQuote(
        this.queryAll(
          `SELECT id, quote_json, created_at, created_by_issuer, created_by_subject
           FROM investment_quotes WHERE household_id = ? AND asset_id = ?`,
          request.householdId,
          lot.assetId,
        ).map(investmentQuoteFromRow),
        now,
      );
      if (request.quoteId !== (newestQuote?.id ?? null)) {
        throw new InvestmentDecisionEvidenceConflictError(
          "Investment decision quote evidence is no longer current.",
        );
      }

      const decision = createInvestmentDecision({
        id: request.id,
        ruleRevision: actualRuleRevision,
        quoteId: request.quoteId,
        choice: request.choice,
        note: request.note,
        recordedAt: now,
        lot,
        rule: storedRule,
        quote: newestQuote?.quote,
        maxQuoteAgeSeconds,
      });
      const stored: StoredInvestmentDecision = {
        decision,
        recordedBy: decisionActor,
      };
      this.run(
        `INSERT INTO investment_decisions
          (household_id, id, rule_id, rule_revision, quote_id, recorded_at, decision_json, recorded_by_issuer, recorded_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.id,
        request.ruleId,
        actualRuleRevision,
        request.quoteId,
        now,
        serializeInvestmentDto(decision),
        decisionActor.issuer,
        decisionActor.subject,
      );
      this.run(
        `INSERT INTO investment_decision_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, decision_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.requestId,
        payload,
        decisionActor.issuer,
        decisionActor.subject,
        request.id,
        now,
      );
      this.insertAudit(
        request.householdId,
        "investment-decision.recorded",
        "investment_decision",
        request.id,
        now,
        decisionActor,
      );
      this.reconcileHouseholdInvestmentReviews(request.householdId, Date.parse(now));
      return { ...stored, replayed: false };
    });
  }

  listTaxLotMetadata(householdId: string): readonly StoredTaxLotMetadata[] {
    const scopedHouseholdId = required(householdId, "Household id");
    const metadata = this.queryAll(
      `SELECT entry.metadata_json, entry.revision, entry.created_at, entry.created_by_issuer, entry.created_by_subject
       FROM tax_lot_metadata_revisions AS entry
       INNER JOIN (
         SELECT lot_id, MAX(revision) AS revision
         FROM tax_lot_metadata_revisions
         WHERE household_id = ?
         GROUP BY lot_id
       ) AS current
         ON current.lot_id = entry.lot_id AND current.revision = entry.revision
       WHERE entry.household_id = ?
       ORDER BY entry.lot_id`,
      scopedHouseholdId,
      scopedHouseholdId,
    ).map(taxLotMetadataFromRow);
    const latestAllocationAt = new Map<string, number>();
    for (const row of this.queryAll(
      `SELECT lot_id, created_at FROM investment_sale_allocations WHERE household_id = ?`,
      scopedHouseholdId,
    )) {
      const lotId = text(row, "lot_id");
      const createdAt = Date.parse(text(row, "created_at"));
      if (!Number.isSafeInteger(createdAt)) throw new Error("Invalid sale allocation timestamp.");
      latestAllocationAt.set(lotId, Math.max(latestAllocationAt.get(lotId) ?? -1, createdAt));
    }
    return metadata.filter((entry) => {
      const allocationAt = latestAllocationAt.get(entry.metadata.lotId);
      return allocationAt === undefined || Date.parse(entry.createdAt) >= allocationAt;
    });
  }

  saveTaxLotMetadata(input: SaveTaxLotMetadataInput): SaveTaxLotMetadataResult {
    const { actor: metadataActorInput, ...publicInput } = input;
    const request = parseSaveTaxLotMetadataRequest(publicInput);
    const metadataActor = actor(metadataActorInput, "Tax-lot metadata actor");
    const payload = investmentPayload(request);

    return this.transaction(() => {
      if (this.getHousehold(request.householdId) === undefined) {
        throw new RangeError(`Unknown household: ${request.householdId}.`);
      }
      const receipt = this.queryOne(
        `SELECT payload_json, actor_issuer, actor_subject, lot_id, result_revision
         FROM tax_lot_metadata_requests WHERE household_id = ? AND request_id = ?`,
        request.householdId,
        request.requestId,
      );
      if (receipt !== undefined) {
        assertSameInvestmentRequest(receipt, payload, metadataActor);
        const row = this.queryOne(
          `SELECT metadata_json, revision, created_at, created_by_issuer, created_by_subject
           FROM tax_lot_metadata_revisions WHERE household_id = ? AND lot_id = ? AND revision = ?`,
          request.householdId,
          text(receipt, "lot_id"),
          revision(receipt.result_revision, "Persisted tax-lot metadata receipt revision"),
        );
        if (row === undefined)
          throw new Error("Tax-lot metadata request references a missing revision.");
        return { ...taxLotMetadataFromRow(row), replayed: true };
      }

      const lotRow = this.queryOne(
        `SELECT lot_json FROM investment_lots WHERE household_id = ? AND id = ?`,
        request.householdId,
        request.metadata.lotId,
      );
      if (lotRow === undefined)
        throw new RangeError("Tax-lot metadata lot does not belong to this household.");
      const lot = deserializeInvestmentDto(text(lotRow, "lot_json"), "lot") as InvestmentLotDto;
      assertInvestmentLot(lot);
      const allocations = this.queryAll(
        `SELECT allocation_json FROM investment_sale_allocations WHERE household_id = ? AND lot_id = ?`,
        request.householdId,
        request.metadata.lotId,
      ).map((row) => investmentAllocationFromJson(text(row, "allocation_json")));
      const activeLot = projectRemainingInvestmentLots({ lots: [lot], allocations })
        .remainingLots[0];
      if (!activeLot) throw new RangeError("Tax-lot metadata lot has no remaining shares.");

      const accountRow = this.queryOne(
        `SELECT currency FROM accounts WHERE household_id = ? AND id = ?`,
        request.householdId,
        request.metadata.accountId,
      );
      if (accountRow === undefined)
        throw new RangeError("Tax-lot metadata account does not belong to this household.");
      const accountCurrency = currency(text(accountRow, "currency"));
      if (
        request.metadata.adjustedCostBasis.currency !== activeLot.costBasis.currency ||
        request.metadata.adjustedCostBasis.currency !== accountCurrency
      ) {
        throw new TypeError(
          "Tax-lot metadata adjusted basis currency must match its immutable lot and account.",
        );
      }

      const prior = this.queryOne(
        `SELECT MAX(revision) AS revision FROM tax_lot_metadata_revisions WHERE household_id = ? AND lot_id = ?`,
        request.householdId,
        request.metadata.lotId,
      );
      const actualRevision =
        prior?.revision === null || prior === undefined
          ? null
          : revision(prior.revision, "Persisted tax-lot metadata revision");
      if ((actualRevision ?? 0) !== request.expectedRevision) {
        throw new TaxLotMetadataRevisionConflictError(request.expectedRevision, actualRevision);
      }
      const nextRevision = request.expectedRevision + 1;
      const now = timestamp();
      const stored: StoredTaxLotMetadata = {
        metadata: request.metadata,
        revision: nextRevision,
        createdAt: now,
        createdBy: metadataActor,
      };
      this.run(
        `INSERT INTO tax_lot_metadata_revisions
          (household_id, lot_id, revision, account_id, asset_tax_profile, adjusted_basis_currency, metadata_json, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.metadata.lotId,
        nextRevision,
        request.metadata.accountId,
        request.metadata.assetTaxProfile,
        request.metadata.adjustedCostBasis.currency,
        serializeInvestmentDto(request.metadata),
        now,
        metadataActor.issuer,
        metadataActor.subject,
      );
      this.run(
        `INSERT INTO tax_lot_metadata_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, lot_id, result_revision, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.requestId,
        payload,
        metadataActor.issuer,
        metadataActor.subject,
        request.metadata.lotId,
        nextRevision,
        now,
      );
      this.insertAudit(
        request.householdId,
        "tax-lot-metadata.saved",
        "tax_lot_metadata",
        request.metadata.lotId,
        now,
        metadataActor,
      );
      return { ...stored, replayed: false };
    });
  }

  listTaxAssumptions(householdId: string): readonly StoredTaxAssumptions[] {
    const scoped = required(householdId, "Household id");
    return this.queryAll(
      `SELECT entry.household_id, entry.assumptions_json, entry.revision,
              entry.recorded_at, entry.recorded_by_issuer, entry.recorded_by_subject
       FROM tax_assumption_revisions AS entry
       INNER JOIN (
         SELECT assumption_id, MAX(revision) AS revision
         FROM tax_assumption_revisions WHERE household_id = ? GROUP BY assumption_id
       ) AS current ON current.assumption_id = entry.assumption_id AND current.revision = entry.revision
       WHERE entry.household_id = ? ORDER BY entry.assumption_id`,
      scoped,
      scoped,
    ).map(taxAssumptionsFromRow);
  }

  listTaxAssumptionRevisions(householdId: string, id: string): readonly StoredTaxAssumptions[] {
    const scoped = required(householdId, "Household id");
    const assumptionId = required(id, "Tax assumption id");
    return this.queryAll(
      `SELECT household_id, assumptions_json, revision, recorded_at, recorded_by_issuer, recorded_by_subject
       FROM tax_assumption_revisions WHERE household_id = ? AND assumption_id = ? ORDER BY revision`,
      scoped,
      assumptionId,
    ).map(taxAssumptionsFromRow);
  }

  saveTaxAssumptions(input: SaveTaxAssumptionsInput): SaveTaxAssumptionsResult {
    const { actor: actorInput, ...publicInput } = input;
    const request = parseSaveTaxAssumptionsRequest(publicInput);
    const saveActor = actor(actorInput, "Tax assumptions actor");
    const payload = taxAssumptionsPayload(request);
    return this.transaction(() => {
      if (this.getHousehold(request.householdId) === undefined) {
        throw new RangeError(`Unknown household: ${request.householdId}.`);
      }
      const receipt = this.queryOne(
        `SELECT payload_json, actor_issuer, actor_subject, assumption_id, result_revision
         FROM tax_assumption_requests WHERE household_id = ? AND request_id = ?`,
        request.householdId,
        request.requestId,
      );
      if (receipt !== undefined) {
        assertSameTaxAssumptionsRequest(receipt, payload, saveActor);
        const row = this.queryOne(
          `SELECT household_id, assumptions_json, revision, recorded_at, recorded_by_issuer, recorded_by_subject
           FROM tax_assumption_revisions WHERE household_id = ? AND assumption_id = ? AND revision = ?`,
          request.householdId,
          text(receipt, "assumption_id"),
          revision(receipt.result_revision, "Persisted tax assumptions receipt revision"),
        );
        if (row === undefined)
          throw new Error("Tax assumptions request references a missing revision.");
        return { ...taxAssumptionsFromRow(row), replayed: true };
      }

      const assumption = request.assumptions;
      const accountIds = assumption.accountIds;
      for (const accountId of accountIds) {
        const accountRow = this.queryOne(
          `SELECT kind FROM accounts WHERE household_id = ? AND id = ?`,
          request.householdId,
          accountId,
        );
        if (accountRow === undefined)
          throw new RangeError("Tax assumptions account does not belong to this household.");
        if (text(accountRow, "kind") !== "investment")
          throw new TypeError("Tax assumptions accounts must be investment accounts.");
      }
      const prior = this.queryOne(
        `SELECT MAX(revision) AS revision FROM tax_assumption_revisions WHERE household_id = ? AND assumption_id = ?`,
        request.householdId,
        assumption.id,
      );
      const actualRevision =
        prior?.revision === null || prior === undefined
          ? null
          : revision(prior.revision, "Persisted tax assumptions revision");
      if ((actualRevision ?? 0) !== request.expectedRevision) {
        throw new TaxAssumptionsRevisionConflictError(request.expectedRevision, actualRevision);
      }
      if (actualRevision !== null) {
        const latest = this.queryOne(
          `SELECT status FROM tax_assumption_revisions WHERE household_id = ? AND assumption_id = ? AND revision = ?`,
          request.householdId,
          assumption.id,
          actualRevision,
        );
        if (
          latest !== undefined &&
          text(latest, "status") === "approved" &&
          assumption.status === "draft"
        ) {
          throw new TypeError(
            "An approved tax assumption set cannot be silently demoted to draft.",
          );
        }
      }
      if (assumption.status === "approved") {
        const candidates = this.queryAll(
          `SELECT r.assumption_id, r.assumptions_json, r.effective_from, r.effective_through
           FROM tax_assumption_revisions r
           INNER JOIN (SELECT assumption_id, MAX(revision) revision FROM tax_assumption_revisions WHERE household_id = ? GROUP BY assumption_id) c
             ON c.assumption_id = r.assumption_id AND c.revision = r.revision
           WHERE r.household_id = ? AND r.status = 'approved' AND r.asset_tax_profile = ? AND r.assumption_id <> ?`,
          request.householdId,
          request.householdId,
          assumption.assetTaxProfile,
          assumption.id,
        );
        for (const candidate of candidates) {
          const candidateThrough = nullableText(candidate, "effective_through");
          if (
            dateRangesOverlap(
              assumption.effectiveFrom,
              assumption.effectiveThrough,
              text(candidate, "effective_from"),
              candidateThrough ?? null,
            )
          ) {
            const candidateAccounts = this.queryAll(
              `SELECT account_id FROM tax_assumption_accounts WHERE household_id = ? AND assumption_id = ? AND revision = (SELECT MAX(revision) FROM tax_assumption_revisions WHERE household_id = ? AND assumption_id = ?)`,
              request.householdId,
              text(candidate, "assumption_id"),
              request.householdId,
              text(candidate, "assumption_id"),
            ).map((row) => text(row, "account_id"));
            if (candidateAccounts.some((accountId) => accountIds.includes(accountId)))
              throw new TaxAssumptionsOverlapError();
          }
        }
      }
      const nextRevision = request.expectedRevision + 1;
      const now = timestamp();
      const stored: StoredTaxAssumptions = {
        householdId: request.householdId,
        assumptions: assumption,
        revision: nextRevision,
        recordedAt: now,
        recordedBy: saveActor,
      };
      this.run(
        `INSERT INTO tax_assumption_revisions (household_id, assumption_id, revision, effective_from, effective_through, status, asset_tax_profile, assumptions_json, recorded_at, recorded_by_issuer, recorded_by_subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        assumption.id,
        nextRevision,
        assumption.effectiveFrom,
        assumption.effectiveThrough,
        assumption.status,
        assumption.assetTaxProfile,
        serializeTaxAssumptions(assumption),
        now,
        saveActor.issuer,
        saveActor.subject,
      );
      for (const accountId of accountIds)
        this.run(
          `INSERT INTO tax_assumption_accounts (household_id, assumption_id, revision, account_id) VALUES (?, ?, ?, ?)`,
          request.householdId,
          assumption.id,
          nextRevision,
          accountId,
        );
      this.run(
        `INSERT INTO tax_assumption_requests (household_id, request_id, payload_json, actor_issuer, actor_subject, assumption_id, result_revision, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.requestId,
        payload,
        saveActor.issuer,
        saveActor.subject,
        assumption.id,
        nextRevision,
        now,
      );
      this.insertAudit(
        request.householdId,
        "tax-assumptions.saved",
        "tax_assumptions",
        assumption.id,
        now,
        saveActor,
      );
      return { ...stored, replayed: false };
    });
  }

  listMortgageStatements(householdId: string): readonly StoredMortgageStatement[] {
    const scopedHouseholdId = required(householdId, "Household id");
    return this.queryAll(
      `SELECT entry.statement_json, entry.revision, entry.created_at, entry.created_by_issuer, entry.created_by_subject
       FROM mortgage_statement_revisions AS entry
       INNER JOIN (
         SELECT mortgage_id, MAX(revision) AS revision
         FROM mortgage_statement_revisions
         WHERE household_id = ?
         GROUP BY mortgage_id
       ) AS current
         ON current.mortgage_id = entry.mortgage_id AND current.revision = entry.revision
       WHERE entry.household_id = ?
       ORDER BY entry.mortgage_id`,
      scopedHouseholdId,
      scopedHouseholdId,
    ).map(mortgageStatementFromRow);
  }

  saveMortgageStatement(input: SaveMortgageStatementInput): SaveMortgageStatementResult {
    const { actor: statementActorInput, ...publicInput } = input;
    const request = parseSaveMortgageStatementRequest(publicInput);
    const statementActor = actor(statementActorInput, "Mortgage statement actor");
    const payload = mortgageStatementPayload(request);

    return this.transaction(() => {
      const receipt = this.queryOne(
        `SELECT payload_json, actor_issuer, actor_subject, mortgage_id, result_revision
         FROM mortgage_statement_requests WHERE household_id = ? AND request_id = ?`,
        request.householdId,
        request.requestId,
      );
      if (receipt !== undefined) {
        assertSameMortgageStatementRequest(receipt, payload, statementActor);
        const row = this.queryOne(
          `SELECT statement_json, revision, created_at, created_by_issuer, created_by_subject
           FROM mortgage_statement_revisions
           WHERE household_id = ? AND mortgage_id = ? AND revision = ?`,
          request.householdId,
          text(receipt, "mortgage_id"),
          revision(receipt.result_revision, "Persisted mortgage statement receipt revision"),
        );
        if (row === undefined)
          throw new Error("Mortgage statement request references a missing revision.");
        return { ...mortgageStatementFromRow(row), replayed: true };
      }

      const plan = this.getHouseholdPlan(request.householdId);
      if (plan === null || plan.setupRevision !== request.statement.planSetupRevision) {
        throw new MortgageStatementPlanRevisionConflictError(
          request.statement.planSetupRevision,
          plan?.setupRevision ?? null,
        );
      }

      const accountRow = this.queryOne(
        `SELECT currency, kind FROM accounts WHERE household_id = ? AND id = ?`,
        request.householdId,
        request.statement.accountId,
      );
      if (accountRow === undefined)
        throw new RangeError("Mortgage statement account does not belong to this household.");
      const accountKind = text(accountRow, "kind");
      if (accountKind !== "credit" && accountKind !== "liability") {
        throw new TypeError("Mortgage statement account must be a credit or liability account.");
      }
      if (request.statement.principal.currency !== currency(text(accountRow, "currency"))) {
        throw new TypeError("Mortgage statement principal currency must match its account.");
      }

      const obligation =
        plan.sourceDraft.obligations.status === "not-entered"
          ? undefined
          : plan.sourceDraft.obligations.value.find(
              (candidate) => candidate.id === request.statement.obligationId,
            );
      if (obligation === undefined) {
        throw new RangeError(
          "Mortgage statement obligation does not belong to the completed household plan.",
        );
      }
      if (obligation.schedule.kind !== "monthly") {
        throw new TypeError(
          "Mortgage statement requires a monthly linked obligation for the first fixed-rate model.",
        );
      }
      if (
        scheduledDatesBetween(
          obligation.schedule,
          request.statement.nextPaymentOn,
          request.statement.nextPaymentOn,
        ).length !== 1
      ) {
        throw new TypeError(
          "Mortgage statement next payment date must match the linked monthly obligation schedule.",
        );
      }
      if (
        request.statement.totalMonthlyPayment !== null &&
        obligation.amount.status !== "not-entered"
      ) {
        if (request.statement.totalMonthlyPayment.currency !== obligation.amount.value.currency) {
          throw new TypeError(
            "Mortgage statement total monthly payment currency must match the linked obligation.",
          );
        }
      }

      const currentLinks = this.queryAll(
        `SELECT entry.mortgage_id, entry.account_id, entry.obligation_id
         FROM mortgage_statement_revisions AS entry
         INNER JOIN (
           SELECT mortgage_id, MAX(revision) AS revision
           FROM mortgage_statement_revisions
           WHERE household_id = ?
           GROUP BY mortgage_id
         ) AS current
           ON current.mortgage_id = entry.mortgage_id AND current.revision = entry.revision
         WHERE entry.household_id = ? AND entry.mortgage_id <> ?`,
        request.householdId,
        request.householdId,
        request.statement.id,
      );
      if (
        currentLinks.some(
          (link) =>
            text(link, "account_id") === request.statement.accountId ||
            text(link, "obligation_id") === request.statement.obligationId,
        )
      ) {
        throw new TypeError(
          "Mortgage statement account or obligation is already linked to a different mortgage.",
        );
      }

      const prior = this.queryOne(
        `SELECT MAX(revision) AS revision
         FROM mortgage_statement_revisions WHERE household_id = ? AND mortgage_id = ?`,
        request.householdId,
        request.statement.id,
      );
      const actualRevision =
        prior === undefined || prior.revision === null
          ? null
          : revision(prior.revision, "Persisted mortgage statement revision");
      if ((actualRevision ?? 0) !== request.expectedRevision) {
        throw new MortgageStatementRevisionConflictError(request.expectedRevision, actualRevision);
      }

      const nextRevision = request.expectedRevision + 1;
      const now = timestamp();
      const stored: StoredMortgageStatement = {
        statement: request.statement,
        revision: nextRevision,
        createdAt: now,
        createdBy: statementActor,
      };
      this.run(
        `INSERT INTO mortgage_statement_revisions
          (household_id, mortgage_id, revision, account_id, obligation_id, plan_setup_revision, currency,
           statement_json, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.statement.id,
        nextRevision,
        request.statement.accountId,
        request.statement.obligationId,
        request.statement.planSetupRevision,
        request.statement.principal.currency,
        serializeMortgageStatement(request.statement),
        now,
        statementActor.issuer,
        statementActor.subject,
      );
      this.run(
        `INSERT INTO mortgage_statement_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, mortgage_id, result_revision, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.requestId,
        payload,
        statementActor.issuer,
        statementActor.subject,
        request.statement.id,
        nextRevision,
        now,
      );
      this.insertAudit(
        request.householdId,
        "mortgage-statement.saved",
        "mortgage_statement",
        request.statement.id,
        now,
        statementActor,
      );
      return { ...stored, replayed: false };
    });
  }

  listMortgageTerms(householdId: string): readonly StoredMortgageTerms[] {
    const scopedHouseholdId = required(householdId, "Household id");
    return this.queryAll(
      `SELECT entry.terms_json, entry.revision, entry.created_at, entry.created_by_issuer, entry.created_by_subject
       FROM mortgage_terms_revisions AS entry
       INNER JOIN (
         SELECT mortgage_id, MAX(revision) AS revision
         FROM mortgage_terms_revisions WHERE household_id = ? GROUP BY mortgage_id
       ) AS current ON current.mortgage_id = entry.mortgage_id AND current.revision = entry.revision
       WHERE entry.household_id = ? ORDER BY entry.mortgage_id`,
      scopedHouseholdId,
      scopedHouseholdId,
    ).map(mortgageTermsFromRow);
  }

  listCreditCardStatements(householdId: string): readonly StoredCreditCardStatement[] {
    return new CreditCardStatementStore(this.database, {
      transaction: <T>(work: () => T) => this.transaction(work),
      timestamp,
      audit: (householdId, action, entityType, entityId, createdAt, saveActor) =>
        this.insertAudit(householdId, action, entityType, entityId, createdAt, saveActor),
    }).list(householdId);
  }

  saveCreditCardStatement(input: SaveCreditCardStatementInput): SaveCreditCardStatementResult {
    return new CreditCardStatementStore(this.database, {
      transaction: <T>(work: () => T) => this.transaction(work),
      timestamp,
      audit: (householdId, action, entityType, entityId, createdAt, saveActor) =>
        this.insertAudit(householdId, action, entityType, entityId, createdAt, saveActor),
    }).save(input);
  }

  saveMortgageTerms(input: SaveMortgageTermsInput): SaveMortgageTermsResult {
    const { actor: termsActorInput, ...publicInput } = input;
    const request = parseSaveMortgageTermsRequest(publicInput);
    const termsActor = actor(termsActorInput, "Mortgage terms actor");
    const payload = mortgageTermsPayload(request);
    return this.transaction(() => {
      const receipt = this.queryOne(
        `SELECT payload_json, actor_issuer, actor_subject, mortgage_id, result_revision
         FROM mortgage_terms_requests WHERE household_id = ? AND request_id = ?`,
        request.householdId,
        request.requestId,
      );
      if (receipt !== undefined) {
        assertSameMortgageTermsRequest(receipt, payload, termsActor);
        const row = this.queryOne(
          `SELECT terms_json, revision, created_at, created_by_issuer, created_by_subject
           FROM mortgage_terms_revisions WHERE household_id = ? AND mortgage_id = ? AND revision = ?`,
          request.householdId,
          text(receipt, "mortgage_id"),
          revision(receipt.result_revision, "Persisted mortgage terms receipt revision"),
        );
        if (row === undefined)
          throw new Error("Mortgage terms request references a missing revision.");
        return { ...mortgageTermsFromRow(row), replayed: true };
      }

      const statement = this.queryOne(
        `SELECT revision, account_id, currency FROM mortgage_statement_revisions
         WHERE household_id = ? AND mortgage_id = ? ORDER BY revision DESC LIMIT 1`,
        request.householdId,
        request.terms.mortgageId,
      );
      if (statement === undefined) throw new MortgageTermsStatementConflictError();
      const currentStatementRevision = revision(
        statement.revision,
        "Current mortgage statement revision",
      );
      if (currentStatementRevision !== request.terms.statementRevision) {
        throw new MortgageTermsStatementConflictError(
          "Mortgage terms reference a stale mortgage statement revision.",
        );
      }
      if (text(statement, "account_id") !== request.terms.accountId) {
        throw new MortgageTermsStatementConflictError(
          "Mortgage terms account must match the referenced statement.",
        );
      }
      if (currency(text(statement, "currency")) !== request.terms.currency) {
        throw new MortgageTermsStatementConflictError(
          "Mortgage terms currency must match the referenced statement.",
        );
      }

      const prior = this.queryOne(
        `SELECT MAX(revision) AS revision FROM mortgage_terms_revisions WHERE household_id = ? AND mortgage_id = ?`,
        request.householdId,
        request.terms.mortgageId,
      );
      const actualRevision =
        prior === undefined || prior.revision === null
          ? null
          : revision(prior.revision, "Persisted mortgage terms revision");
      if ((actualRevision ?? 0) !== request.expectedRevision) {
        throw new MortgageTermsRevisionConflictError(request.expectedRevision, actualRevision);
      }
      const nextRevision = request.expectedRevision + 1;
      const now = timestamp();
      const stored: StoredMortgageTerms = {
        terms: request.terms,
        revision: nextRevision,
        createdAt: now,
        createdBy: termsActor,
      };
      this.run(
        `INSERT INTO mortgage_terms_revisions
          (household_id, mortgage_id, revision, statement_revision, account_id, currency, terms_json, created_at, created_by_issuer, created_by_subject)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.terms.mortgageId,
        nextRevision,
        request.terms.statementRevision,
        request.terms.accountId,
        request.terms.currency,
        serializeMortgageTerms(request.terms),
        now,
        termsActor.issuer,
        termsActor.subject,
      );
      this.run(
        `INSERT INTO mortgage_terms_requests
          (household_id, request_id, payload_json, actor_issuer, actor_subject, mortgage_id, result_revision, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        request.householdId,
        request.requestId,
        payload,
        termsActor.issuer,
        termsActor.subject,
        request.terms.mortgageId,
        nextRevision,
        now,
      );
      this.insertAudit(
        request.householdId,
        "mortgage-terms.saved",
        "mortgage_terms",
        request.terms.mortgageId,
        now,
        termsActor,
      );
      return { ...stored, replayed: false };
    });
  }

  importLedger(input: ImportLedgerInput): LedgerImportResult {
    const householdId = required(input.householdId, "Household id");
    const importActor = actor(input.actor, "Ledger import actor");
    const requestId = optionalRequestId(input.requestId);
    if (
      !Array.isArray(input.transactions) ||
      input.transactions.length > MAX_LEDGER_IMPORT_TRANSACTIONS
    ) {
      throw new TypeError(
        `Ledger import can contain at most ${MAX_LEDGER_IMPORT_TRANSACTIONS} transactions.`,
      );
    }
    if (!Array.isArray(input.pairs) || input.pairs.length > MAX_LEDGER_IMPORT_PAIRS) {
      throw new TypeError(`Ledger import can contain at most ${MAX_LEDGER_IMPORT_PAIRS} pairs.`);
    }
    const requestPayload = canonicalLedgerPayload({
      transactions: input.transactions,
      pairs: input.pairs,
      // Preserve legacy human receipts. Agent retries bind to the grant, not a
      // rotatable credential, and cannot claim another grant's import receipt.
      ...(importActor.agentId === undefined
        ? {}
        : {
            agent: {
              agentId: importActor.agentId,
              grantId: importActor.grantId,
            },
          }),
    });
    if (requestPayload.length > MAX_LEDGER_IMPORT_BYTES)
      throw new TypeError("Ledger import exceeds the storage size limit.");

    return this.transaction(() => {
      if (this.getHousehold(householdId) === undefined)
        throw new RangeError(`Unknown household: ${householdId}.`);
      if (requestId !== undefined) {
        const prior = this.queryOne(
          `SELECT payload_json, result_json, actor_issuer, actor_subject
           FROM ledger_import_requests WHERE household_id = ? AND request_id = ?`,
          householdId,
          requestId,
        );
        if (prior !== undefined) {
          if (
            text(prior, "payload_json") !== requestPayload ||
            text(prior, "actor_issuer") !== importActor.issuer ||
            text(prior, "actor_subject") !== importActor.subject
          ) {
            throw new LedgerImportRequestConflictError();
          }
          return {
            ...deserializeLedgerImportResult(text(prior, "result_json")),
            replayed: true,
          };
        }
      }

      const result = reconcileLedgerImport(
        { transactions: input.transactions, pairs: input.pairs },
        this.listLedgerSources(householdId),
        this.listLedgerPairs(householdId),
        { allowPostedCorrections: true },
      );
      for (const source of result.created) this.assertLedgerSourceAccount(householdId, source);

      const observedAt = timestamp();
      for (const source of result.created) {
        const postedAt = source.postedAt;
        timestamp(postedAt);
        this.run(
          `INSERT INTO ledger_source_observations
            (household_id, source_id, account_id, posted_at, amount_minor, currency, posting_status, classification, supersedes_source_id, observed_at, observed_by_issuer, observed_by_subject)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          // Retain the exact supplied spelling so immutable source-id retries
          // compare against the same fact; validation happened above.
          householdId,
          source.sourceId,
          source.accountId,
          postedAt,
          source.amount.minor,
          source.amount.currency,
          source.status,
          source.classification,
          source.supersedesSourceId ?? null,
          observedAt,
          importActor.issuer,
          importActor.subject,
        );
      }
      for (const source of result.created) {
        if (source.status !== "posted" || source.classification !== "paycheck") continue;
        this.run(
          `INSERT OR IGNORE INTO paycheck_review_inbox
            (household_id, source_id, status, revision, review_id, created_at)
           VALUES (?, ?, 'pending', 1, NULL, ?)`,
          householdId,
          source.sourceId,
          observedAt,
        );
      }
      for (const pair of result.createdPairs) {
        this.run(
          `INSERT INTO ledger_reconciliation_pairs
            (household_id, id, kind, debit_source_id, credit_source_id, decided_at, decided_by_issuer, decided_by_subject)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          pair.id,
          pair.kind,
          pair.debitSourceId,
          pair.creditSourceId,
          observedAt,
          importActor.issuer,
          importActor.subject,
        );
      }
      const storedResult: LedgerImportResult = { ...result, replayed: false };
      for (const source of result.created) {
        if (
          source.status === "posted" &&
          (source.classification === "purchase" || source.classification === "refund")
        )
          this.chargeCategoryJobs().enqueue(
            {
              householdId,
              sourceId: source.sourceId,
              sourceRevision: 1,
              ruleVersion: "rules-v1",
              modelVersion: null,
            },
            Date.now(),
          );
      }
      if (requestId !== undefined) {
        this.run(
          `INSERT INTO ledger_import_requests
            (household_id, request_id, payload_json, result_json, actor_issuer, actor_subject, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          householdId,
          requestId,
          requestPayload,
          JSON.stringify(storedResult),
          importActor.issuer,
          importActor.subject,
          observedAt,
        );
      }
      if (result.created.length > 0 || result.createdPairs.length > 0) {
        this.insertAudit(
          householdId,
          "ledger.imported",
          "ledger_import",
          requestId ?? observedAt,
          observedAt,
          importActor,
        );
      }
      return storedResult;
    });
  }

  private assertLedgerSourceAccount(householdId: string, source: LedgerSourceObservation): void {
    const account = this.queryOne(
      "SELECT currency FROM accounts WHERE id = ? AND household_id = ?",
      source.accountId,
      householdId,
    );
    if (account === undefined)
      throw new RangeError(
        `Ledger source account ${source.accountId} does not belong to this household.`,
      );
    if (text(account, "currency") !== source.amount.currency) {
      throw new TypeError(
        `Ledger source ${source.sourceId} currency must match its account currency.`,
      );
    }
  }

  transaction<T>(work: () => T): T {
    if (!this.database.isOpen) {
      throw new Error("Storage database is closed.");
    }
    if (this.database.isTransaction) {
      return work();
    }

    this.database.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.database.exec("COMMIT");
      return result;
    } catch (error) {
      if (this.database.isTransaction) {
        this.database.exec("ROLLBACK");
      }
      throw error;
    }
  }

  migrationVersions(): readonly number[] {
    return migrationVersions(this.database);
  }

  close(): void {
    if (this.database.isOpen) {
      this.database.close();
    }
  }

  queryOne(sql: string, ...parameters: SQLInputValue[]): Record<string, unknown> | undefined {
    return this.database.prepare(sql).get(...parameters) as Record<string, unknown> | undefined;
  }

  queryAll(sql: string, ...parameters: SQLInputValue[]): readonly Record<string, unknown>[] {
    return this.database.prepare(sql).all(...parameters) as readonly Record<string, unknown>[];
  }

  run(sql: string, ...parameters: SQLInputValue[]): number {
    const result = this.database.prepare(sql).run(...parameters);
    return typeof result.changes === "bigint" ? Number(result.changes) : result.changes;
  }

  insertAudit(
    householdId: string,
    action: string,
    entityType: string,
    entityId: string,
    createdAt = timestamp(),
    auditActor?: AuditActor,
  ): void {
    const normalizedActor = auditActor === undefined ? undefined : actor(auditActor, "Audit actor");
    this.run(
      `INSERT INTO audit_events
        (id, household_id, action, entity_type, entity_id, created_at, actor_issuer, actor_subject,
         actor_agent_id, actor_grant_id, actor_credential_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      randomUUID(),
      householdId,
      action,
      entityType,
      entityId,
      createdAt,
      normalizedActor?.issuer ?? null,
      normalizedActor?.subject ?? null,
      normalizedActor?.agentId ?? null,
      normalizedActor?.grantId ?? null,
      normalizedActor?.credentialId ?? null,
    );
  }
}

class SqliteHouseholdRepository implements HouseholdRepository {
  private readonly storage: SqliteStorage;
  private readonly householdId: string;

  constructor(storage: SqliteStorage, householdId: string) {
    this.storage = storage;
    this.householdId = householdId;
  }

  createAccount(input: CreateAccountInput): Account {
    const account: Account = {
      id: required(input.id, "Account id"),
      householdId: this.householdId,
      name: required(input.name, "Account name"),
      kind: required(input.kind, "Account kind"),
      currency: currency(input.currency),
      externalId: optional(input.externalId, "Account external id"),
      createdAt: timestamp(input.createdAt),
    };

    return this.storage.transaction(() => {
      const prior = this.getAccount(account.id);
      if (prior !== undefined) {
        if (
          prior.name === account.name &&
          prior.kind === account.kind &&
          prior.currency === account.currency &&
          prior.externalId === account.externalId
        ) {
          return prior;
        }
        throw new AccountConflictError(account.id);
      }
      this.storage.run(
        `INSERT INTO accounts
          (id, household_id, name, kind, currency, external_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        account.id,
        account.householdId,
        account.name,
        account.kind,
        account.currency,
        account.externalId ?? null,
        account.createdAt,
      );
      this.storage.insertAudit(
        this.householdId,
        "account.created",
        "account",
        account.id,
        account.createdAt,
        input.actor,
      );
      return account;
    });
  }

  getAccount(accountId: string): Account | undefined {
    const row = this.storage.queryOne(
      `SELECT id, household_id, name, kind, currency, external_id, created_at
       FROM accounts WHERE id = ? AND household_id = ?`,
      required(accountId, "Account id"),
      this.householdId,
    );
    return row === undefined ? undefined : accountFromRow(row);
  }

  importTransactions(input: ImportTransactionsInput): ImportTransactionsResult {
    const source = required(input.source, "Import source");
    const idempotencyKey = required(input.idempotencyKey, "Import idempotency key");
    const importedAt = timestamp(input.importedAt);
    const batchId = optional(input.id, "Import batch id") ?? randomUUID();

    return this.storage.transaction(() => {
      const prior = this.storage.queryOne(
        `SELECT id FROM import_batches
         WHERE household_id = ? AND idempotency_key = ?`,
        this.householdId,
        idempotencyKey,
      );
      if (prior !== undefined) {
        return {
          batchId: text(prior, "id"),
          alreadyProcessed: true,
          inserted: 0,
          duplicates: 0,
        };
      }

      this.storage.run(
        `INSERT INTO import_batches
          (id, household_id, source, idempotency_key, imported_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        batchId,
        this.householdId,
        source,
        idempotencyKey,
        importedAt,
        timestamp(),
      );

      let inserted = 0;
      let duplicates = 0;
      for (const transaction of input.transactions) {
        const account = this.getAccount(transaction.accountId);
        if (account === undefined) {
          throw new RangeError(
            `Account ${transaction.accountId} does not belong to household ${this.householdId}.`,
          );
        }
        const inputAmount = transaction.amount;
        const amount = {
          currency: currency(inputAmount.currency),
          minor: assertCanonicalMinor(inputAmount.minor),
        };
        const changes = this.storage.run(
          `INSERT INTO transactions
            (id, household_id, account_id, import_batch_id, external_id, posted_at,
             description, amount_minor, currency, kind, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (account_id, external_id) DO NOTHING`,
          optional(transaction.id, "Transaction id") ?? randomUUID(),
          this.householdId,
          account.id,
          batchId,
          required(transaction.externalId, "Transaction external id"),
          timestamp(transaction.postedAt),
          required(transaction.description, "Transaction description"),
          amount.minor,
          amount.currency,
          required(transaction.kind, "Transaction kind"),
          timestamp(transaction.createdAt),
        );
        if (changes === 1) {
          inserted += 1;
        } else {
          duplicates += 1;
        }
      }

      this.storage.insertAudit(this.householdId, "transactions.imported", "import_batch", batchId);
      return { batchId, alreadyProcessed: false, inserted, duplicates };
    });
  }

  listTransactions(): readonly LedgerTransaction[] {
    return this.storage
      .queryAll(
        `SELECT id, household_id, account_id, import_batch_id, external_id, posted_at,
                description, amount_minor, currency, kind, created_at
         FROM transactions
         WHERE household_id = ?
         ORDER BY posted_at DESC, id DESC`,
        this.householdId,
      )
      .map(transactionFromRow);
  }

  createReview(input: CreateReviewInput): Review {
    const now = timestamp();
    const review: Review = {
      id: required(input.id, "Review id"),
      householdId: this.householdId,
      kind: required(input.kind, "Review kind"),
      status: required(input.status, "Review status"),
      periodStart: optional(input.periodStart, "Review period start"),
      periodEnd: optional(input.periodEnd, "Review period end"),
      createdAt: timestamp(input.createdAt),
      updatedAt: timestamp(input.updatedAt ?? now),
    };

    return this.storage.transaction(() => {
      this.storage.run(
        `INSERT INTO reviews
          (id, household_id, kind, status, period_start, period_end, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        review.id,
        review.householdId,
        review.kind,
        review.status,
        review.periodStart ?? null,
        review.periodEnd ?? null,
        review.createdAt,
        review.updatedAt,
      );
      this.storage.insertAudit(
        this.householdId,
        "review.created",
        "review",
        review.id,
        review.createdAt,
      );
      return review;
    });
  }

  listReviews(): readonly Review[] {
    return this.storage
      .queryAll(
        `SELECT id, household_id, kind, status, period_start, period_end, created_at, updated_at
         FROM reviews WHERE household_id = ? ORDER BY created_at DESC, id DESC`,
        this.householdId,
      )
      .map(reviewFromRow);
  }

  listAuditEvents(): readonly AuditEvent[] {
    return this.storage
      .queryAll(
        `SELECT id, household_id, action, entity_type, entity_id, created_at, actor_issuer, actor_subject,
                actor_agent_id, actor_grant_id, actor_credential_id
         FROM audit_events WHERE household_id = ? ORDER BY created_at DESC, id DESC`,
        this.householdId,
      )
      .map(auditFromRow);
  }
}

function assertStoragePath(value: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError("Storage path must be an explicit, non-empty file path.");
  }
  if (value === ":memory:") {
    throw new TypeError("Storage requires an operator-provided file path, not :memory:.");
  }
  return resolve(value);
}

function validateTimeout(value: number | undefined): number {
  if (value === undefined) {
    return 5_000;
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new TypeError("Storage busyTimeoutMs must be a non-negative integer.");
  }
  return value;
}

function required(value: string, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new TypeError(`${label} is required.`);
  }
  return value;
}

function optional(value: string | undefined, label: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return required(value, label);
}

function optionalRequestId(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const requestId = required(value, "Setup save request id");
  if (requestId.length > MAX_REQUEST_ID_LENGTH) {
    throw new TypeError(
      `Setup save request id must be at most ${MAX_REQUEST_ID_LENGTH} characters.`,
    );
  }
  return requestId;
}

function revision(value: unknown, label: string, allowZero = false): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < (allowZero ? 0 : 1)) {
    throw new TypeError(
      `${label} must be a ${allowZero ? "non-negative" : "positive"} safe integer.`,
    );
  }
  return value;
}

function actor(value: AuditActor, label: string): AuditActor {
  if (!value || typeof value !== "object") {
    throw new TypeError(`${label} is required.`);
  }
  const issuer = required(value.issuer, `${label} issuer`);
  const subject = required(value.subject, `${label} subject`);
  const provenance = [value.agentId, value.grantId, value.credentialId];
  if (
    provenance.some((item) => item !== undefined) &&
    provenance.some((item) => item === undefined)
  )
    throw new TypeError(`${label} agent provenance must be complete.`);
  if (provenance.every((item) => item === undefined)) return { issuer, subject };
  const identifier = (item: string | undefined, field: string) => {
    const normalized = required(item!, `${label} ${field}`);
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(normalized))
      throw new TypeError(`${label} ${field} is invalid.`);
    return normalized;
  };
  return {
    issuer,
    subject,
    agentId: identifier(value.agentId, "agent id"),
    grantId: identifier(value.grantId, "grant id"),
    credentialId: identifier(value.credentialId, "credential id"),
  };
}

function householdRole(value: string): HouseholdRole {
  if (value === "owner" || value === "editor" || value === "read-only") {
    return value;
  }
  throw new TypeError("Household role must be owner, editor, or read-only.");
}

function serializeSetupDraft(draft: SetupDraftDto): string {
  const parsed = parseSetupDraft(draft);
  // This accepts intentionally incomplete drafts while rejecting malformed known values.
  evaluateSetupCompleteness(parsed);
  const serialized = JSON.stringify(parsed);
  if (serialized.length > MAX_SETUP_DRAFT_BYTES) {
    throw new TypeError("Setup draft exceeds the storage size limit.");
  }
  return serialized;
}

function deserializeSetupDraft(serialized: string): SetupDraftDto {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("Persisted setup draft is not valid JSON.");
  }
  const parsed = parseSetupDraft(value);
  evaluateSetupCompleteness(parsed);
  return parsed;
}

function serializeHouseholdPlanSnapshot(
  sourceDraft: SetupDraftDto,
  payPeriodPreview: SetupPayPeriodPreviewDto,
): string {
  const serialized = JSON.stringify({ sourceDraft, payPeriodPreview });
  if (serialized.length > MAX_PLAN_SNAPSHOT_BYTES)
    throw new TypeError("Household plan snapshot exceeds the storage size limit.");
  return serialized;
}

function deserializeHouseholdPlanSnapshot(serialized: string): Readonly<{
  sourceDraft: SetupDraftDto;
  payPeriodPreview: SetupPayPeriodPreviewDto;
}> {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("Persisted household plan is not valid JSON.");
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Persisted household plan is malformed.");
  }
  const snapshot = value as Record<string, unknown>;
  if (
    Object.keys(snapshot).length !== 2 ||
    !("sourceDraft" in snapshot) ||
    !("payPeriodPreview" in snapshot)
  ) {
    throw new Error("Persisted household plan has unexpected fields.");
  }
  const sourceDraft = parseSetupDraft(snapshot.sourceDraft);
  const legacyTimeZone = sourceDraft.householdTimeZone;
  const preview =
    legacyTimeZone.status !== "not-entered" && !isSupportedHouseholdTimeZone(legacyTimeZone.value)
      ? recreateLegacySetupPayPeriodPreview(sourceDraft)
      : createSetupPayPeriodPreview(sourceDraft);
  if (
    preview.status === "incomplete" ||
    JSON.stringify(preview) !== JSON.stringify(snapshot.payPeriodPreview)
  ) {
    throw new Error("Persisted household plan preview is invalid.");
  }
  return { sourceDraft, payPeriodPreview: preview };
}

function serializePaycheckReview(review: PaycheckReviewDto): string {
  const serialized = JSON.stringify(review);
  if (serialized.length > MAX_PAYCHECK_REVIEW_SNAPSHOT_BYTES) {
    throw new TypeError("Paycheck review snapshot exceeds the storage size limit.");
  }
  return serialized;
}

function deserializePaycheckReview(serialized: string): PaycheckReviewDto {
  const value = deserializePaycheckJson(serialized, "review");
  const review = value as Partial<PaycheckReviewDto>;
  const reviewRevision = review.revision;
  if (
    typeof review.id !== "string" ||
    typeof reviewRevision !== "number" ||
    !Number.isSafeInteger(reviewRevision) ||
    reviewRevision < 0 ||
    review.deposit === null ||
    typeof review.deposit !== "object" ||
    !["blocked", "ready", "estimated", "shortfall", "completed"].includes(review.status as string)
  ) {
    throw new Error("Persisted paycheck review is malformed.");
  }
  if (review.confirmedGrossPay !== undefined) {
    try {
      const gross = moneyFromDto(review.confirmedGrossPay);
      const net = moneyFromDto(review.actualIncome!);
      if (gross.currency !== net.currency || gross.minor < 0n)
        throw new Error("Persisted confirmed gross pay is invalid.");
    } catch {
      throw new Error("Persisted confirmed gross pay is invalid.");
    }
  }
  return value as PaycheckReviewDto;
}

function serializePaycheckProposal(proposal: PayPeriodPlanProposalDto): string {
  const serialized = JSON.stringify(proposal);
  if (serialized.length > MAX_PAYCHECK_REVIEW_SNAPSHOT_BYTES) {
    throw new TypeError("Paycheck proposal snapshot exceeds the storage size limit.");
  }
  return serialized;
}

function deserializePaycheckProposal(serialized: string): PayPeriodPlanProposalDto {
  const value = deserializePaycheckJson(serialized, "proposal");
  const proposal = value as Partial<PayPeriodPlanProposalDto>;
  const proposalVersion = proposal.version;
  if (
    typeof proposal.id !== "string" ||
    typeof proposalVersion !== "number" ||
    !Number.isSafeInteger(proposalVersion) ||
    proposalVersion < 1 ||
    proposal.status !== "proposed" ||
    typeof proposal.sourceReviewId !== "string" ||
    typeof proposal.sourceDepositEventId !== "string" ||
    !Array.isArray(proposal.allocations)
  ) {
    throw new Error("Persisted paycheck proposal is malformed.");
  }
  return value as PayPeriodPlanProposalDto;
}

function deserializePaycheckJson(serialized: string, label: string): object {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error(`Persisted paycheck ${label} is not valid JSON.`);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Persisted paycheck ${label} is malformed.`);
  }
  return value;
}

function paycheckReviewId(householdId: string, sourceId: string): string {
  return `paycheck-review-${createHash("sha256").update(householdId).update("\0").update(sourceId).digest("hex").slice(0, 32)}`;
}

function calendarDateInHouseholdTimeZone(postedAt: string, setup: SetupDraftDto): string {
  if (setup.householdTimeZone.status === "not-entered") {
    throw new Error("A completed household plan must include a household time zone.");
  }
  const instant = new Date(postedAt);
  if (Number.isNaN(instant.valueOf()))
    throw new Error("Paycheck source has an invalid posted timestamp.");
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", {
      timeZone: setup.householdTimeZone.value,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(instant);
  } catch {
    throw new Error("Household plan has an invalid time zone.");
  }
  const component = (type: Intl.DateTimeFormatPartTypes): string => {
    const value = parts.find((part) => part.type === type)?.value;
    if (value === undefined) throw new Error("Could not derive paycheck confirmation date.");
    return value;
  };
  return `${component("year")}-${component("month")}-${component("day")}`;
}

function canonicalLedgerPayload(value: unknown): string {
  const normalize = (entry: unknown): unknown => {
    if (entry === null || typeof entry === "string" || typeof entry === "boolean") return entry;
    if (typeof entry === "number") {
      if (!Number.isFinite(entry)) throw new TypeError("Ledger import payload must be JSON-safe.");
      return entry;
    }
    if (Array.isArray(entry)) return entry.map(normalize);
    if (typeof entry === "object") {
      const result: Record<string, unknown> = {};
      for (const key of Object.keys(entry).sort()) {
        const nested = (entry as Record<string, unknown>)[key];
        if (nested !== undefined) result[key] = normalize(nested);
      }
      return result;
    }
    throw new TypeError("Ledger import payload must be JSON-safe.");
  };
  return JSON.stringify(normalize(value));
}

function investmentPayload(value: unknown): string {
  const payload = canonicalLedgerPayload(value);
  if (payload.length > MAX_INVESTMENT_PAYLOAD_BYTES) {
    throw new TypeError("Investment payload exceeds the storage size limit.");
  }
  return payload;
}

function mortgageStatementPayload(value: unknown): string {
  const payload = canonicalLedgerPayload(value);
  if (payload.length > MAX_MORTGAGE_STATEMENT_PAYLOAD_BYTES) {
    throw new TypeError("Mortgage statement payload exceeds the storage size limit.");
  }
  return payload;
}

function mortgageTermsPayload(value: unknown): string {
  const payload = canonicalLedgerPayload(value);
  if (payload.length > MAX_MORTGAGE_TERMS_PAYLOAD_BYTES) {
    throw new TypeError("Mortgage terms payload exceeds the storage size limit.");
  }
  return payload;
}

function taxAssumptionsPayload(value: unknown): string {
  const payload = canonicalLedgerPayload(value);
  if (payload.length > MAX_TAX_ASSUMPTIONS_PAYLOAD_BYTES) {
    throw new TypeError("Tax assumptions payload exceeds the storage size limit.");
  }
  return payload;
}

function serializeTaxAssumptions(value: TaxAssumptionSetDto): string {
  return taxAssumptionsPayload(value);
}

function serializeInvestmentDto(value: unknown): string {
  return investmentPayload(value);
}

function serializeMortgageStatement(statement: MortgageStatementDto): string {
  return mortgageStatementPayload(statement);
}

function serializeMortgageTerms(terms: MortgageTermsDto): string {
  return mortgageTermsPayload(terms);
}

function isDataRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function investmentAllocationFromJson(serialized: string): InvestmentSaleAllocationDto {
  const value = deserializeInvestmentDto(serialized, "sale allocation");
  if (
    !isDataRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.lotId !== "string" ||
    typeof value.soldOn !== "string" ||
    !isDataRecord(value.quantity) ||
    typeof value.quantity.atoms !== "string" ||
    typeof value.quantity.scale !== "number" ||
    !isDataRecord(value.allocatedCostBasis) ||
    typeof value.allocatedCostBasis.currency !== "string" ||
    typeof value.allocatedCostBasis.minor !== "string"
  )
    throw new Error("Persisted investment sale allocation is malformed.");
  return {
    id: value.id,
    lotId: value.lotId,
    soldOn: value.soldOn,
    quantity: { atoms: value.quantity.atoms, scale: value.quantity.scale },
    allocatedCostBasis: {
      currency: value.allocatedCostBasis.currency,
      minor: value.allocatedCostBasis.minor,
    },
  };
}

function deserializeInvestmentDto(serialized: string, label: string): unknown {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error(`Persisted investment ${label} is not valid JSON.`);
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Persisted investment ${label} is malformed.`);
  }
  return value;
}

function dateRangesOverlap(
  firstFrom: string,
  firstThrough: string | null,
  secondFrom: string,
  secondThrough: string | null,
): boolean {
  return (
    (firstThrough === null || secondFrom <= firstThrough) &&
    (secondThrough === null || firstFrom <= secondThrough)
  );
}

function deserializeLedgerImportResult(serialized: string): LedgerImportResult {
  let value: unknown;
  try {
    value = JSON.parse(serialized);
  } catch {
    throw new Error("Persisted ledger import result is not valid JSON.");
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Persisted ledger import result is malformed.");
  }
  const result = value as Record<string, unknown>;
  for (const field of [
    "created",
    "duplicateSourceIds",
    "createdPairs",
    "duplicatePairIds",
    "unresolvedMovements",
    "createdPostedTotals",
  ]) {
    if (!Array.isArray(result[field]))
      throw new Error("Persisted ledger import result is malformed.");
  }
  return {
    created: result.created as LedgerImportResult["created"],
    duplicateSourceIds: result.duplicateSourceIds as LedgerImportResult["duplicateSourceIds"],
    createdPairs: result.createdPairs as LedgerImportResult["createdPairs"],
    duplicatePairIds: result.duplicatePairIds as LedgerImportResult["duplicatePairIds"],
    unresolvedMovements: result.unresolvedMovements as LedgerImportResult["unresolvedMovements"],
    createdPostedTotals: result.createdPostedTotals as LedgerImportResult["createdPostedTotals"],
    replayed: result.replayed === true,
  };
}

function assertSameSetupRequest(
  row: Record<string, unknown>,
  expectedRevision: number,
  draftJson: string,
  preparedBudgetUpdateJson: string,
  saveActor: AuditActor,
): void {
  if (
    revision(row.expected_revision, "Persisted setup request revision", true) !==
      expectedRevision ||
    text(row, "draft_json") !== draftJson ||
    text(row, "prepared_budget_update_json") !== preparedBudgetUpdateJson ||
    text(row, "actor_issuer") !== saveActor.issuer ||
    text(row, "actor_subject") !== saveActor.subject
  ) {
    throw new TypeError("Setup save request id was already used with a different payload.");
  }
}

function assertSamePaycheckReviewRequest(
  row: Record<string, unknown>,
  payload: string,
  requestActor: AuditActor,
): void {
  if (
    text(row, "payload_json") !== payload ||
    text(row, "actor_issuer") !== requestActor.issuer ||
    text(row, "actor_subject") !== requestActor.subject
  ) {
    throw new PaycheckReviewRequestConflictError();
  }
}

function assertSameInvestmentRequest(
  row: Record<string, unknown>,
  payload: string,
  requestActor: AuditActor,
): void {
  if (
    text(row, "payload_json") !== payload ||
    text(row, "actor_issuer") !== requestActor.issuer ||
    text(row, "actor_subject") !== requestActor.subject
  ) {
    throw new InvestmentRequestConflictError();
  }
}

function assertSameMortgageStatementRequest(
  row: Record<string, unknown>,
  payload: string,
  requestActor: AuditActor,
): void {
  if (
    text(row, "payload_json") !== payload ||
    text(row, "actor_issuer") !== requestActor.issuer ||
    text(row, "actor_subject") !== requestActor.subject
  ) {
    throw new MortgageStatementRequestConflictError();
  }
}

function assertSameMortgageTermsRequest(
  row: Record<string, unknown>,
  payload: string,
  requestActor: AuditActor,
): void {
  if (
    text(row, "payload_json") !== payload ||
    text(row, "actor_issuer") !== requestActor.issuer ||
    text(row, "actor_subject") !== requestActor.subject
  ) {
    throw new MortgageTermsRequestConflictError();
  }
}

function assertSameTaxAssumptionsRequest(
  row: Record<string, unknown>,
  payload: string,
  requestActor: AuditActor,
): void {
  if (
    text(row, "payload_json") !== payload ||
    text(row, "actor_issuer") !== requestActor.issuer ||
    text(row, "actor_subject") !== requestActor.subject
  ) {
    throw new TaxAssumptionsRequestConflictError();
  }
}

function assertDecisionMaxQuoteAge(value: number): asserts value is number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(
      "Investment decision quote age policy must be a non-negative safe number of seconds.",
    );
  }
}

function trustedDecisionTimestamp(clock: (() => string) | undefined): string {
  if (clock !== undefined && typeof clock !== "function") {
    throw new TypeError("Investment decision clock must be a trusted function.");
  }
  return timestamp(clock?.());
}

/** Uses server time and stable ID ties so a rendered client cannot choose older evidence. */
function currency(value: string): string {
  if (typeof value !== "string" || !CURRENCY_CODE.test(value)) {
    throw new TypeError("Currency must be a three-letter uppercase ISO code.");
  }
  return value;
}

function timestamp(value?: string): string {
  const candidate = value ?? new Date().toISOString();
  if (typeof candidate !== "string" || Number.isNaN(Date.parse(candidate))) {
    throw new TypeError("Timestamp must be a valid date-time string.");
  }
  return candidate;
}

function text(row: Record<string, unknown>, field: string): string {
  const value = row[field];
  if (typeof value !== "string") {
    throw new Error(`Unexpected storage value for ${field}.`);
  }
  return value;
}

function nullableText(row: Record<string, unknown>, field: string): string | undefined {
  const value = row[field];
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new Error(`Unexpected storage value for ${field}.`);
  }
  return value;
}

function householdFromRow(row: Record<string, unknown>): Household {
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    createdAt: text(row, "created_at"),
  };
}

function accountFromRow(row: Record<string, unknown>): Account {
  return {
    id: text(row, "id"),
    householdId: text(row, "household_id"),
    name: text(row, "name"),
    kind: text(row, "kind"),
    currency: text(row, "currency"),
    externalId: nullableText(row, "external_id"),
    createdAt: text(row, "created_at"),
  };
}

function membershipFromRow(row: Record<string, unknown>): HouseholdMembership {
  return {
    householdId: text(row, "household_id"),
    issuer: text(row, "issuer"),
    subject: text(row, "subject"),
    role: householdRole(text(row, "role")),
    createdAt: text(row, "created_at"),
    createdBy: {
      issuer: text(row, "created_by_issuer"),
      subject: text(row, "created_by_subject"),
    },
  };
}

function setupDraftFromRow(row: Record<string, unknown>): SetupDraftSnapshot {
  return {
    householdId: text(row, "household_id"),
    draft: deserializeSetupDraft(text(row, "draft_json")),
    revision: revision(row.revision, "Persisted setup draft revision"),
    updatedAt: text(row, "updated_at"),
    updatedBy: {
      issuer: text(row, "updated_by_issuer"),
      subject: text(row, "updated_by_subject"),
    },
  };
}

function householdPlanFromRow(row: Record<string, unknown>): HouseholdPlanSnapshot {
  const snapshot = deserializeHouseholdPlanSnapshot(text(row, "snapshot_json"));
  return {
    householdId: text(row, "household_id"),
    setupRevision: revision(row.setup_revision, "Persisted household plan setup revision"),
    ...snapshot,
    completedAt: text(row, "completed_at"),
    completedBy: {
      issuer: text(row, "completed_by_issuer"),
      subject: text(row, "completed_by_subject"),
    },
  };
}

function ledgerSourceFromRow(row: Record<string, unknown>): LedgerSourceObservation {
  const status = text(row, "posting_status");
  const classification = text(row, "classification");
  if (status !== "pending" && status !== "posted")
    throw new Error("Persisted ledger source status is invalid.");
  if (
    ![
      "purchase",
      "refund",
      "income",
      "paycheck",
      "opening-balance",
      "transfer",
      "card-repayment",
    ].includes(classification)
  ) {
    throw new Error("Persisted ledger source classification is invalid.");
  }
  return {
    sourceId: text(row, "source_id"),
    accountId: text(row, "account_id"),
    postedAt: text(row, "posted_at"),
    amount: {
      currency: text(row, "currency"),
      minor: text(row, "amount_minor"),
    },
    status,
    classification: classification as LedgerSourceObservation["classification"],
    ...(nullableText(row, "supersedes_source_id") === undefined
      ? {}
      : { supersedesSourceId: nullableText(row, "supersedes_source_id")! }),
  };
}

function ledgerPairFromRow(row: Record<string, unknown>): LedgerReconciliationPair {
  const kind = text(row, "kind");
  if (kind !== "transfer" && kind !== "card-repayment")
    throw new Error("Persisted ledger pair kind is invalid.");
  return {
    id: text(row, "id"),
    kind,
    debitSourceId: text(row, "debit_source_id"),
    creditSourceId: text(row, "credit_source_id"),
  };
}

function paycheckInboxFromRow(row: Record<string, unknown>): PendingPaycheckReviewInboxItem {
  if (text(row, "classification") !== "paycheck" || text(row, "posting_status") !== "posted") {
    throw new Error("Persisted paycheck inbox item no longer references a posted paycheck source.");
  }
  if (revision(row.revision, "Paycheck inbox revision") !== 1) {
    throw new Error("Pending paycheck inbox revision is invalid.");
  }
  return {
    householdId: text(row, "household_id"),
    sourceId: text(row, "source_id"),
    accountId: text(row, "account_id"),
    postedAt: text(row, "posted_at"),
    amount: {
      currency: text(row, "currency"),
      minor: text(row, "amount_minor"),
    },
    classification: "paycheck",
    postingStatus: "posted",
    revision: 1,
    createdAt: text(row, "created_at"),
  };
}

function paycheckReviewFromRow(row: Record<string, unknown>): StoredPaycheckReview {
  const review = deserializePaycheckReview(text(row, "review_json"));
  const storedRevision = revision(row.revision, "Persisted paycheck review revision", true);
  if (review.revision !== storedRevision)
    throw new Error("Persisted paycheck review revision does not match its snapshot.");
  return {
    householdId: text(row, "household_id"),
    sourceId: text(row, "source_id"),
    inboxRevision: revision(row.inbox_revision, "Persisted paycheck inbox revision"),
    planSetupRevision: revision(row.plan_setup_revision, "Persisted paycheck plan revision"),
    review,
    configuredAt: text(row, "configured_at"),
    configuredBy: {
      issuer: text(row, "configured_by_issuer"),
      subject: text(row, "configured_by_subject"),
    },
    updatedAt: text(row, "updated_at"),
    updatedBy: {
      issuer: text(row, "updated_by_issuer"),
      subject: text(row, "updated_by_subject"),
    },
  };
}

function paycheckProposalFromRow(row: Record<string, unknown>): StoredPaycheckReviewProposal {
  return {
    householdId: text(row, "household_id"),
    proposal: deserializePaycheckProposal(text(row, "proposal_json")),
    proposedAt: text(row, "proposed_at"),
    proposedBy: {
      issuer: text(row, "proposed_by_issuer"),
      subject: text(row, "proposed_by_subject"),
    },
  };
}

function paycheckAttributionFromRow(row: Record<string, unknown>): PaycheckAttribution {
  return Object.freeze({
    householdId: text(row, "household_id"),
    reviewId: text(row, "review_id"),
    sourceId: text(row, "source_id"),
    revision: revision(row.revision, "Persisted paycheck attribution revision"),
    splits: Object.freeze(JSON.parse(text(row, "splits_json")) as PayPeriodObligationAttribution[]),
    updatedAt: timestamp(text(row, "updated_at")),
    updatedBy: actor(
      {
        issuer: text(row, "updated_by_issuer"),
        subject: text(row, "updated_by_subject"),
      },
      "Persisted paycheck attribution actor",
    ),
  });
}

function paycheckAttributionFromJson(value: string): PaycheckAttribution {
  const parsed = JSON.parse(value) as PaycheckAttribution;
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    typeof parsed.householdId !== "string" ||
    typeof parsed.reviewId !== "string" ||
    typeof parsed.sourceId !== "string" ||
    !Array.isArray(parsed.splits)
  )
    throw new Error("Persisted paycheck attribution receipt is malformed.");
  return Object.freeze({
    ...parsed,
    revision: revision(parsed.revision, "Persisted paycheck attribution receipt revision"),
    updatedAt: timestamp(parsed.updatedAt),
    updatedBy: actor(parsed.updatedBy, "Persisted paycheck attribution receipt actor"),
    splits: Object.freeze(parsed.splits),
  });
}

function investmentLotFromRow(row: Record<string, unknown>): StoredInvestmentLot {
  const lot = deserializeInvestmentDto(text(row, "lot_json"), "lot") as InvestmentLotDto;
  assertInvestmentLot(lot);
  return {
    lot,
    createdAt: text(row, "created_at"),
    createdBy: {
      issuer: text(row, "created_by_issuer"),
      subject: text(row, "created_by_subject"),
    },
  };
}

function investmentQuoteFromRow(row: Record<string, unknown>): InvestmentQuoteObservation {
  const quote = deserializeInvestmentDto(text(row, "quote_json"), "quote") as InvestmentQuoteDto;
  assertInvestmentQuote(quote);
  return {
    id: text(row, "id"),
    quote,
    createdAt: text(row, "created_at"),
    createdBy: {
      issuer: text(row, "created_by_issuer"),
      subject: text(row, "created_by_subject"),
    },
  };
}

function investmentRuleFromRow(row: Record<string, unknown>): StoredSellRule {
  const rule = deserializeInvestmentDto(text(row, "rule_json"), "rule") as SellRuleDto;
  assertSellRule(rule);
  return {
    rule,
    revision: revision(row.revision, "Persisted investment rule revision"),
    createdAt: text(row, "created_at"),
    createdBy: {
      issuer: text(row, "created_by_issuer"),
      subject: text(row, "created_by_subject"),
    },
    updatedAt: text(row, "updated_at"),
    updatedBy: {
      issuer: text(row, "updated_by_issuer"),
      subject: text(row, "updated_by_subject"),
    },
  };
}

function investmentDecisionFromRow(row: Record<string, unknown>): StoredInvestmentDecision {
  const decision = deserializeInvestmentDto(
    text(row, "decision_json"),
    "decision",
  ) as Partial<InvestmentDecisionDto>;
  if (
    typeof decision.id !== "string" ||
    typeof decision.ruleId !== "string" ||
    typeof decision.ruleRevision !== "number" ||
    (typeof decision.quoteId !== "string" && decision.quoteId !== null) ||
    (decision.choice !== "keep" &&
      decision.choice !== "revisit" &&
      decision.choice !== "consider-sale") ||
    typeof decision.note !== "string" ||
    typeof decision.recordedAt !== "string" ||
    typeof decision.maxQuoteAgeSeconds !== "number" ||
    decision.lot === undefined ||
    decision.rule === undefined ||
    decision.evaluation === undefined
  ) {
    throw new Error("Persisted investment decision is malformed.");
  }
  assertInvestmentLot(decision.lot);
  assertSellRule(decision.rule);
  if (decision.rule.id !== decision.ruleId || decision.rule.lotId !== decision.lot.id) {
    throw new Error("Persisted investment decision has inconsistent evidence.");
  }
  if (
    !Number.isSafeInteger(decision.ruleRevision) ||
    decision.ruleRevision < 1 ||
    !Number.isSafeInteger(decision.maxQuoteAgeSeconds) ||
    decision.maxQuoteAgeSeconds < 0 ||
    decision.note.length > 1_000
  ) {
    throw new Error("Persisted investment decision has invalid fields.");
  }
  // The evaluator is derived at recording time. Its exact snapshot is retained
  // so a later rule/quote change cannot rewrite a past decision.
  return {
    decision: decision as InvestmentDecisionDto,
    recordedBy: {
      issuer: text(row, "recorded_by_issuer"),
      subject: text(row, "recorded_by_subject"),
    },
  };
}

function taxLotMetadataFromRow(row: Record<string, unknown>): StoredTaxLotMetadata {
  const serialized = deserializeInvestmentDto(text(row, "metadata_json"), "tax-lot metadata");
  const metadata = parseSaveTaxLotMetadataRequest({
    householdId: "persisted-household",
    requestId: "persisted-request",
    expectedRevision: 0,
    metadata: serialized,
  }).metadata;
  return {
    metadata,
    revision: revision(row.revision, "Persisted tax-lot metadata revision"),
    createdAt: timestamp(text(row, "created_at")),
    createdBy: actor(
      {
        issuer: text(row, "created_by_issuer"),
        subject: text(row, "created_by_subject"),
      },
      "Persisted tax-lot metadata creator",
    ),
  };
}

function taxAssumptionsFromRow(row: Record<string, unknown>): StoredTaxAssumptions {
  const assumptions = parseSaveTaxAssumptionsRequest({
    householdId: text(row, "household_id"),
    requestId: "persisted-request",
    expectedRevision: 0,
    assumptions: deserializeInvestmentDto(text(row, "assumptions_json"), "tax assumptions"),
  }).assumptions;
  return {
    householdId: text(row, "household_id"),
    assumptions,
    revision: revision(row.revision, "Persisted tax assumptions revision"),
    recordedAt: timestamp(text(row, "recorded_at")),
    recordedBy: actor(
      {
        issuer: text(row, "recorded_by_issuer"),
        subject: text(row, "recorded_by_subject"),
      },
      "Persisted tax assumptions actor",
    ),
  };
}

function mortgageStatementFromRow(row: Record<string, unknown>): StoredMortgageStatement {
  const statement = parseSaveMortgageStatementRequest({
    householdId: "persisted-household",
    requestId: "persisted-request",
    expectedRevision: 0,
    statement: deserializeInvestmentDto(text(row, "statement_json"), "mortgage statement"),
  }).statement;
  return {
    statement,
    revision: revision(row.revision, "Persisted mortgage statement revision"),
    createdAt: timestamp(text(row, "created_at")),
    createdBy: actor(
      {
        issuer: text(row, "created_by_issuer"),
        subject: text(row, "created_by_subject"),
      },
      "Persisted mortgage statement creator",
    ),
  };
}

function mortgageTermsFromRow(row: Record<string, unknown>): StoredMortgageTerms {
  const terms = parseSaveMortgageTermsRequest({
    householdId: "persisted-household",
    requestId: "persisted-request",
    expectedRevision: 0,
    terms: deserializeInvestmentDto(text(row, "terms_json"), "mortgage terms"),
  }).terms;
  return {
    terms,
    revision: revision(row.revision, "Persisted mortgage terms revision"),
    createdAt: timestamp(text(row, "created_at")),
    createdBy: actor(
      {
        issuer: text(row, "created_by_issuer"),
        subject: text(row, "created_by_subject"),
      },
      "Persisted mortgage terms creator",
    ),
  };
}

function deserializeStoredInvestmentRule(serialized: string): StoredSellRule {
  const value = deserializeInvestmentDto(serialized, "rule receipt") as Partial<StoredSellRule>;
  if (
    value.rule === undefined ||
    typeof value.revision !== "number" ||
    typeof value.createdAt !== "string" ||
    typeof value.updatedAt !== "string" ||
    value.createdBy === undefined ||
    value.updatedBy === undefined
  ) {
    throw new Error("Persisted investment rule receipt is malformed.");
  }
  assertSellRule(value.rule);
  return {
    rule: value.rule,
    revision: revision(value.revision, "Persisted investment rule receipt revision"),
    createdAt: timestamp(value.createdAt),
    createdBy: actor(value.createdBy, "Persisted investment rule receipt creator"),
    updatedAt: timestamp(value.updatedAt),
    updatedBy: actor(value.updatedBy, "Persisted investment rule receipt updater"),
  };
}

function transactionFromRow(row: Record<string, unknown>): LedgerTransaction {
  return {
    id: text(row, "id"),
    householdId: text(row, "household_id"),
    accountId: text(row, "account_id"),
    importBatchId: nullableText(row, "import_batch_id"),
    externalId: text(row, "external_id"),
    postedAt: text(row, "posted_at"),
    description: text(row, "description"),
    amount: {
      currency: text(row, "currency"),
      minor: text(row, "amount_minor"),
    },
    kind: text(row, "kind"),
    createdAt: text(row, "created_at"),
  };
}

function reviewFromRow(row: Record<string, unknown>): Review {
  return {
    id: text(row, "id"),
    householdId: text(row, "household_id"),
    kind: text(row, "kind"),
    status: text(row, "status"),
    periodStart: nullableText(row, "period_start"),
    periodEnd: nullableText(row, "period_end"),
    createdAt: text(row, "created_at"),
    updatedAt: text(row, "updated_at"),
  };
}

function auditFromRow(row: Record<string, unknown>): AuditEvent {
  const issuer = nullableText(row, "actor_issuer");
  const subject = nullableText(row, "actor_subject");
  if ((issuer === undefined) !== (subject === undefined)) {
    throw new Error("Persisted audit actor is incomplete.");
  }
  const agentId = nullableText(row, "actor_agent_id");
  const grantId = nullableText(row, "actor_grant_id");
  const credentialId = nullableText(row, "actor_credential_id");
  const provenance = [agentId, grantId, credentialId];
  if (
    provenance.some((value) => value !== undefined) &&
    provenance.some((value) => value === undefined)
  ) {
    throw new Error("Persisted audit agent provenance is incomplete.");
  }
  return {
    id: text(row, "id"),
    householdId: text(row, "household_id"),
    action: text(row, "action"),
    entityType: text(row, "entity_type"),
    entityId: text(row, "entity_id"),
    createdAt: text(row, "created_at"),
    actor:
      issuer === undefined
        ? undefined
        : {
            issuer,
            subject: subject!,
            ...(agentId === undefined
              ? {}
              : { agentId, grantId: grantId!, credentialId: credentialId! }),
          },
  };
}

export { migrations, runMigrations } from "./migrations.ts";
export { AdvisoryOrderPlanStore, AdvisoryOrderConflictError } from "./advisory-order-plans.ts";
export {
  PatchPlanningStore,
  PatchPlanningConflictError,
  PatchPlanningNotFoundError,
  type PatchPlanningProposal,
  type PatchPlanningAction,
  type PatchPlanningSourceRevisions,
  type CreatePatchPlanningProposalInput,
  type PatchSessionEditGrant,
  type IssuePatchSessionEditGrantInput,
} from "./patch-planning.ts";
