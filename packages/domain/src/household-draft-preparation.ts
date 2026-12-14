import { parseSetupDraft } from "./setup-validation.ts";
import type { SetupDraftDto, SetupValue } from "./setup.ts";
import type { CalendarDate, PaymentSchedule } from "./schedules.ts";
import type { MoneyDto } from "./money.ts";
import {
  validateHouseholdStrategy,
  type AllocationAmount,
  type AllocationTarget,
  type BudgetCategory,
  type BudgetSchedule,
  type StrategyAllocation,
} from "./household-strategy.ts";
import { parseHouseholdStrategyInput } from "./household-strategy-validation.ts";
import {
  parsePreparedReserveReviewDraft,
  type PreparedReserveReviewDraft,
} from "./prepared-reserve-review.ts";
import {
  prepareInvestmentRuleCandidates,
  type PreparedInvestmentRuleCandidate,
} from "./prepared-investment-rule-candidates.ts";

export { parsePreparedReserveReviewDraft } from "./prepared-reserve-review.ts";
export type { PreparedReserveReviewDraft } from "./prepared-reserve-review.ts";
export { parsePreparedInvestmentRuleCandidates } from "./prepared-investment-rule-candidates.ts";
export type {
  PreparedInvestmentRuleCandidate,
  PreparedInvestmentRulePreparation,
  PreparedInvestmentRuleTrigger,
} from "./prepared-investment-rule-candidates.ts";

type UnknownRecord = Record<string, unknown>;

export type HouseholdDraftMapping = Readonly<{
  goals?: Readonly<{
    emergencyReserve?: Readonly<{
      id?: string;
      label?: string;
      minimum?: MoneyDto | null;
      monthlySpending?: MoneyDto | null;
      reportedBalanceOn?: CalendarDate | null;
      source?: string;
    }>;
  }>;
  setup?: Readonly<{
    incomeSourceId?: string;
    incomeSchedule?: PaymentSchedule;
    householdTimeZone?: string;
    asOfOn?: CalendarDate;
    availableFunds?: MoneyDto;
    obligations?: readonly Readonly<{
      id: string;
      label: string;
      amount: SetupValue<MoneyDto>;
      schedule: PaymentSchedule;
      nextDueOn: CalendarDate;
      essential: boolean;
    }>[];
    emptyObligationsAcknowledged?: boolean;
  }>;
  strategy?: Readonly<{
    allocationIds?: Readonly<Record<string, string>>;
    targets?: Readonly<Record<string, AllocationTarget>>;
    schedules?: Readonly<Record<string, BudgetSchedule>>;
    startsOn?: Readonly<Record<string, CalendarDate>>;
    endsOn?: Readonly<Record<string, CalendarDate | null>>;
    monthlyCategoryIds?: Readonly<Record<string, string>>;
    monthlyCategoryAllocationIds?: Readonly<Record<string, string>>;
    monthlyCategoryFunding?: Readonly<Record<string, "available-cash">>;
    monthlyCategorySchedules?: Readonly<
      Record<string, Extract<PaymentSchedule, { kind: "monthly" }>>
    >;
    monthlyCategoryStartsOn?: Readonly<Record<string, CalendarDate>>;
    monthlyCategoryEndsOn?: Readonly<Record<string, CalendarDate | null>>;
  }>;
}>;

export type PreparedStrategyAllocation = StrategyAllocation & Readonly<{ sourceKey: string }>;
export type PreparedStrategyCategory = Readonly<{
  id: string;
  label: string;
}>;

export type PreparedBudgetCandidate = Readonly<{
  sourceKey: string;
  label: string;
  targetKind: AllocationTarget["kind"];
  funding: "available-cash" | "payroll-withheld";
  amount:
    | Readonly<{ kind: "fixed"; amount: MoneyDto }>
    | Readonly<{
        kind: "percentage";
        basis: "gross-pay" | "confirmed-net-pay";
        basisPoints: number;
      }>;
  cadenceHint: "monthly" | "per-paycheck" | null;
}>;

export type PreparedIncomeCandidate = Readonly<{
  sourceRow: number;
  label: string;
  grossPay: SetupValue<MoneyDto>;
  scheduleKindHint: PaymentSchedule["kind"] | null;
}>;

export type PreparedBudgetImportDraft = Readonly<{
  currency: string | null;
  allocations: readonly StrategyAllocation[];
  categories: readonly BudgetCategory[];
  candidates: readonly PreparedBudgetCandidate[];
}>;

export type PreparedBudgetReview = Readonly<{
  id: string;
  setupRevision: number;
  budget: PreparedBudgetImportDraft;
}>;

export type PreparedBudgetStageUpdate = Readonly<{
  expectedStageId: string | null;
  budget: PreparedBudgetImportDraft | null;
}>;

export type DiscardPreparedBudgetReviewInput = Readonly<{
  expectedStageId: string;
  requestId: string;
}>;

export class PreparedBudgetImportConflictError extends TypeError {
  constructor(message: string) {
    super(message);
    this.name = "PreparedBudgetImportConflictError";
  }
}

