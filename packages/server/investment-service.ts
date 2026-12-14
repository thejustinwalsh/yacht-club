import { DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS } from "../domain/src/investment-rules.ts";
import { calculateLotSaleEconomics } from "../domain/src/lot-sale-economics.ts";
import type { HouseholdRole, VerifiedAccessIdentity } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import {
  evaluateSellRule,
  selectNewestEligibleInvestmentQuote,
  summarizeInvestmentLot,
  type InvestmentLotSummaryDto,
  type InvestmentRuleEvaluationDto,
} from "../domain/src/investment-rules.ts";
import {
  parseAppendInvestmentQuoteRequest,
  parseSaveInvestmentLotRequest,
  parseSaveSellRuleRequest,
} from "../domain/src/investment-validation.ts";
import { parseRecordInvestmentDecisionRequest } from "../domain/src/investment-decision-validation.ts";
import { parseSaveTaxLotMetadataRequest } from "../domain/src/tax-lot-metadata.ts";
import {
  parsePreparedInvestmentRuleCandidates,
  type PreparedInvestmentRuleCandidate,
} from "../domain/src/prepared-investment-rule-candidates.ts";
import type {
  AppendInvestmentQuoteInput,
  AuditActor,
  InvestmentBook,
  RecordInvestmentDecisionInput,
  SaveInvestmentLotInput,
  SaveSellRuleInput,
  SaveTaxLotMetadataInput,
  StoredInvestmentDecision,
  StoredInvestmentLot,
  StoredSellRule,
  StoredTaxLotMetadata,
  PreparedInvestmentRuleReview,
  PreparedInvestmentRuleReviewInput,
} from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";

/** Default server policy: observed quotes older than 15 minutes are stale. */
export const DEFAULT_MAX_QUOTE_AGE_SECONDS = DEFAULT_INVESTMENT_QUOTE_MAX_AGE_SECONDS;

export type InvestmentServiceRequest = Readonly<{
  accessToken: string;
  householdId: string;
}>;

export type InvestmentServiceStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
  getInvestmentBook(householdId: string): Promise<InvestmentBook> | InvestmentBook;
  saveInvestmentLot(input: SaveInvestmentLotInput): Promise<unknown> | unknown;
  appendInvestmentQuote(input: AppendInvestmentQuoteInput): Promise<unknown> | unknown;
  saveSellRule(input: SaveSellRuleInput): Promise<unknown> | unknown;
  saveTaxLotMetadata(input: SaveTaxLotMetadataInput): Promise<unknown> | unknown;
  listInvestmentDecisions(
    householdId: string,
  ): Promise<readonly StoredInvestmentDecision[]> | readonly StoredInvestmentDecision[];
  listTaxLotMetadata(
    householdId: string,
  ): Promise<readonly StoredTaxLotMetadata[]> | readonly StoredTaxLotMetadata[];
  recordInvestmentDecision(input: RecordInvestmentDecisionInput): Promise<unknown> | unknown;
  getPendingInvestmentRuleReview?(
    householdId: string,
  ): Promise<PreparedInvestmentRuleReview | null> | PreparedInvestmentRuleReview | null;
  stageInvestmentRuleReview?(input: PreparedInvestmentRuleReviewInput): Promise<unknown> | unknown;
}>;

export type InvestmentServerClock = () => string;

export type EvaluatedInvestmentLot = Readonly<{
  lot: StoredInvestmentLot;
  quoteId: string | null;
  quoteMaxAgeSeconds: number;
  summary: InvestmentLotSummaryDto;
}>;

export type EvaluatedSellRule = Readonly<{
  rule: StoredSellRule;
  quoteId: string | null;
  quoteMaxAgeSeconds: number;
  evaluation: InvestmentRuleEvaluationDto;
  saleEconomics: ReturnType<typeof calculateLotSaleEconomics> | null;
  basisEvidence: Readonly<{ revision: number; source: string }> | null;
}>;

/** Authorized investment facts and deterministic, non-executing rule evaluations. */
export type HouseholdInvestmentBook = Readonly<{
  householdId: string;
  role: HouseholdRole;
  evaluatedAt: string;
  maxQuoteAgeSeconds: number;
  book: InvestmentBook & Readonly<{ taxLotMetadata: readonly StoredTaxLotMetadata[] }>;
  /** Immutable, server-derived decision evidence visible to this household. */
  decisions: readonly StoredInvestmentDecision[];
  /** Owner-only working copy; editor and read-only snapshots expose null. */
  /** Owner-only prepared intent. All production reads include this key; other roles get null. */
  pendingRuleReview: PreparedInvestmentRuleReview | null;
  lotSummaries: readonly EvaluatedInvestmentLot[];
  ruleEvaluations: readonly EvaluatedSellRule[];
}>;

export class InvestmentAuthorizationError extends Error {
  override name = "InvestmentAuthorizationError";
}

