import {
  CurrencyMismatchError,
  moneyFromDto,
  moneyToDto,
  sumMoney,
  type Money,
  type MoneyDto,
} from "./money.ts";

/** Provider- or manual-source state. Pending facts never enter posted activity totals. */
export type LedgerPostingStatus = "pending" | "posted";

/** A classification is supplied by reconciliation; this module never guesses from a description. */
export type LedgerClassification =
  | "purchase"
  | "refund"
  | "income"
  | "paycheck"
  | "opening-balance"
  | "transfer"
  | "card-repayment";

/**
 * Immutable imported/manual source fact. `sourceId` is a namespaced external
 * identity (for example, an account-scoped provider transaction identity), not
 * a mutable display label.
 */
export interface LedgerSourceTransactionDto {
  readonly sourceId: string;
  readonly accountId: string;
  /** Retained as supplied by the source; local date conversion belongs to the import adapter. */
  readonly postedAt: string;
  /** Signed account movement in exact integer minor units. */
  readonly amount: MoneyDto;
  readonly status: LedgerPostingStatus;
  readonly classification: LedgerClassification;
  /** A posted observation may explicitly replace an earlier pending observation with a different immutable source id. */
  readonly supersedesSourceId?: string;
}

export interface LedgerPairDto {
  readonly id: string;
  readonly kind: "transfer" | "card-repayment";
  /** Negative signed account movement. */
  readonly debitSourceId: string;
  /** Positive signed account movement of the same exact amount and currency. */
  readonly creditSourceId: string;
}

export interface ReconcileLedgerImportInput {
  readonly transactions: readonly LedgerSourceTransactionDto[];
  readonly pairs: readonly LedgerPairDto[];
}

export interface CanonicalLedgerEntryDto extends LedgerSourceTransactionDto {
  readonly amount: MoneyDto;
}

/** Posted operational activity only; transfers, card repayments, and openings are deliberately absent. */
export interface PostedLedgerTotalsDto {
  readonly currency: string;
  /** All posted income, including paycheck entries. */
  readonly income: MoneyDto;
  /** The paycheck subset of income, kept separate to trigger review workflows. */
  readonly paychecks: MoneyDto;
  /** Positive total of posted purchases, despite source purchases being signed negative movements. */
  readonly spending: MoneyDto;
  /** Income less purchases, not an account balance. */
  readonly netActivity: MoneyDto;
}

/** A movement the importer has not yet paired with its opposite account leg. */
export interface UnresolvedLedgerMovementDto {
  readonly sourceId: string;
  readonly classification: "transfer" | "card-repayment";
}

export interface LedgerReconciliationResult {
  /** New immutable canonical records; exact replays are deliberately absent. */
  readonly created: readonly CanonicalLedgerEntryDto[];
  readonly duplicateSourceIds: readonly string[];
  /** New pair decisions to persist atomically with their source records. */
  readonly createdPairs: readonly LedgerPairDto[];
  /** Exact pair replays are idempotent and deliberately absent from `createdPairs`. */
  readonly duplicatePairIds: readonly string[];
  /** Transfers and card repayments remain visible until their counterpart is reconciled. */
  readonly unresolvedMovements: readonly UnresolvedLedgerMovementDto[];
  /** Posted activity totals for `created` only; this is an import delta, not an account balance. */
  readonly createdPostedTotals: readonly PostedLedgerTotalsDto[];
}

export interface ReconcileLedgerImportOptions {
  /** Keep disabled until storage and all ledger consumers support posted corrections. */
  readonly allowPostedCorrections?: boolean;
}

export class InvalidLedgerReconciliationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidLedgerReconciliationInputError";
  }
}

export class DuplicateLedgerSourceConflictError extends Error {
  constructor(sourceId: string) {
    super(`Ledger source id ${sourceId} conflicts with an immutable existing record.`);
    this.name = "DuplicateLedgerSourceConflictError";
  }
}

export class DuplicateLedgerPairConflictError extends Error {
  constructor(pairId: string) {
    super(`Ledger pair id ${pairId} conflicts with an immutable existing pair decision.`);
    this.name = "DuplicateLedgerPairConflictError";
  }
}

/**
 * Canonicalizes a batch before persistence. A caller supplies already persisted
 * entries so a retry can return exact source replays as duplicates while
 * rejecting a changed payload under the same immutable source identity.
 */