export function mergePreparedBudgetImport(
  existing: Readonly<{
    currency: string;
    allocations: readonly StrategyAllocation[];
    categories: readonly BudgetCategory[];
  }>,
  imported: PreparedBudgetImportDraft,
): Readonly<{ allocations: readonly StrategyAllocation[]; categories: readonly BudgetCategory[] }> {
  if (imported.currency !== null && imported.currency !== existing.currency)
    throw new PreparedBudgetImportConflictError(
      "The prepared plan uses a different household currency.",
    );
  const allocations = [...existing.allocations];
  for (const incoming of imported.allocations) {
    const sameId = allocations.find((current) => current.id === incoming.id);
    if (sameId) {
      if (JSON.stringify(sameId) === JSON.stringify(incoming)) continue;
      throw new PreparedBudgetImportConflictError(
        `Allocation ID ${incoming.id} already exists with different details.`,
      );
    }
    const sameTarget = allocations.find(
      (current) =>
        current.target.kind === incoming.target.kind && current.target.id === incoming.target.id,
    );
    if (sameTarget)
      throw new PreparedBudgetImportConflictError(
        `The household already has an allocation for ${incoming.target.kind} ${incoming.target.id}.`,
      );
    allocations.push(incoming);
  }
  const categories = [...existing.categories];
  for (const incoming of imported.categories) {
    const current = categories.find((category) => category.id === incoming.id);
    if (current) {
      if (current.label === incoming.label) continue;
      throw new PreparedBudgetImportConflictError(
        `Budget category ${incoming.id} already exists with a different label.`,
      );
    }
    categories.push(incoming);
  }
  return { allocations, categories };
}

export type HouseholdDraftPreparation = Readonly<{
  version: 1;
  setupDraft: SetupDraftDto | null;
  incomeCandidates: readonly PreparedIncomeCandidate[];
  budgetCandidates: readonly PreparedBudgetCandidate[];
  strategyDraft: Readonly<{
    currency: string | null;
    allocations: readonly PreparedStrategyAllocation[];
    categories: readonly PreparedStrategyCategory[];
  }> | null;
  reserveDraft?: PreparedReserveReviewDraft | null;
  investmentRuleCandidates?: readonly PreparedInvestmentRuleCandidate[];
  missing: readonly string[];
}>;

const record = (value: unknown): UnknownRecord | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const statusValue = (value: unknown): SetupValue<string> => {
  const object = record(value);
  if (!object || typeof object.value !== "string") return { status: "not-entered" };
  if (object.status === "known" || object.status === "estimated")
    return { status: object.status, value: object.value };
  if (object.status === "source-context") return { status: "estimated", value: object.value };
  return { status: "not-entered" };
};
const moneyValue = (value: unknown): MoneyDto | null => {
  const object = record(value);
  if (
    !object ||
    typeof object.currency !== "string" ||
    typeof object.minor !== "string" ||
    !/^(?:0|[1-9]\d*|-[1-9]\d*)$/.test(object.minor)
  )
    return null;
  return { currency: object.currency, minor: object.minor };
};
const add = (missing: Set<string>, condition: boolean, code: string) => {
  if (condition) missing.add(code);
};
const safeToken = (value: unknown): string | null =>
  typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value) ? value : null;
const noValue = <T>(): SetupValue<T> => ({ status: "not-entered" });
const hasOnlyKeys = (value: unknown, keys: readonly string[]) => {
  const object = record(value);
  return !!object && Object.keys(object).every((key) => keys.includes(key));
};
const INCOME_CANDIDATE_LIMIT = 100;
const BUDGET_CANDIDATE_LIMIT = 256;
const allocationTargetKinds: readonly AllocationTarget["kind"][] = [
  "obligation",
  "debt",
  "mortgage-principal",
  "reserve",
  "investment",
  "budget-category",
];
const isAllocationTargetKind = (value: unknown): value is AllocationTarget["kind"] =>
  allocationTargetKinds.some((kind) => kind === value);
const candidateLabel = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 && value.length <= 160 ? value : null;
const candidateCadence = (value: unknown): PreparedBudgetCandidate["cadenceHint"] =>
  value === "monthly" || value === "per-paycheck" ? value : null;
const validCandidateCombination = (
  kind: AllocationTarget["kind"],
  funding: PreparedBudgetCandidate["funding"],
  amount: PreparedBudgetCandidate["amount"],
) =>
  !(funding === "payroll-withheld" && kind !== "investment" && kind !== "reserve") &&
  !(funding === "payroll-withheld" && amount.kind === "percentage" && amount.basis !== "gross-pay");

export class InvalidPreparedBudgetCandidatesError extends TypeError {
  constructor() {
    super("Prepared budget candidates are invalid.");
    this.name = "InvalidPreparedBudgetCandidatesError";
  }
}

/** Strictly parses the optional candidate array in a prepared household file. */
export function parsePreparedBudgetCandidates(value: unknown): readonly PreparedBudgetCandidate[] {
  const fail = (): never => {
    throw new InvalidPreparedBudgetCandidatesError();
  };
  if (!Array.isArray(value) || value.length > BUDGET_CANDIDATE_LIMIT) return fail();
  const keys = new Set<string>();
  return value.map((candidateValue) => {
    const candidate = record(candidateValue);
    if (
      !candidate ||
      !hasOnlyKeys(candidate, [
        "sourceKey",
        "label",
        "targetKind",
        "funding",
        "amount",
        "cadenceHint",
      ])
    )
      return fail();
    const sourceKey = candidate.sourceKey;
    const label = candidateLabel(candidate.label);
    const targetKind = candidate.targetKind;
    const funding = candidate.funding;
    const cadenceHint = candidateCadence(candidate.cadenceHint);
    if (
      typeof sourceKey !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sourceKey) ||
      keys.has(sourceKey)
    )
      return fail();
    keys.add(sourceKey);
    if (!label || !isAllocationTargetKind(targetKind)) return fail();
    if (funding !== "available-cash" && funding !== "payroll-withheld") return fail();
    if (candidate.cadenceHint !== null && cadenceHint === null) return fail();
    const amountValue = record(candidate.amount);
    if (
      !amountValue ||
      !hasOnlyKeys(
        amountValue,
        amountValue.kind === "fixed" ? ["kind", "amount"] : ["kind", "basis", "basisPoints"],
      )
    )
      return fail();
    let amount: PreparedBudgetCandidate["amount"];
    if (amountValue.kind === "fixed") {
      const fixed = moneyValue(amountValue.amount);
      if (
        !fixed ||
        !hasOnlyKeys(amountValue.amount, ["currency", "minor"]) ||
        fixed.minor.length > 64 ||
        !/^[A-Z]{3}$/.test(fixed.currency) ||
        BigInt(fixed.minor) < 0n
      )
        return fail();
      amount = { kind: "fixed", amount: fixed };
    } else if (amountValue.kind === "percentage") {
      if (
        (amountValue.basis !== "gross-pay" && amountValue.basis !== "confirmed-net-pay") ||
        typeof amountValue.basisPoints !== "number" ||
        !Number.isSafeInteger(amountValue.basisPoints) ||
        amountValue.basisPoints < 0 ||
        amountValue.basisPoints > 10000
      )
        return fail();
      amount = {
        kind: "percentage",
        basis: amountValue.basis,
        basisPoints: amountValue.basisPoints,
      };
    } else return fail();
    if (!validCandidateCombination(targetKind, funding, amount)) return fail();
    return { sourceKey, label, targetKind, funding, amount, cadenceHint };
  });
}