function parseStageRuleReviewInput(value: unknown): Readonly<{
  householdId: string;
  requestId: string;
  expectedStageId: string | null;
  candidates: readonly PreparedInvestmentRuleCandidate[] | null;
}> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new TypeError("Investment rule review input is invalid.");
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 4 ||
    !["householdId", "requestId", "expectedStageId", "candidates"].every((key) =>
      Object.hasOwn(input, key),
    )
  )
    throw new TypeError("Investment rule review input is invalid.");
  if (
    typeof input.householdId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.householdId) ||
    typeof input.requestId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.requestId) ||
    (input.expectedStageId !== null &&
      (typeof input.expectedStageId !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.expectedStageId)))
  )
    throw new TypeError("Investment rule review input is invalid.");
  return {
    householdId: input.householdId,
    requestId: input.requestId,
    expectedStageId: input.expectedStageId as string | null,
    candidates:
      input.candidates === null ? null : parsePreparedInvestmentRuleCandidates(input.candidates),
  };
}

function required(value: string, label: string): string {
  if (!value.trim()) throw new TypeError(`${label} is required.`);
  return value;
}

function maxQuoteAgeSeconds(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(
      "Investment quote age policy must be a non-negative safe number of seconds.",
    );
  }
  return value;
}

export async function authorizeInvestmentRequest(
  verifier: AccessIdentityVerifier,
  store: Pick<InvestmentServiceStore, "getMembership">,
  request: InvestmentServiceRequest,
  write: boolean,
): Promise<Readonly<{ actor: VerifiedAccessIdentity; role: HouseholdRole }>> {
  const householdId = required(request.householdId, "Household id");
  const actor = await verifier.authenticate(request.accessToken);
  const membership = await store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId,
  });
  if (
    !membership ||
    membership.householdId !== householdId ||
    !householdRoles.includes(membership.role)
  ) {
    throw new InvestmentAuthorizationError(
      "The authenticated identity cannot access this household investments.",
    );
  }
  if (write && membership.role === "read-only") {
    throw new InvestmentAuthorizationError("Read-only household access cannot change investments.");
  }
  return { actor, role: membership.role };
}

function matchingHousehold(expectedHouseholdId: string, actualHouseholdId: string): void {
  if (actualHouseholdId !== expectedHouseholdId) {
    throw new InvestmentAuthorizationError(
      "Investment request household does not match the authorized household.",
    );
  }
}

function timestampMilliseconds(value: string, label: string): number {
  const parsed = Date.parse(value);
  if (!Number.isSafeInteger(parsed))
    throw new TypeError(`${label} must be a valid RFC 3339 instant.`);
  return parsed;
}

function newestQuotes(book: InvestmentBook, evaluatedAt: string) {
  const quotes = new Map<string, InvestmentBook["quotes"][number]>();
  for (const assetId of new Set(book.quotes.map((candidate) => candidate.quote.assetId))) {
    const candidate = selectNewestEligibleInvestmentQuote(
      book.quotes.filter((observation) => observation.quote.assetId === assetId),
      evaluatedAt,
    );
    if (candidate !== undefined) {
      quotes.set(assetId, candidate);
    }
  }
  return quotes;
}

function freshnessLimit(
  observation: InvestmentBook["quotes"][number] | undefined,
  fallback: number,
) {
  return observation?.quote.source === "Alpaca IEX" ? 3600 : fallback;
}