export function reconcileLedgerImport(
  input: ReconcileLedgerImportInput,
  existingEntries: readonly CanonicalLedgerEntryDto[] = [],
  existingPairs: readonly LedgerPairDto[] = [],
  options: ReconcileLedgerImportOptions = {},
): LedgerReconciliationResult {
  const existingBySourceId = sourceIndex(existingEntries, "existing");
  const incomingBySourceId = sourceIndex(input.transactions, "incoming");
  const allBySourceId = new Map(existingBySourceId);
  for (const [sourceId, transaction] of incomingBySourceId) {
    if (!allBySourceId.has(sourceId)) allBySourceId.set(sourceId, transaction);
  }
  validateSupersedence(allBySourceId, options.allowPostedCorrections === true);
  const supersededSourceIds = new Set(
    [...allBySourceId.values()].flatMap((entry) =>
      entry.supersedesSourceId === undefined ? [] : [entry.supersedesSourceId],
    ),
  );
  const correctedPostedSourceIds = new Set(
    [...allBySourceId.values()].flatMap((entry) => {
      if (entry.supersedesSourceId === undefined) return [];
      return allBySourceId.get(entry.supersedesSourceId)?.status === "posted"
        ? [entry.supersedesSourceId]
        : [];
    }),
  );
  const hasPostedCorrections = correctedPostedSourceIds.size > 0;
  const previouslySupersededSourceIds = new Set(
    [...existingBySourceId.values()].flatMap((entry) =>
      entry.supersedesSourceId === undefined ? [] : [entry.supersedesSourceId],
    ),
  );
  const pairs = reconcilePairs(input.pairs, existingPairs, allBySourceId);
  if ([...correctedPostedSourceIds].some((sourceId) => pairs.pairedSourceIds.has(sourceId)))
    throw new InvalidLedgerReconciliationInputError(
      "A posted correction cannot replace a source already assigned to a transfer or card repayment pair.",
    );

  const created: CanonicalLedgerEntryDto[] = [];
  const duplicateSourceIds: string[] = [];
  for (const transaction of input.transactions) {
    const canonical = canonicalize(transaction);
    const existing = existingBySourceId.get(canonical.sourceId);
    if (existing !== undefined) {
      if (!sameSource(existing, canonical))
        throw new DuplicateLedgerSourceConflictError(canonical.sourceId);
      duplicateSourceIds.push(canonical.sourceId);
    } else {
      created.push(canonical);
    }
  }

  return {
    created,
    duplicateSourceIds,
    createdPairs: pairs.created,
    duplicatePairIds: pairs.duplicateIds,
    unresolvedMovements: [...allBySourceId.values()]
      .filter(
        (
          entry,
      ): entry is CanonicalLedgerEntryDto & { classification: "transfer" | "card-repayment" } =>
          (entry.classification === "transfer" || entry.classification === "card-repayment") &&
          (!hasPostedCorrections || !supersededSourceIds.has(entry.sourceId)) &&
          !pairs.pairedSourceIds.has(entry.sourceId),
      )
      .map((entry) => ({ sourceId: entry.sourceId, classification: entry.classification })),
    createdPostedTotals: hasPostedCorrections
      ? postedTotalsDelta(
          [...allBySourceId.values()].filter(
            (entry) => !supersededSourceIds.has(entry.sourceId),
          ),
          [...existingBySourceId.values()].filter(
            (entry) => !previouslySupersededSourceIds.has(entry.sourceId),
          ),
        )
      : postedTotals(created),
  };
}

function sourceIndex(
  transactions: readonly LedgerSourceTransactionDto[],
  context: "incoming" | "existing",
): ReadonlyMap<string, LedgerSourceTransactionDto> {
  const bySourceId = new Map<string, LedgerSourceTransactionDto>();
  for (const transaction of transactions) {
    const canonical = canonicalize(transaction);
    const prior = bySourceId.get(canonical.sourceId);
    if (prior !== undefined) {
      if (context === "existing" && sameSource(prior, canonical)) {
        throw new InvalidLedgerReconciliationInputError(
          `Persisted records repeat source id ${canonical.sourceId}.`,
        );
      }
      throw new DuplicateLedgerSourceConflictError(canonical.sourceId);
    }
    bySourceId.set(canonical.sourceId, canonical);
  }
  return bySourceId;
}