/** Parses only the versioned, explicitly mapped budget handoff from a prepared plan. */
export function parsePreparedBudgetImport(value: unknown): PreparedBudgetImportDraft {
  const fail = (): never => {
    throw new TypeError("Prepared budget import is invalid.");
  };
  const input = record(value);
  if (
    !input ||
    input.version !== 1 ||
    !Object.hasOwn(input, "strategyDraft") ||
    !Object.hasOwn(input, "budgetCandidates")
  )
    return fail();
  const candidates = parsePreparedBudgetCandidates(input.budgetCandidates);
  if (input.strategyDraft === null)
    return { currency: null, allocations: [], categories: [], candidates };
  const strategy = record(input.strategyDraft);
  if (
    !strategy ||
    !hasOnlyKeys(strategy, ["currency", "allocations", "categories"]) ||
    typeof strategy.currency !== "string" ||
    !/^[A-Z]{3}$/.test(strategy.currency) ||
    !Array.isArray(strategy.allocations) ||
    strategy.allocations.length > 256 ||
    !Array.isArray(strategy.categories) ||
    strategy.categories.length > 256
  )
    return fail();
  const sourceKeys = new Set<string>();
  const allocations = strategy.allocations.map((value) => {
    const mapped = record(value);
    const sourceKey = mapped ? safeToken(mapped.sourceKey) : null;
    if (!mapped || !Object.hasOwn(mapped, "sourceKey") || !sourceKey || sourceKeys.has(sourceKey))
      return fail();
    sourceKeys.add(sourceKey);
    const { sourceKey: _validatedSourceKey, ...policy } = mapped;
    // The existing request parser enforces the complete persisted allocation shape.
    return parseHouseholdStrategyInput({
      currency: strategy.currency,
      allocations: [policy],
      expectedRevision: 0,
      requestId: "prepared-import",
    }).allocations[0];
  });
  const categories = strategy.categories.map((value) => {
    const category = record(value);
    const id = category ? safeToken(category.id) : null;
    if (
      !category ||
      !hasOnlyKeys(category, ["id", "label"]) ||
      !id ||
      typeof category.label !== "string"
    )
      return fail();
    return { id, label: category.label };
  });
  if (
    candidates.some(
      (candidate) =>
        candidate.amount.kind === "fixed" && candidate.amount.amount.currency !== strategy.currency,
    )
  )
    return fail();
  try {
    validateHouseholdStrategy({
      householdId: "prepared-import",
      revision: 1,
      currency: strategy.currency,
      allocations,
      categories,
    });
  } catch {
    return fail();
  }
  return { currency: strategy.currency, allocations, categories, candidates };
}

/** Validates the normalized budget DTO persisted by the private staging API. */
export function parsePreparedBudgetImportDraft(value: unknown): PreparedBudgetImportDraft {
  const fail = (): never => {
    throw new TypeError("Prepared budget review is invalid.");
  };
  const input = record(value);
  if (!input || !hasOnlyKeys(input, ["currency", "allocations", "categories", "candidates"]))
    return fail();
  const candidates = parsePreparedBudgetCandidates(input.candidates);
  if (
    input.currency !== null &&
    (typeof input.currency !== "string" || !/^[A-Z]{3}$/.test(input.currency))
  )
    return fail();
  if (
    !Array.isArray(input.allocations) ||
    input.allocations.length > 256 ||
    !Array.isArray(input.categories) ||
    input.categories.length > 256
  )
    return fail();
  const categories = input.categories.map((value) => {
    const category = record(value);
    const id = category ? safeToken(category.id) : null;
    if (
      !category ||
      !hasOnlyKeys(category, ["id", "label"]) ||
      !id ||
      typeof category.label !== "string"
    )
      return fail();
    return { id, label: category.label };
  });
  const currency = input.currency;
  if (currency === null && input.allocations.length > 0) return fail();
  const strategyCurrency = currency ?? "USD";
  const parsed = parseHouseholdStrategyInput({
    currency: strategyCurrency,
    allocations: input.allocations,
    categories,
    expectedRevision: 0,
    requestId: "prepared-review",
  });
  if (
    currency !== null &&
    candidates.some(
      (candidate) =>
        candidate.amount.kind === "fixed" && candidate.amount.amount.currency !== currency,
    )
  )
    return fail();
  try {
    validateHouseholdStrategy({
      householdId: "prepared-review",
      revision: 1,
      currency: strategyCurrency,
      allocations: parsed.allocations,
      categories: parsed.categories,
    });
  } catch {
    return fail();
  }
  return {
    currency,
    allocations: parsed.allocations,
    categories: parsed.categories ?? [],
    candidates,
  };
}
function scheduleKindHint(value: unknown): PaymentSchedule["kind"] | null {
  switch (value) {
    case "weekly":
    case "fortnightly":
    case "semimonthly":
    case "monthly":
    case "irregular":
      return value;
    default:
      return null;
  }
}
function isValidIncomeSchedule(value: unknown): value is PaymentSchedule {
  try {
    parseSetupDraft({
      baseCurrency: { status: "known", value: "USD" },
      householdTimeZone: { status: "not-entered" },
      asOfOn: { status: "not-entered" },
      availableFunds: { status: "not-entered" },
      incomeSources: {
        status: "known",
        value: [
          {
            id: "income-schedule-check",
            label: "Schedule check",
            schedule: value,
            pay: {
              mode: "gross",
              grossPay: { status: "known", value: { currency: "USD", minor: "0" } },
              payrollDeductions: { status: "not-entered" },
            },
          },
        ],
      },
      obligations: { status: "not-entered" },
      emptyObligationsAcknowledged: false,
    });
    return true;
  } catch {
    return false;
  }
}

