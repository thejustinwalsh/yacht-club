import { CurrencyMismatchError } from "./money.ts";
import {
  evaluateSetupCompleteness,
  type IncomeSourceDto,
  type SetupDraftDto,
  type SetupValue,
} from "./setup.ts";
import { parseSetupDraft } from "./setup-validation.ts";

/**
 * Merges a validated prepared setup into an editable preview. Unknown fields do
 * not erase answers, and estimates do not replace known answers. Explicit known
 * collections merge by stable ID. An acknowledged known-empty obligations list
 * is the one deliberate clear operation; empty income lists never clear sources.
 * Provider balance evidence belongs to the current answer and survives only when
 * the known balance, household date, currency and timezone remain unchanged.
 */
export function mergePreparedSetup(
  currentDraft: SetupDraftDto,
  incomingDraft: SetupDraftDto,
): SetupDraftDto {
  const current = parseSetupDraft(currentDraft);
  const incoming = parseSetupDraft(incomingDraft);

  const baseCurrency = mergeValue(current.baseCurrency, incoming.baseCurrency);
  const householdTimeZone = mergeValue(current.householdTimeZone, incoming.householdTimeZone);
  const asOfOn = mergeValue(current.asOfOn, incoming.asOfOn);
  const availableFunds = mergeValue(current.availableFunds, incoming.availableFunds);
  const incomeSources = mergeCollection(
    current.incomeSources,
    incoming.incomeSources,
    false,
    mergeIncomeSource,
  );
  const obligations = mergeCollection(
    current.obligations,
    incoming.obligations,
    incoming.obligations.status === "known" &&
      incoming.obligations.value.length === 0 &&
      incoming.emptyObligationsAcknowledged,
    (saved, prepared) => ({ ...prepared, amount: mergeValue(saved.amount, prepared.amount) }),
  );

  const keepsCurrentEvidence =
    current.availableFunds.status === "known" &&
    availableFunds.status === "known" &&
    current.availableFunds.value.currency === availableFunds.value.currency &&
    current.availableFunds.value.minor === availableFunds.value.minor &&
    sameKnownValue(current.asOfOn, asOfOn) &&
    sameKnownValue(current.baseCurrency, baseCurrency) &&
    sameKnownValue(current.householdTimeZone, householdTimeZone) &&
    current.availableFundsEvidence !== undefined;

  const merged: SetupDraftDto = {
    baseCurrency,
    householdTimeZone,
    asOfOn,
    availableFunds,
    ...(keepsCurrentEvidence ? { availableFundsEvidence: current.availableFundsEvidence } : {}),
    incomeSources,
    obligations,
    emptyObligationsAcknowledged:
      obligations.status === "known" && obligations.value.length === 0
        ? (incoming.obligations.status === "known" &&
            incoming.obligations.value.length === 0 &&
            incoming.emptyObligationsAcknowledged) ||
          current.emptyObligationsAcknowledged
        : current.emptyObligationsAcknowledged || incoming.emptyObligationsAcknowledged,
  };

  const validated = parseSetupDraft(merged);
  // The parser validates DTO limits and shape; completeness evaluation enforces
  // currency agreement throughout nested monetary values.
  evaluateSetupCompleteness(validated);
  assertCurrencies(validated);
  return validated;
}

function sameKnownValue<T>(left: SetupValue<T>, right: SetupValue<T>): boolean {
  return left.status === "known" && right.status === "known" && Object.is(left.value, right.value);
}

function mergeValue<T>(current: SetupValue<T>, incoming: SetupValue<T>): SetupValue<T> {
  if (incoming.status === "not-entered") return current;
  if (incoming.status === "estimated" && current.status === "known") return current;
  return incoming;
}

function assertCurrencies(draft: SetupDraftDto): void {
  if (draft.baseCurrency.status === "not-entered") return;
  const expected = draft.baseCurrency.value;
  const check = (value: SetupValue<{ readonly currency: string }>) => {
    if (value.status !== "not-entered" && value.value.currency !== expected)
      throw new CurrencyMismatchError(expected, value.value.currency);
  };
  check(draft.availableFunds);
  if (draft.incomeSources.status !== "not-entered") {
    for (const source of draft.incomeSources.value) {
      if (source.pay.mode === "net") check(source.pay.takeHome);
      else {
        check(source.pay.grossPay);
        if (source.pay.payrollDeductions.status !== "not-entered") {
          for (const deduction of source.pay.payrollDeductions.value)
            check(known(deduction.amount));
        }
      }
    }
  }
  if (draft.obligations.status !== "not-entered") {
    for (const item of draft.obligations.value) check(item.amount);
  }
}

function known<T>(value: T): SetupValue<T> {
  return { status: "known", value };
}

function mergeIncomeSource(saved: IncomeSourceDto, prepared: IncomeSourceDto): IncomeSourceDto {
  if (saved.pay.mode === "net" && prepared.pay.mode === "net")
    return {
      ...prepared,
      pay: { mode: "net", takeHome: mergeValue(saved.pay.takeHome, prepared.pay.takeHome) },
    };
  if (saved.pay.mode === "gross" && prepared.pay.mode === "gross")
    return {
      ...prepared,
      pay: {
        mode: "gross",
        grossPay: mergeValue(saved.pay.grossPay, prepared.pay.grossPay),
        payrollDeductions: mergeValue(saved.pay.payrollDeductions, prepared.pay.payrollDeductions),
      },
    };
  // A different pay mode is an explicit source change, never an inferred conversion.
  return prepared;
}

function mergeCollection<T extends Readonly<{ id: string }>>(
  current: SetupValue<readonly T[]>,
  incoming: SetupValue<readonly T[]>,
  explicitClear: boolean,
  mergeItem: (saved: T, prepared: T) => T,
): SetupValue<readonly T[]> {
  if (incoming.status === "not-entered") return current;
  if (incoming.status === "estimated" && current.status === "known") return current;
  if (explicitClear) return incoming;
  if (incoming.status === "known" && incoming.value.length === 0 && !explicitClear) {
    return current.status === "not-entered" ? incoming : current;
  }
  if (current.status === "not-entered") return incoming;

  const byId = new Map(current.value.map((item) => [item.id, item]));
  for (const item of incoming.value) {
    const saved = byId.get(item.id);
    byId.set(item.id, saved ? mergeItem(saved, item) : item);
  }
  const retainsEstimatedCollection =
    current.status === "estimated" &&
    current.value.some((saved) => !incoming.value.some((prepared) => saved.id === prepared.id));
  return {
    status: retainsEstimatedCollection ? "estimated" : incoming.status,
    value: [...byId.values()],
  };
}