function canonicalize(transaction: LedgerSourceTransactionDto): CanonicalLedgerEntryDto {
  assertText(transaction.sourceId, "Source");
  assertText(transaction.accountId, "Account");
  assertText(transaction.postedAt, "Posted timestamp");
  assertPostingStatus(transaction.status);
  assertClassification(transaction.classification);
  const amount = moneyFromDto(transaction.amount);
  assertSign(transaction.classification, amount);
  return { ...transaction, amount: moneyToDto(amount) };
}

function reconcilePairs(
  requestedPairs: readonly LedgerPairDto[],
  existingPairs: readonly LedgerPairDto[],
  transactions: ReadonlyMap<string, LedgerSourceTransactionDto>,
): Readonly<{
  created: readonly LedgerPairDto[];
  duplicateIds: readonly string[];
  pairedSourceIds: ReadonlySet<string>;
}> {
  const persistedById = new Map<string, LedgerPairDto>();
  const pairedSources = new Set<string>();
  for (const pair of existingPairs) {
    assertPair(pair, transactions);
    if (persistedById.has(pair.id))
      throw new InvalidLedgerReconciliationInputError(
        `Persisted records repeat ledger pair id ${pair.id}.`,
      );
    if (pairedSources.has(pair.debitSourceId) || pairedSources.has(pair.creditSourceId)) {
      throw new InvalidLedgerReconciliationInputError(
        "Persisted pair decisions assign a source record more than once.",
      );
    }
    persistedById.set(pair.id, pair);
    pairedSources.add(pair.debitSourceId);
    pairedSources.add(pair.creditSourceId);
  }

  const requestedIds = new Set<string>();
  const created: LedgerPairDto[] = [];
  const duplicateIds: string[] = [];
  for (const pair of requestedPairs) {
    assertText(pair.id, "Pair");
    if (requestedIds.has(pair.id))
      throw new InvalidLedgerReconciliationInputError(
        `Duplicate requested ledger pair id ${pair.id}.`,
      );
    requestedIds.add(pair.id);
    const persisted = persistedById.get(pair.id);
    if (persisted !== undefined) {
      if (!samePair(persisted, pair)) throw new DuplicateLedgerPairConflictError(pair.id);
      duplicateIds.push(pair.id);
      continue;
    }
    assertPair(pair, transactions);
    if (pairedSources.has(pair.debitSourceId) || pairedSources.has(pair.creditSourceId)) {
      throw new InvalidLedgerReconciliationInputError(
        "A transfer or card repayment source record can belong to only one pair.",
      );
    }
    pairedSources.add(pair.debitSourceId);
    pairedSources.add(pair.creditSourceId);
    created.push({ ...pair });
  }
  return { created, duplicateIds, pairedSourceIds: pairedSources };
}

function assertPair(
  pair: LedgerPairDto,
  transactions: ReadonlyMap<string, LedgerSourceTransactionDto>,
): void {
  assertText(pair.id, "Pair");
  if (pair.kind !== "transfer" && pair.kind !== "card-repayment") {
    throw new InvalidLedgerReconciliationInputError(`Unknown ledger pair kind: ${pair.kind}.`);
  }
  if (pair.debitSourceId === pair.creditSourceId) {
    throw new InvalidLedgerReconciliationInputError(
      "A ledger pair requires two different source records.",
    );
  }
  const debit = transactions.get(pair.debitSourceId);
  const credit = transactions.get(pair.creditSourceId);
  if (debit === undefined || credit === undefined) {
    throw new InvalidLedgerReconciliationInputError(
      `Ledger pair ${pair.id} must reference imported or persisted transactions.`,
    );
  }
  if (debit.accountId === credit.accountId) {
    throw new InvalidLedgerReconciliationInputError(
      `Ledger pair ${pair.id} must span two different accounts.`,
    );
  }
  if (debit.classification !== pair.kind || credit.classification !== pair.kind) {
    throw new InvalidLedgerReconciliationInputError(
      `Ledger pair ${pair.id} classification must be ${pair.kind}.`,
    );
  }
  if (debit.status !== credit.status) {
    throw new InvalidLedgerReconciliationInputError(
      `Ledger pair ${pair.id} cannot mix pending and posted legs.`,
    );
  }
  const debitAmount = moneyFromDto(debit.amount);
  const creditAmount = moneyFromDto(credit.amount);
  if (debitAmount.currency !== creditAmount.currency)
    throw new CurrencyMismatchError(debitAmount.currency, creditAmount.currency);
  if (
    debitAmount.minor >= 0n ||
    creditAmount.minor <= 0n ||
    debitAmount.minor + creditAmount.minor !== 0n
  ) {
    throw new InvalidLedgerReconciliationInputError(
      `Ledger pair ${pair.id} must have equal and opposite signed amounts.`,
    );
  }
}