export class InvalidPreparedIncomeCandidatesError extends TypeError {
  constructor() {
    super("Prepared income candidates are invalid.");
    this.name = "InvalidPreparedIncomeCandidatesError";
  }
}

/** Strictly parses the optional candidate array in a prepared household file. */
export function parsePreparedIncomeCandidates(value: unknown): readonly PreparedIncomeCandidate[] {
  const fail = (): never => {
    throw new InvalidPreparedIncomeCandidatesError();
  };
  if (!Array.isArray(value) || value.length > INCOME_CANDIDATE_LIMIT)
    throw new InvalidPreparedIncomeCandidatesError();
  const rows = new Set<number>();
  return value.map((candidateValue) => {
    const candidate = record(candidateValue);
    if (
      !candidate ||
      !hasOnlyKeys(candidate, ["sourceRow", "label", "grossPay", "scheduleKindHint"])
    )
      return fail();
    const sourceRow = candidate.sourceRow;
    if (
      typeof sourceRow !== "number" ||
      !Number.isSafeInteger(sourceRow) ||
      sourceRow < 0 ||
      rows.has(sourceRow)
    )
      return fail();
    rows.add(sourceRow);
    const hint = scheduleKindHint(candidate.scheduleKindHint);
    if (candidate.scheduleKindHint !== null && hint === null) return fail();

    const grossPay = record(candidate.grossPay);
    if (!grossPay || !hasOnlyKeys(grossPay, ["status", "value"])) return fail();
    if (grossPay.status !== "known" && grossPay.status !== "estimated") return fail();
    const amount = moneyValue(grossPay.value);
    if (!amount || BigInt(amount.minor) < 0n) return fail();
    try {
      const parsed = parseSetupDraft({
        baseCurrency: { status: "known", value: amount.currency },
        householdTimeZone: { status: "not-entered" },
        asOfOn: { status: "not-entered" },
        availableFunds: { status: "not-entered" },
        incomeSources: {
          status: grossPay.status,
          value: [
            {
              id: `candidate-${sourceRow}`,
              label: candidate.label,
              schedule: { kind: "irregular", expectedOn: [] },
              pay: {
                mode: "gross",
                grossPay: { status: grossPay.status, value: amount },
                payrollDeductions: { status: "not-entered" },
              },
            },
          ],
        },
        obligations: { status: "not-entered" },
        emptyObligationsAcknowledged: false,
      });
      const income =
        parsed.incomeSources.status === "not-entered" ? null : parsed.incomeSources.value[0];
      if (!income || income.pay.mode !== "gross") return fail();
      return {
        sourceRow,
        label: income.label,
        grossPay: income.pay.grossPay,
        scheduleKindHint: hint,
      };
    } catch {
      return fail();
    }
  });
}
const monthlySchedule = (value: unknown): Extract<PaymentSchedule, { kind: "monthly" }> | null => {
  const object = record(value);
  const day = record(object?.day);
  if (object?.kind !== "monthly" || !day) return null;
  if (day.policy === "last-day") return { kind: "monthly", day: { policy: "last-day" } };
  if (
    day.policy === "exact-day" &&
    typeof day.day === "number" &&
    Number.isSafeInteger(day.day) &&
    day.day >= 1 &&
    day.day <= 28
  )
    return { kind: "monthly", day: { policy: "exact-day", day: day.day } };
  return null;
};