export function createInvestmentService(
  options: Readonly<{
    verifier: AccessIdentityVerifier;
    store: InvestmentServiceStore;
    /** A trusted server clock. Client request data never supplies evaluation time. */
    clock: InvestmentServerClock;
    maxQuoteAgeSeconds?: number;
  }>,
) {
  const quoteAge = maxQuoteAgeSeconds(options.maxQuoteAgeSeconds ?? DEFAULT_MAX_QUOTE_AGE_SECONDS);

  const getBookForAuthorizedHousehold = async (
    householdId: string,
    role: HouseholdRole,
  ): Promise<HouseholdInvestmentBook> => {
    const evaluatedAt = options.clock();
    const [book, decisions, taxLotMetadata, pendingRuleReview] = await Promise.all([
      options.store.getInvestmentBook(householdId),
      options.store.listInvestmentDecisions(householdId),
      options.store.listTaxLotMetadata(householdId),
      role === "owner"
        ? (options.store.getPendingInvestmentRuleReview?.(householdId) ?? null)
        : null,
    ]);
    const investmentBook = { ...book, taxLotMetadata };
    const latestByAsset = newestQuotes(investmentBook, evaluatedAt);
    const lotById = new Map(investmentBook.lots.map((stored) => [stored.lot.id, stored] as const));
    const lotSummaries = investmentBook.lots.map((stored) => {
      const observation = latestByAsset.get(stored.lot.assetId);
      return Object.freeze({
        lot: stored,
        quoteId: observation?.id ?? null,
        quoteMaxAgeSeconds: freshnessLimit(observation, quoteAge),
        summary: summarizeInvestmentLot({
          lot: stored.lot,
          quote: observation?.quote,
          evaluatedAt,
          maxAgeSeconds: freshnessLimit(observation, quoteAge),
        }),
      });
    });
    const ruleEvaluations = investmentBook.rules.map((stored) => {
      const lot = lotById.get(stored.rule.lotId);
      if (lot === undefined)
        throw new Error(`Stored investment rule ${stored.rule.id} has no scoped lot.`);
      const observation = latestByAsset.get(lot.lot.assetId);
      const evaluation = evaluateSellRule({
        rule: stored.rule,
        lot: lot.lot,
        quote: observation?.quote,
        evaluatedAt,
        maxAgeSeconds: freshnessLimit(observation, quoteAge),
      });
      const metadata = taxLotMetadata.find((entry) => entry.metadata.lotId === lot.lot.id);
      const saleEconomics =
        evaluation.proposal === null
          ? null
          : calculateLotSaleEconomics({
              lotId: lot.lot.id,
              lotQuantity: lot.lot.quantity,
              saleQuantity: evaluation.proposal.quantity,
              basis: metadata?.metadata.adjustedCostBasis ?? null,
              unitPrice: evaluation.proposal.unitPrice,
              fees: null,
            });
      return Object.freeze({
        rule: stored,
        quoteId: observation?.id ?? null,
        quoteMaxAgeSeconds: freshnessLimit(observation, quoteAge),
        evaluation,
        saleEconomics,
        basisEvidence: metadata
          ? { revision: metadata.revision, source: metadata.metadata.source }
          : null,
      });
    });
    return Object.freeze({
      householdId,
      role,
      evaluatedAt,
      maxQuoteAgeSeconds: quoteAge,
      book: investmentBook,
      decisions,
      pendingRuleReview: role === "owner" ? pendingRuleReview : null,
      lotSummaries,
      ruleEvaluations,
    });
  };

  const getBook = async (request: InvestmentServiceRequest): Promise<HouseholdInvestmentBook> => {
    const householdId = request.householdId;
    const accessToken = request.accessToken;
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      { householdId, accessToken },
      false,
    );
    return getBookForAuthorizedHousehold(householdId, authorized.role);
  };

  const saveLot = async (
    request: InvestmentServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdInvestmentBook> => {
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      request,
      true,
    );
    const input = parseSaveInvestmentLotRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    await options.store.saveInvestmentLot({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  const appendQuote = async (
    request: InvestmentServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdInvestmentBook> => {
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      request,
      true,
    );
    const input = parseAppendInvestmentQuoteRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    if (
      timestampMilliseconds(input.quote.observedAt, "Quote observedAt") >
      timestampMilliseconds(options.clock(), "Evaluation time")
    ) {
      throw new RangeError("A future quote observation cannot be appended.");
    }
    await options.store.appendInvestmentQuote({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  const saveRule = async (
    request: InvestmentServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdInvestmentBook> => {
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      request,
      true,
    );
    const input = parseSaveSellRuleRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    await options.store.saveSellRule({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  const recordDecision = async (
    request: InvestmentServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdInvestmentBook> => {
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      request,
      true,
    );
    const input = parseRecordInvestmentDecisionRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    const book = await options.store.getInvestmentBook(request.householdId);
    const selectedQuote =
      input.quoteId === null
        ? undefined
        : book.quotes.find((observation) => observation.id === input.quoteId);
    await options.store.recordInvestmentDecision({
      ...input,
      actor: authorized.actor as AuditActor,
      maxQuoteAgeSeconds: freshnessLimit(selectedQuote, quoteAge),
      clock: options.clock,
    });
    return getBook(request);
  };

  const saveTaxLotMetadata = async (
    request: InvestmentServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdInvestmentBook> => {
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      request,
      true,
    );
    const input = parseSaveTaxLotMetadataRequest(request.input);
    matchingHousehold(request.householdId, input.householdId);
    await options.store.saveTaxLotMetadata({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  const stageRuleReview = async (
    request: InvestmentServiceRequest & Readonly<{ input: unknown }>,
  ): Promise<HouseholdInvestmentBook> => {
    const authorized = await authorizeInvestmentRequest(
      options.verifier,
      options.store,
      request,
      true,
    );
    if (authorized.role !== "owner")
      throw new InvestmentAuthorizationError(
        "Only a household owner can prepare investment rule reviews.",
      );
    if (!options.store.stageInvestmentRuleReview)
      throw new Error("Investment rule review storage is unavailable.");
    const input = parseStageRuleReviewInput(request.input);
    matchingHousehold(request.householdId, input.householdId);
    await options.store.stageInvestmentRuleReview({
      ...input,
      actor: authorized.actor as AuditActor,
    });
    return getBook(request);
  };

  return Object.freeze({
    getBook,
    getBookForAuthorizedHousehold,
    saveLot,
    appendQuote,
    saveRule,
    recordDecision,
    saveTaxLotMetadata,
    stageRuleReview,
  });
}