function validateSupersedence(
  entries: ReadonlyMap<string, LedgerSourceTransactionDto>,
  allowPostedCorrections: boolean,
): void {
  const successorBySource = new Map<string, string>();
  for (const transaction of entries.values()) {
    if (transaction.supersedesSourceId === undefined) continue;
    const prior = successorBySource.get(transaction.supersedesSourceId);
    if (prior !== undefined && prior !== transaction.sourceId) {
      throw new InvalidLedgerReconciliationInputError(
        "A source observation can be replaced by only one posted observation.",
      );
    }
    successorBySource.set(transaction.supersedesSourceId, transaction.sourceId);
  }
  for (const transaction of entries.values()) {
    if (transaction.supersedesSourceId === undefined) continue;
    assertText(transaction.supersedesSourceId, "Superseded source id");
    if (transaction.status !== "posted") {
      throw new InvalidLedgerReconciliationInputError(
        "Only a posted observation can supersede a pending observation.",
      );
    }
    const prior = entries.get(transaction.supersedesSourceId);
    if (prior === undefined) {
      throw new InvalidLedgerReconciliationInputError(
        `Superseded source ${transaction.supersedesSourceId} is not available for reconciliation.`,
      );
    }
    if (prior.status === "posted" && !allowPostedCorrections) {
      throw new InvalidLedgerReconciliationInputError(
        "A posted observation may supersede a posted observation only when posted corrections are enabled.",
      );
    }
    if (
      prior.accountId !== transaction.accountId ||
      prior.classification !== transaction.classification
    ) {
      throw new InvalidLedgerReconciliationInputError(
        "A posted observation must preserve the account and classification it supersedes.",
      );
    }
    const priorAmount = moneyFromDto(prior.amount);
    const nextAmount = moneyFromDto(transaction.amount);
    if (priorAmount.currency !== nextAmount.currency)
      throw new CurrencyMismatchError(priorAmount.currency, nextAmount.currency);
    if (
      priorAmount.minor !== 0n &&
      nextAmount.minor !== 0n &&
      priorAmount.minor < 0n !== nextAmount.minor < 0n
    ) {
      throw new InvalidLedgerReconciliationInputError(
        "A posted observation cannot reverse the signed direction of the source it supersedes.",
      );
    }
  }

  const visited = new Set<string>();
  for (const sourceId of entries.keys()) {
    const path = new Set<string>();
    let current: string | undefined = sourceId;
    while (current !== undefined) {
      if (path.has(current))
        throw new InvalidLedgerReconciliationInputError("Ledger correction chains cannot contain cycles.");
      if (visited.has(current)) break;
      path.add(current);
      current = entries.get(current)?.supersedesSourceId;
    }
    for (const item of path) visited.add(item);
  }
}

function postedTotals(
  entries: readonly CanonicalLedgerEntryDto[],
): readonly PostedLedgerTotalsDto[] {
  const amountsByCurrency = new Map<
    string,
    { income: Money[]; paychecks: Money[]; spending: Money[] }
  >();
  for (const entry of entries) {
    if (entry.status !== "posted" || !isActivity(entry.classification)) continue;
    const amount = moneyFromDto(entry.amount);
    const totals = amountsByCurrency.get(amount.currency) ?? {
      income: [],
      paychecks: [],
      spending: [],
    };
    if (entry.classification === "purchase" || entry.classification === "refund") {
      totals.spending.push({ ...amount, minor: -amount.minor });
    } else {
      totals.income.push(amount);
      if (entry.classification === "paycheck") totals.paychecks.push(amount);
    }
    amountsByCurrency.set(amount.currency, totals);
  }
  return [...amountsByCurrency.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([currency, amounts]) => {
      const income = sumMoney(currency, amounts.income);
      const paychecks = sumMoney(currency, amounts.paychecks);
      const spending = sumMoney(currency, amounts.spending);
      return {
        currency,
        income: moneyToDto(income),
        paychecks: moneyToDto(paychecks),
        spending: moneyToDto(spending),
        netActivity: moneyToDto({ currency, minor: income.minor - spending.minor }),
      };
    });
}

