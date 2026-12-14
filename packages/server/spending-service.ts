import type { StorageDatabase } from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import type { SpendingSnapshot, SpendingAssignmentRequest } from "../data/src/spending-contract.ts";
import {
  createChargeCategoryService,
  ChargeCategoryAuthorizationError,
} from "./charge-category-service.ts";
import { resolveStrategyPeriod } from "../domain/src/household-strategy.ts";

export function householdSpendingDate(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (key: string) => parts.find((part) => part.type === key)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}
export function currentChargeSource(
  storage: StorageDatabase,
  householdId: string,
  sourceId: string,
) {
  const sources = storage.listLedgerSources(householdId);
  const source = sources.find((item) => item.sourceId === sourceId);
  if (
    !source ||
    sources.some((item) => item.status === "posted" && item.supersedesSourceId === sourceId)
  )
    return null;
  const raw = storage.queryOne(
    `SELECT json_extract(t.payload_json,'$.description') AS description FROM provider_ledger_import_provenance p JOIN provider_transaction_observations t ON t.household_id=p.household_id AND t.connection_id=p.local_connection_id AND t.provider_connection_id=p.provider_connection_id AND t.provider_account_id=p.provider_account_id AND t.provider_transaction_id=p.provider_transaction_id AND t.revision=p.observation_revision WHERE p.household_id=? AND p.source_id=? LIMIT 1`,
    householdId,
    sourceId,
  );
  return {
    sourceId,
    sourceRevision: 1,
    postingStatus: source.status,
    classification: source.classification,
    merchantDescription: typeof raw?.description === "string" ? raw.description : null,
  };
}
export function chargeAutomationEnabled(storage: StorageDatabase, householdId: string) {
  const setting = storage.queryOne(
    "SELECT * FROM charge_category_automation WHERE household_id=?",
    householdId,
  );
  return (
    setting?.enabled === 1 &&
    storage.getMembership({
      householdId,
      issuer: String(setting.authorized_issuer),
      subject: String(setting.authorized_subject),
    })?.role === "owner"
  );
}
export function spendingCategoryService(
  storage: StorageDatabase,
  verifier: AccessIdentityVerifier,
) {
  return createChargeCategoryService({
    verifier,
    assignmentStore: storage.chargeCategories(),
    accessStore: {
      transaction: (work) => storage.transaction(work),
      getMembership: (input) => storage.getMembership(input),
      getCurrentChargeSource: (input) =>
        currentChargeSource(storage, input.householdId, input.sourceId),
      getAllowedCategoryIds: (householdId) =>
        (storage.householdStrategy().latestSnapshot(householdId)?.categories ?? []).map(
          (category) => category.id,
        ),
    },
    isAutomationEnabled: (householdId) => chargeAutomationEnabled(storage, householdId),
  });
}
export function createSpendingService({
  storage,
  verifier,
  now = () => new Date(),
}: {
  storage: StorageDatabase;
  verifier: AccessIdentityVerifier;
  now?: () => Date;
}) {
  const categoryService = spendingCategoryService(storage, verifier);
  async function authorize(accessToken: string, householdId: string) {
    const identity = await verifier.authenticate(accessToken);
    const membership = storage.getMembership({ householdId, ...identity });
    if (!membership) throw new ChargeCategoryAuthorizationError("Household access required.");
    return { identity, membership };
  }
  async function snapshot(accessToken: string, householdId: string): Promise<SpendingSnapshot> {
    const { identity } = await authorize(accessToken, householdId);
    return storage.transaction(() => {
      const membership = storage.getMembership({ householdId, ...identity });
      if (!membership) throw new ChargeCategoryAuthorizationError("Household access required.");
      const plan = storage.getHouseholdPlan(householdId);
      const draft = plan?.sourceDraft;
      const timeZone =
        draft?.householdTimeZone.status === "known" ? draft.householdTimeZone.value : "UTC";
      const currency = draft?.baseCurrency.status === "known" ? draft.baseCurrency.value : "USD";
      const date = householdSpendingDate(now(), timeZone);
      const current = plan
        ? storage.getCurrentPaycheckAllocation(householdId, plan.setupRevision, date)
        : null;
      const payPeriod = current?.aggregate?.period ?? current?.review.period;
      const period = payPeriod ?? {
        startsOn: date.slice(0, 7) + "-01",
        endsOn: new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0))
          .toISOString()
          .slice(0, 10),
      };
      const strategy = storage.householdStrategy().latestSnapshot(householdId);
      const allSources = storage.listLedgerSources(householdId);
      const replaced = new Set(
        allSources
          .filter((item) => item.status === "posted")
          .map((item) => item.supersedesSourceId),
      );
      const charges = allSources.filter(
        (item) =>
          item.status === "posted" &&
          !replaced.has(item.sourceId) &&
          (item.classification === "purchase" || item.classification === "refund") &&
          householdSpendingDate(new Date(item.postedAt), timeZone) >= period.startsOn &&
          householdSpendingDate(new Date(item.postedAt), timeZone) <= period.endsOn,
      );
      const assignments = storage.chargeCategories().listCurrent(householdId);
      const accountList = storage.listAccounts(householdId);
      const sum = (items: typeof charges, kind: string) =>
        items
          .filter((item) => item.classification === kind)
          .reduce(
            (total, item) =>
              total +
              (BigInt(item.amount.minor) < 0n
                ? -BigInt(item.amount.minor)
                : BigInt(item.amount.minor)),
            0n,
          );
      const baseCharges = charges.filter((item) => item.amount.currency === currency);
      const unresolvedBase = baseCharges.some(
        (item) => !assignments.find((a) => a.sourceId === item.sourceId)?.categoryId,
      );
      const purchase = sum(baseCharges, "purchase"),
        refund = sum(baseCharges, "refund");
      const projection = strategy
        ? resolveStrategyPeriod(
            strategy,
            period,
            current?.budgetConfirmedBases ??
              storage.listEffectiveCompletedPaycheckBases(householdId),
            draft?.incomeSources.status === "known"
              ? draft.incomeSources.value.map((source) => ({
                  incomeSourceId: source.id,
                  schedule: source.schedule,
                }))
              : [],
          )
        : null;
      const categories = (strategy?.categories ?? []).map((category) => {
        const matched = baseCharges.filter(
          (item) =>
            assignments.find((assignment) => assignment.sourceId === item.sourceId)?.categoryId ===
            category.id,
        );
        const entries =
          projection?.entries.filter(
            (entry) =>
              entry.target.kind === "budget-category" &&
              entry.target.id === category.id &&
              entry.funding === "available-cash",
          ) ?? [];
        const budget =
          !projection ||
          projection.unresolvedSchedule ||
          entries.some((entry) => entry.amount === null)
            ? null
            : entries.reduce((total, entry) => total + BigInt(entry.amount!.minor), 0n);
        const spent = sum(matched, "purchase"),
          returned = sum(matched, "refund");
        return {
          id: category.id,
          name: category.label,
          budgetMinor: budget?.toString() ?? null,
          attributedPurchaseMinor: spent.toString(),
          attributedRefundMinor: returned.toString(),
          remainingMinor:
            budget === null || unresolvedBase ? null : (budget - spent + returned).toString(),
        };
      });
      const daily = new Map<string, typeof baseCharges>();
      for (const item of baseCharges) {
        const on = householdSpendingDate(new Date(item.postedAt), timeZone);
        daily.set(on, [...(daily.get(on) ?? []), item]);
      }
      const progress = storage.chargeCategoryJobs().progress(householdId);
      return {
        role: membership.role,
        asOf: now().toISOString(),
        timeZone,
        period: {
          id: `${period.startsOn}:${period.endsOn}`,
          label: `${period.startsOn} – ${period.endsOn}`,
          start: period.startsOn,
          end: period.endsOn,
          currency,
          kind: payPeriod ? "pay-period" : "month",
        },
        summary: {
          purchaseMinor: purchase.toString(),
          refundMinor: refund.toString(),
          netMinor: (purchase - refund).toString(),
        },
        accounts: accountList
          .filter(
            (account) =>
              account.kind === "credit" ||
              charges.some((charge) => charge.accountId === account.id),
          )
          .map((account) => {
            const items = charges.filter(
              (item) => item.accountId === account.id && item.amount.currency === account.currency,
            );
            return {
              id: account.id,
              name: account.name,
              kind: account.kind,
              currency: account.currency,
              periodPurchaseMinor: sum(items, "purchase").toString(),
              periodRefundMinor: sum(items, "refund").toString(),
            };
          }),
        categories,
        categoryOptions: categories.map(({ id, name }) => ({ id, name })),
        unassignedCount: charges.filter(
          (item) =>
            !assignments.find((assignment) => assignment.sourceId === item.sourceId)?.categoryId,
        ).length,
        dailyActivity: [...daily]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([on, items]) => {
            const p = sum(items, "purchase"),
              r = sum(items, "refund");
            return {
              date: on,
              spending: { currency, minor: p.toString() },
              refunds: { currency, minor: r.toString() },
              netSpending: { currency, minor: (p - r).toString() },
            };
          }),
        recentCharges: [...charges]
          .reverse()
          .slice(0, 100)
          .map((item) => {
            const assignment = assignments.find((a) => a.sourceId === item.sourceId);
            const source = currentChargeSource(storage, householdId, item.sourceId);
            return {
              id: item.sourceId,
              sourceRevision: 1,
              assignmentRevision: assignment?.assignmentRevision ?? null,
              postedAt: item.postedAt,
              merchantAvailable: Boolean(source?.merchantDescription),
              description:
                source?.merchantDescription ??
                (item.classification === "refund" ? "Refund" : "Purchase"),
              accountId: item.accountId,
              accountName: accountList.find((a) => a.id === item.accountId)?.name ?? "Account",
              currency: item.amount.currency,
              amountMinor: item.amount.minor,
              kind: item.classification === "refund" ? "refund" : "purchase",
              categoryId: assignment?.categoryId ?? null,
              categoryName: categories.find((c) => c.id === assignment?.categoryId)?.name ?? null,
              sourceStatus: "posted",
            };
          }),
        classification: {
          enabled: chargeAutomationEnabled(storage, householdId),
          pending: progress.pending + progress.running + progress.retry,
          review: progress.review,
          failed: Number(
            storage.queryOne(
              "SELECT count(*) AS count FROM charge_category_jobs WHERE household_id=? AND state='review' AND failure_code IS NOT NULL",
              householdId,
            )?.count ?? 0,
          ),
        },
      };
    });
  }
  return {
    snapshot,
    async assign(accessToken: string, householdId: string, input: SpendingAssignmentRequest) {
      await categoryService.saveHumanAssignment({
        accessToken,
        householdId,
        sourceId: input.sourceId,
        sourceRevision: input.sourceRevision,
        expectedAssignmentRevision: input.expectedRevision,
        categoryId: input.categoryId,
        requestId: input.requestId,
        learnMerchantRule: input.learnMerchantRule,
      });
      storage.chargeCategoryJobs().resolveHumanReview(
        {
          householdId,
          sourceId: input.sourceId,
          sourceRevision: 1,
          categorized:
            storage
              .chargeCategories()
              .getCurrent({ householdId, sourceId: input.sourceId, sourceRevision: 1 })
              ?.categoryId != null,
        },
        now().getTime(),
      );
      return snapshot(accessToken, householdId);
    },
    async automation(accessToken: string, householdId: string, enabled: boolean) {
      const { identity } = await authorize(accessToken, householdId);
      storage.transaction(() => {
        if (storage.getMembership({ householdId, ...identity })?.role !== "owner")
          throw new ChargeCategoryAuthorizationError("Owner access required.");
        storage.run(
          "INSERT INTO charge_category_automation(household_id,enabled,authorized_issuer,authorized_subject,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(household_id) DO UPDATE SET enabled=excluded.enabled,authorized_issuer=excluded.authorized_issuer,authorized_subject=excluded.authorized_subject,updated_at=excluded.updated_at",
          householdId,
          enabled ? 1 : 0,
          identity.issuer,
          identity.subject,
          now().toISOString(),
        );
      });
      if (enabled)
        storage.transaction(() => {
          for (const source of storage
            .listLedgerSources(householdId)
            .filter(
              (item) =>
                item.status === "posted" &&
                (item.classification === "purchase" || item.classification === "refund"),
            ))
            storage.chargeCategoryJobs().enqueue(
              {
                householdId,
                sourceId: source.sourceId,
                sourceRevision: 1,
                ruleVersion: "opt-in-" + now().getTime(),
                modelVersion: "configured",
              },
              now().getTime(),
            );
        });
      return snapshot(accessToken, householdId);
    },
  };
}