/** Maps only the documented source fields. Missing references and dates remain machine-readable. */
export function prepareHouseholdDraft(
  sourceValueUnknown: unknown,
  mappingValueUnknown: unknown = {},
): HouseholdDraftPreparation {
  const missing = new Set<string>();
  const source = record(sourceValueUnknown);
  const setupSource = record(source?.setup);
  const strategySource = record(source?.strategy);
  const mappingObject = record(mappingValueUnknown);
  const mappingShapeValid =
    hasOnlyKeys(mappingValueUnknown, ["setup", "strategy", "goals"]) &&
    (!Object.hasOwn(mappingObject ?? {}, "setup") ||
      hasOnlyKeys(mappingObject?.setup, [
        "incomeSourceId",
        "incomeSchedule",
        "householdTimeZone",
        "asOfOn",
        "availableFunds",
        "obligations",
        "emptyObligationsAcknowledged",
      ])) &&
    (!Object.hasOwn(mappingObject ?? {}, "strategy") ||
      hasOnlyKeys(mappingObject?.strategy, [
        "allocationIds",
        "targets",
        "schedules",
        "startsOn",
        "endsOn",
        "monthlyCategoryIds",
        "monthlyCategoryAllocationIds",
        "monthlyCategoryFunding",
        "monthlyCategorySchedules",
        "monthlyCategoryStartsOn",
        "monthlyCategoryEndsOn",
      ]));
  const goalsShapeValid =
    !Object.hasOwn(mappingObject ?? {}, "goals") ||
    (hasOnlyKeys(mappingObject?.goals, ["emergencyReserve"]) &&
      (!Object.hasOwn(record(mappingObject?.goals) ?? {}, "emergencyReserve") ||
        hasOnlyKeys(record(mappingObject?.goals)?.emergencyReserve, [
          "id",
          "label",
          "minimum",
          "monthlySpending",
          "reportedBalanceOn",
          "source",
        ])));
  const validMappingShape = mappingShapeValid && goalsShapeValid;
  add(missing, !validMappingShape, "mapping.invalid-shape-or-unsupported-fields");
  const mapping = validMappingShape ? (mappingValueUnknown as HouseholdDraftMapping) : {};
  const setupMap = mapping.setup ?? {};
  const strategyMap = mapping.strategy ?? {};
  const reserveSource = record(record(source?.goals)?.emergencyReserve);
  const reserveMap = mapping.goals?.emergencyReserve;
  let reserveDraft: PreparedReserveReviewDraft | null = null;
  if (reserveSource) {
    const monthsValue = reserveSource.essentialMonths;
    const months =
      typeof monthsValue === "number" &&
      Number.isSafeInteger(monthsValue) &&
      monthsValue >= 1 &&
      monthsValue <= 120
        ? monthsValue
        : null;
    const balance = moneyValue(reserveSource.currentBalance);
    const evidence = record(reserveSource.evidence);
    const sourceDescriptor =
      evidence?.sourceSection === "goals.emergencyReserve"
        ? "Prepared household plan: emergency reserve"
        : "Prepared household plan";
    const reserveMapObject = record(reserveMap);
    const mappedId = reserveMapObject && Object.hasOwn(reserveMapObject, "id");
    const mappedLabel = reserveMapObject && Object.hasOwn(reserveMapObject, "label");
    const mappedSpending = reserveMapObject && Object.hasOwn(reserveMapObject, "monthlySpending");
    const mappedSource = reserveMapObject && Object.hasOwn(reserveMapObject, "source");
    const id = mappedId ? safeToken(reserveMap?.id) : "emergency-reserve";
    const label = mappedLabel ? candidateLabel(reserveMap?.label) : "Emergency reserve";
    const spendingValue = mappedSpending
      ? reserveMap?.monthlySpending
      : reserveSource.essentialMonthlySpending;
    const selectedSpending = moneyValue(spendingValue);
    const monthlySpending =
      spendingValue === null
        ? null
        : selectedSpending &&
            /^[A-Z]{3}$/.test(selectedSpending.currency) &&
            selectedSpending.minor.length <= 64 &&
            BigInt(selectedSpending.minor) >= 0n
          ? selectedSpending
          : null;
    const sourceValue = mappedSource ? reserveMap?.source : sourceDescriptor;
    const candidateSource =
      typeof sourceValue === "string" &&
      sourceValue.length > 0 &&
      sourceValue.length <= 256 &&
      sourceValue.trim() === sourceValue &&
      !/[\u0000-\u001f\u007f]/.test(sourceValue)
        ? sourceValue
        : null;
    const minimum = reserveMap?.minimum == null ? null : moneyValue(reserveMap.minimum);
    const reportedBalanceOn = reserveMap?.reportedBalanceOn ?? null;
    const mappingInvalid =
      (mappedId && id === null) ||
      (mappedLabel && label === null) ||
      (mappedSpending && spendingValue !== null && monthlySpending === null) ||
      (mappedSource && candidateSource === null) ||
      (reserveMap?.minimum != null && minimum === null) ||
      (reportedBalanceOn !== null && typeof reportedBalanceOn !== "string");
    if (mappedId && id === null) missing.add("goals.emergency-reserve.id-mapping-invalid");
    if (mappedLabel && label === null) missing.add("goals.emergency-reserve.label-mapping-invalid");
    if (mappedSpending && spendingValue !== null && monthlySpending === null)
      missing.add("goals.emergency-reserve.monthly-spending-mapping-invalid");
    if (mappedSource && candidateSource === null)
      missing.add("goals.emergency-reserve.source-mapping-invalid");
    if (reserveMap?.minimum != null && minimum === null)
      missing.add("goals.emergency-reserve.minimum-mapping-invalid");
    const candidate: PreparedReserveReviewDraft = {
      id: id ?? "emergency-reserve",
      label: label ?? "Emergency reserve",
      months,
      monthlySpending,
      minimum,
      reportedBalance:
        balance &&
        /^[A-Z]{3}$/.test(balance.currency) &&
        balance.minor.length <= 64 &&
        BigInt(balance.minor) >= 0n
          ? balance
          : null,
      reportedBalanceOn,
      source: candidateSource ?? sourceDescriptor,
    };
    if (mappingInvalid) {
      missing.add("goals.emergency-reserve.review-needs-valid-mapping");
    } else {
      try {
        reserveDraft = parsePreparedReserveReviewDraft(candidate);
      } catch {
        missing.add("goals.emergency-reserve.review-needs-valid-mapping");
      }
    }
    if (months === null) missing.add("goals.emergency-reserve.months-missing-or-invalid");
    if (candidate.monthlySpending === null)
      missing.add("goals.emergency-reserve.monthly-spending-missing-or-invalid");
    if (candidate.reportedBalance === null)
      missing.add("goals.emergency-reserve.balance-missing-or-invalid");
    if (candidate.minimum === null) missing.add("goals.emergency-reserve.minimum-mapping-required");
    if (candidate.reportedBalance !== null && candidate.reportedBalanceOn === null)
      missing.add("goals.emergency-reserve.balance-date-mapping-required");
  } else {
    add(
      missing,
      Object.hasOwn(record(source?.goals) ?? {}, "emergencyReserve"),
      "goals.emergency-reserve.invalid-shape",
    );
  }
  let investmentRuleCandidates: readonly PreparedInvestmentRuleCandidate[] | undefined;
  if (source && Object.hasOwn(source, "proposedSellRules")) {
    const prepared = prepareInvestmentRuleCandidates(source.proposedSellRules);
    investmentRuleCandidates = prepared.candidates;
    for (const code of prepared.missing) missing.add(code);
  }
  add(missing, !source, "source.invalid-shape");
  add(missing, !setupSource, "setup.invalid-shape");
  add(missing, !strategySource, "strategy.invalid-shape");

  const baseCurrency = statusValue(setupSource?.currency);
  add(missing, baseCurrency.status === "not-entered", "setup.currency.missing-or-unrecognized");

  const incomeSource = record(setupSource?.income);
  const incomeLabel = typeof incomeSource?.label === "string" ? incomeSource.label : null;
  const incomeId = safeToken(setupMap.incomeSourceId);
  const incomeSchedule = isValidIncomeSchedule(setupMap.incomeSchedule)
    ? setupMap.incomeSchedule
    : null;
  const gross = moneyValue(incomeSource?.grossPerPaycheck);
  const incomeEvidence = record(incomeSource?.evidence);
  const grossStatus: SetupValue<MoneyDto> = gross
    ? incomeEvidence?.currentEvidenceConfirmed === true && incomeEvidence?.certainty === "confirmed"
      ? { status: "known", value: gross }
      : { status: "estimated", value: gross }
    : noValue();
  add(missing, !incomeId, "setup.income.source-id-mapping-required");
  add(missing, !incomeSchedule, "setup.income.schedule-mapping-required");
  add(missing, !gross, "setup.income.gross-per-paycheck-missing-or-invalid");
  add(missing, !incomeLabel, "setup.income.label-missing");
  const recognizedScheduleKind = scheduleKindHint(incomeSource?.scheduleKind);
  const incomeCandidates: readonly PreparedIncomeCandidate[] =
    incomeLabel &&
    incomeLabel.trim().length > 0 &&
    incomeLabel.length <= 256 &&
    gross &&
    /^[A-Z]{3}$/.test(gross.currency) &&
    BigInt(gross.minor) >= 0n &&
    (!incomeId || !incomeSchedule)
      ? [
          {
            sourceRow: 0,
            label: incomeLabel,
            grossPay: grossStatus,
            scheduleKindHint: recognizedScheduleKind,
          },
        ]
      : [];
  const incomeSources: SetupValue<
    SetupDraftDto["incomeSources"] extends SetupValue<infer T> ? T : never
  > =
    incomeId && incomeSchedule && gross && incomeLabel
      ? {
          status: grossStatus.status === "known" ? "known" : "estimated",
          value: [
            {
              id: incomeId,
              label: incomeLabel,
              schedule: incomeSchedule,
              pay: { mode: "gross", grossPay: grossStatus, payrollDeductions: noValue() },
            },
          ],
        }
      : noValue();

  const timeZone: SetupValue<string> =
    typeof setupMap.householdTimeZone === "string"
      ? { status: "known", value: setupMap.householdTimeZone }
      : noValue();
  const asOfOn: SetupValue<CalendarDate> = setupMap.asOfOn
    ? { status: "known", value: setupMap.asOfOn }
    : noValue();
  const funds: SetupValue<MoneyDto> = setupMap.availableFunds
    ? { status: "known", value: setupMap.availableFunds }
    : noValue();
  const obligations: SetupValue<
    SetupDraftDto["obligations"] extends SetupValue<infer T> ? T : never
  > = setupMap.obligations ? { status: "known", value: setupMap.obligations } : noValue();
  add(missing, timeZone.status === "not-entered", "setup.household-time-zone.mapping-required");
  add(missing, asOfOn.status === "not-entered", "setup.as-of-date.mapping-required");
  add(missing, funds.status === "not-entered", "setup.available-funds.mapping-required");
  add(missing, obligations.status === "not-entered", "setup.obligations.mapping-required");

  let setupDraft: SetupDraftDto | null;
  try {
    setupDraft = parseSetupDraft({
      baseCurrency,
      householdTimeZone: timeZone,
      asOfOn,
      availableFunds: funds,
      incomeSources,
      obligations,
      emptyObligationsAcknowledged: setupMap.emptyObligationsAcknowledged === true,
    });
  } catch {
    // The validator's messages may include source values or identifiers; keep output code-only.
    setupDraft = null;
    missing.add("setup.validation-failed");
  }

  const strategyCurrency = baseCurrency.status === "not-entered" ? null : baseCurrency.value;
  const allocations: PreparedStrategyAllocation[] = [];
  const mappedAllocationKeys = new Set<string>();
  const budgetCandidates: PreparedBudgetCandidate[] = [];
  const emittedCandidateKeys = new Set<string>();
  const strategyCategories: PreparedStrategyCategory[] = [];
  const sourceAllocations = list(strategySource?.allocations);
  const allocationSourceKeys = sourceAllocations
    .map((item) => safeToken(record(item)?.key))
    .filter((key): key is string => key !== null);
  const allocationKeyCounts = new Map<string, number>();
  for (const key of allocationSourceKeys)
    allocationKeyCounts.set(key, (allocationKeyCounts.get(key) ?? 0) + 1);
  add(
    missing,
    !Array.isArray(strategySource?.allocations),
    "strategy.allocations.missing-or-invalid",
  );
  sourceAllocations.slice(0, 256).forEach((item, index) => {
    const allocation = record(item);
    const key = safeToken(allocation?.key);
    if (!key) {
      missing.add(`strategy.allocation.${index}.key-missing-or-invalid`);
      return;
    }
    const id = safeToken(strategyMap.allocationIds?.[key]);
    const target = strategyMap.targets?.[key];
    const schedule = strategyMap.schedules?.[key];
    const startsOn = strategyMap.startsOn?.[key];
    add(missing, !id, `strategy.allocation.${index}.id-mapping-required`);
    add(
      missing,
      !target || !safeToken(target.id),
      `strategy.allocation.${index}.target-mapping-required`,
    );
    add(missing, !schedule, `strategy.allocation.${index}.schedule-mapping-required`);
    add(missing, !startsOn, `strategy.allocation.${index}.start-date-mapping-required`);
    const endsOn = strategyMap.endsOn?.[key];
    add(
      missing,
      !Object.hasOwn(strategyMap.endsOn ?? {}, key),
      `strategy.allocation.${index}.end-date-mapping-required`,
    );
    if (
      !id ||
      !target ||
      !schedule ||
      !startsOn ||
      !Object.hasOwn(strategyMap.endsOn ?? {}, key) ||
      !strategyCurrency
    )
      return;

    const sourceAmount = record(allocation?.amount);
    let amount: AllocationAmount | null = null;
    if (sourceAmount?.kind === "fixed") {
      const fixed = moneyValue(sourceAmount.amount);
      if (fixed && fixed.currency === strategyCurrency) amount = { kind: "fixed", amount: fixed };
    } else if (sourceAmount?.kind === "percentage") {
      const incomeSourceId = safeToken(sourceAmount.incomeSourceId) ?? incomeId;
      const basisPoints =
        typeof sourceAmount.basisPoints === "number" ? sourceAmount.basisPoints : null;
      if (
        (sourceAmount.basis === "gross-pay" || sourceAmount.basis === "confirmed-net-pay") &&
        basisPoints !== null &&
        Number.isSafeInteger(basisPoints) &&
        basisPoints >= 0 &&
        basisPoints <= 10000 &&
        incomeSourceId
      )
        amount = {
          kind: "percentage",
          basis: sourceAmount.basis,
          basisPoints,
          incomeSourceId,
        };
    }
    const funding = allocation?.funding;
    if (!amount) missing.add(`strategy.allocation.${index}.amount-missing-or-unsupported`);
    if (funding !== "available-cash" && funding !== "payroll-withheld")
      missing.add(`strategy.allocation.${index}.funding-missing-or-unsupported`);
    if (!amount || (funding !== "available-cash" && funding !== "payroll-withheld")) return;
    allocations.push({
      id,
      label: typeof allocation?.label === "string" ? allocation.label : key,
      target,
      funding,
      amount,
      schedule,
      startsOn,
      endsOn: endsOn ?? null,
      sourceKey: key,
    });
    mappedAllocationKeys.add(key);
  });
  sourceAllocations.slice(0, 256).forEach((item, index) => {
    const allocation = record(item);
    const key = safeToken(allocation?.key);
    const label = candidateLabel(allocation?.label);
    const targetKind = allocation?.targetKind;
    const funding = allocation?.funding;
    const sourceAmount = record(allocation?.amount);
    if (!key) return;
    if ((allocationKeyCounts.get(key) ?? 0) > 1) {
      missing.add(`strategy.allocation.${index}.candidate-source-key-duplicate`);
      return;
    }
    if (mappedAllocationKeys.has(key)) return;
    if (!label) missing.add(`strategy.allocation.${index}.candidate-label-missing-or-invalid`);
    if (!isAllocationTargetKind(targetKind))
      missing.add(`strategy.allocation.${index}.target-kind-missing-or-unsupported`);
    if (funding !== "available-cash" && funding !== "payroll-withheld")
      missing.add(`strategy.allocation.${index}.funding-missing-or-unsupported`);
    if (
      !label ||
      !isAllocationTargetKind(targetKind) ||
      (funding !== "available-cash" && funding !== "payroll-withheld")
    )
      return;
    let amount: PreparedBudgetCandidate["amount"] | null = null;
    if (sourceAmount?.kind === "fixed") {
      const fixed = moneyValue(sourceAmount.amount);
      if (
        fixed &&
        fixed.minor.length <= 64 &&
        /^[A-Z]{3}$/.test(fixed.currency) &&
        BigInt(fixed.minor) >= 0n
      )
        amount = { kind: "fixed", amount: fixed };
    } else if (
      sourceAmount?.kind === "percentage" &&
      (sourceAmount.basis === "gross-pay" || sourceAmount.basis === "confirmed-net-pay") &&
      typeof sourceAmount.basisPoints === "number" &&
      Number.isSafeInteger(sourceAmount.basisPoints) &&
      sourceAmount.basisPoints >= 0 &&
      sourceAmount.basisPoints <= 10000
    ) {
      amount = {
        kind: "percentage",
        basis: sourceAmount.basis,
        basisPoints: sourceAmount.basisPoints,
      };
    }
    if (!amount) {
      missing.add(`strategy.allocation.${index}.amount-missing-or-unsupported`);
      return;
    }
    if (!validCandidateCombination(targetKind, funding, amount)) {
      missing.add(`strategy.allocation.${index}.funding-target-or-amount-combination-unsupported`);
      return;
    }
    if (emittedCandidateKeys.has(key)) {
      missing.add(`strategy.allocation.${index}.candidate-source-key-duplicate`);
      return;
    }
    emittedCandidateKeys.add(key);
    budgetCandidates.push({
      sourceKey: key,
      label,
      targetKind,
      funding,
      amount,
      cadenceHint: candidateCadence(allocation?.sourceCadence),
    });
  });
  if (sourceAllocations.length > 256) missing.add("strategy.allocations.limit-exceeded");

  const categoryAllocations: PreparedStrategyAllocation[] = [];
  const mappedCategoryIndexes = new Set<number>();
  const categories = list(strategySource?.monthlyCategories);
  add(
    missing,
    !Array.isArray(strategySource?.monthlyCategories),
    "strategy.monthly-categories.missing-or-invalid",
  );
  categories.slice(0, 256).forEach((item, index) => {
    const category = record(item);
    const label = typeof category?.label === "string" ? category.label : null;
    const key = label;
    if (!key) {
      missing.add(`strategy.monthly-category.${index}.label-missing`);
      return;
    }
    const id = safeToken(strategyMap.monthlyCategoryIds?.[key]);
    const allocationId = safeToken(strategyMap.monthlyCategoryAllocationIds?.[key]);
    const funding = strategyMap.monthlyCategoryFunding?.[key];
    const schedule = strategyMap.monthlyCategorySchedules?.[key];
    const startsOn = strategyMap.monthlyCategoryStartsOn?.[key];
    const ends = strategyMap.monthlyCategoryEndsOn ?? {};
    add(missing, !id, `strategy.monthly-category.${index}.id-mapping-required`);
    add(
      missing,
      !allocationId,
      `strategy.monthly-category.${index}.allocation-id-mapping-required`,
    );
    add(
      missing,
      funding !== "available-cash",
      `strategy.monthly-category.${index}.funding-mapping-required`,
    );
    add(missing, !schedule, `strategy.monthly-category.${index}.schedule-mapping-required`);
    const mappedMonthlySchedule = monthlySchedule(schedule);
    add(
      missing,
      !!schedule && !mappedMonthlySchedule,
      `strategy.monthly-category.${index}.unsupported-cadence`,
    );
    add(missing, !startsOn, `strategy.monthly-category.${index}.start-date-mapping-required`);
    add(
      missing,
      !Object.hasOwn(ends, key),
      `strategy.monthly-category.${index}.end-date-mapping-required`,
    );
    const monthlyTarget = moneyValue(category?.monthlyTarget);
    if (!monthlyTarget || monthlyTarget.currency !== strategyCurrency)
      missing.add(`strategy.monthly-category.${index}.target-missing-or-invalid`);
    if (
      !id ||
      !allocationId ||
      funding !== "available-cash" ||
      !mappedMonthlySchedule ||
      !startsOn ||
      !Object.hasOwn(ends, key) ||
      !monthlyTarget ||
      monthlyTarget.currency !== strategyCurrency
    )
      return;
    strategyCategories.push({ id, label });
    categoryAllocations.push({
      id: allocationId,
      label,
      target: { kind: "budget-category", id },
      funding,
      amount: { kind: "fixed", amount: monthlyTarget },
      schedule: mappedMonthlySchedule,
      startsOn,
      endsOn: ends[key] ?? null,
      sourceKey: `monthly-category:${index}`,
    });
    mappedCategoryIndexes.add(index);
  });
  categories.slice(0, 256).forEach((item, index) => {
    const category = record(item);
    const label = candidateLabel(category?.label);
    const amount = moneyValue(category?.monthlyTarget);
    if (!label)
      missing.add(`strategy.monthly-category.${index}.candidate-label-missing-or-invalid`);
    if (
      !amount ||
      amount.minor.length > 64 ||
      !/^[A-Z]{3}$/.test(amount.currency) ||
      BigInt(amount.minor) < 0n
    )
      missing.add(`strategy.monthly-category.${index}.candidate-amount-missing-or-unsupported`);
    if (
      !label ||
      !amount ||
      amount.minor.length > 64 ||
      !/^[A-Z]{3}$/.test(amount.currency) ||
      BigInt(amount.minor) < 0n ||
      mappedCategoryIndexes.has(index)
    )
      return;
    const sourceKey = `monthly-category:${index}`;
    if (allocationKeyCounts.has(sourceKey) || emittedCandidateKeys.has(sourceKey)) {
      missing.add(`strategy.monthly-category.${index}.candidate-source-key-duplicate`);
      return;
    }
    emittedCandidateKeys.add(sourceKey);
    budgetCandidates.push({
      sourceKey,
      label,
      targetKind: "budget-category",
      funding: "available-cash",
      amount: { kind: "fixed", amount },
      cadenceHint: "monthly",
    });
  });
  if (categories.length > 256) missing.add("strategy.monthly-categories.limit-exceeded");

  // The preparer deliberately handles only setup and the documented strategy rows.
  missing.add("source.other-sections-not-prepared");

  // Exercise the existing policy validator on a non-persisted draft envelope.
  const allAllocations = [...allocations, ...categoryAllocations];
  if (strategyCurrency) {
    try {
      validateHouseholdStrategy({
        householdId: "draft-validation-only",
        revision: 1,
        currency: strategyCurrency,
        allocations: allAllocations.map(({ sourceKey: _sourceKey, ...entry }) => entry),
        categories: strategyCategories,
      });
    } catch {
      missing.add("strategy.validation-failed");
    }
  }

  const strategyIncomplete = [...missing].some((code) => code.startsWith("strategy."));
  const strategyDraft =
    !strategyIncomplete && strategyCurrency
      ? { currency: strategyCurrency, allocations: allAllocations, categories: strategyCategories }
      : null;
  return {
    version: 1,
    setupDraft,
    incomeCandidates,
    budgetCandidates: budgetCandidates.slice(0, BUDGET_CANDIDATE_LIMIT),
    strategyDraft,
    reserveDraft,
    ...(investmentRuleCandidates === undefined ? {} : { investmentRuleCandidates }),
    missing: [...missing].sort().slice(0, 128),
  };
}