function postedTotalsDelta(
  effectiveAfter: readonly LedgerSourceTransactionDto[],
  effectiveBefore: readonly LedgerSourceTransactionDto[],
): readonly PostedLedgerTotalsDto[] {
  const after = new Map(postedTotals(effectiveAfter).map((item) => [item.currency, item]));
  const before = new Map(postedTotals(effectiveBefore).map((item) => [item.currency, item]));
  const currencies = [...new Set([...after.keys(), ...before.keys()])].sort((a, b) =>
    a.localeCompare(b),
  );
  return currencies.flatMap((currency) => {
    const current = after.get(currency);
    const prior = before.get(currency);
    const delta = (key: "income" | "paychecks" | "spending" | "netActivity") =>
      moneyToDto({
        currency,
        minor:
          (current ? moneyFromDto(current[key]).minor : 0n) -
          (prior ? moneyFromDto(prior[key]).minor : 0n),
      });
    const result: PostedLedgerTotalsDto = {
      currency,
      income: delta("income"),
      paychecks: delta("paychecks"),
      spending: delta("spending"),
      netActivity: delta("netActivity"),
    };
    return [result.income, result.paychecks, result.spending, result.netActivity].some(
      (value) => moneyFromDto(value).minor !== 0n,
    )
      ? [result]
      : [];
  });
}

function isActivity(
  classification: LedgerClassification,
): classification is "purchase" | "refund" | "income" | "paycheck" {
  return (
    classification === "purchase" ||
    classification === "refund" ||
    classification === "income" ||
    classification === "paycheck"
  );
}

function assertSign(classification: LedgerClassification, amount: Money): void {
  if (classification === "purchase" && amount.minor >= 0n) {
    throw new InvalidLedgerReconciliationInputError(
      "A purchase must be a negative signed account movement.",
    );
  }
  if (
    (classification === "refund" || classification === "income" || classification === "paycheck") &&
    amount.minor <= 0n
  ) {
    throw new InvalidLedgerReconciliationInputError(
      `${classification} must be a positive signed account movement.`,
    );
  }
  if (
    (classification === "transfer" || classification === "card-repayment") &&
    amount.minor === 0n
  ) {
    throw new InvalidLedgerReconciliationInputError(`${classification} legs cannot be zero.`);
  }
}

function assertPostingStatus(status: string): asserts status is LedgerPostingStatus {
  if (status !== "pending" && status !== "posted") {
    throw new InvalidLedgerReconciliationInputError(`Unknown ledger posting status: ${status}.`);
  }
}

function assertClassification(
  classification: string,
): asserts classification is LedgerClassification {
  if (
    classification !== "purchase" &&
    classification !== "refund" &&
    classification !== "income" &&
    classification !== "paycheck" &&
    classification !== "opening-balance" &&
    classification !== "transfer" &&
    classification !== "card-repayment"
  ) {
    throw new InvalidLedgerReconciliationInputError(
      `Unknown ledger classification: ${classification}.`,
    );
  }
}

function assertText(value: string, context: string): void {
  if (value.trim().length === 0)
    throw new InvalidLedgerReconciliationInputError(`${context} is required.`);
}

function sameSource(left: LedgerSourceTransactionDto, right: LedgerSourceTransactionDto): boolean {
  const leftAmount = moneyFromDto(left.amount);
  const rightAmount = moneyFromDto(right.amount);
  return (
    left.sourceId === right.sourceId &&
    left.accountId === right.accountId &&
    left.postedAt === right.postedAt &&
    left.status === right.status &&
    left.classification === right.classification &&
    left.supersedesSourceId === right.supersedesSourceId &&
    leftAmount.currency === rightAmount.currency &&
    leftAmount.minor === rightAmount.minor
  );
}

function samePair(left: LedgerPairDto, right: LedgerPairDto): boolean {
  return (
    left.id === right.id &&
    left.kind === right.kind &&
    left.debitSourceId === right.debitSourceId &&
    left.creditSourceId === right.creditSourceId
  );
}
