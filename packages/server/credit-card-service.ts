import type { HouseholdRole } from "../security/access.ts";
import { householdRoles } from "../security/access.ts";
import {
  parseSaveCreditCardStatementRequest,
  type SaveCreditCardStatementRequest,
} from "../domain/src/credit-card-statement.ts";
import {
  projectCreditCardBudget,
  type CreditCardBudgetProjection,
} from "../domain/src/credit-card-budget-projection.ts";
import type {
  AllocationBase,
  HouseholdStrategy,
  IncomeSchedule,
} from "../domain/src/household-strategy.ts";
import type {
  Account,
  HouseholdPlanSnapshot,
  SaveCreditCardStatementInput,
  StoredCreditCardStatement,
  SaveCreditCardStatementResult,
  StoredMortgageStatement,
} from "../storage/index.ts";
import type { AccessIdentityVerifier } from "./access.ts";

export type CreditCardServiceRequest = Readonly<{ accessToken: string; householdId: string }>;
export type CreditCardDebtRule = HouseholdStrategy["allocations"][number];
export type HouseholdCreditCardBook = Readonly<{
  householdId: string;
  role: HouseholdRole;
  strategyRevision: number;
  debtRules: readonly CreditCardDebtRule[];
  cards: readonly Readonly<{
    account: Readonly<Pick<Account, "id" | "name" | "currency">>;
    statement: StoredCreditCardStatement | null;
    payoff: CreditCardBudgetProjection | null;
  }>[];
}>;

export type CreditCardServiceStore = Readonly<{
  getMembership(
    input: Readonly<{ issuer: string; subject: string; householdId: string }>,
  ):
    | Promise<Readonly<{ householdId: string; role: HouseholdRole }> | null>
    | Readonly<{ householdId: string; role: HouseholdRole }>
    | null;
  listAccounts(householdId: string): Promise<readonly Account[]> | readonly Account[];
  listMortgageStatements(
    householdId: string,
  ): Promise<readonly StoredMortgageStatement[]> | readonly StoredMortgageStatement[];
  listCreditCardStatements(
    householdId: string,
  ): Promise<readonly StoredCreditCardStatement[]> | readonly StoredCreditCardStatement[];
  getHouseholdPlan(
    householdId: string,
  ): Promise<HouseholdPlanSnapshot | null> | HouseholdPlanSnapshot | null;
  householdStrategy(): Readonly<{ latestSnapshot(householdId: string): HouseholdStrategy | null }>;
  listEffectiveCompletedPaycheckBases?(
    householdId: string,
  ): readonly AllocationBase[] | Promise<readonly AllocationBase[]>;
  saveCreditCardStatement(
    input: SaveCreditCardStatementInput,
  ): Promise<SaveCreditCardStatementResult> | SaveCreditCardStatementResult;
}>;

export class CreditCardAuthorizationError extends Error {
  override name = "CreditCardAuthorizationError";
}
export class CreditCardAccountConflictError extends Error {
  override name = "CreditCardAccountConflictError";
}

async function authorize(
  verifier: AccessIdentityVerifier,
  store: CreditCardServiceStore,
  request: CreditCardServiceRequest,
  write: boolean,
) {
  if (!request.householdId.trim()) throw new TypeError("Household id is required.");
  const actor = await verifier.authenticate(request.accessToken);
  const membership = await store.getMembership({
    issuer: actor.issuer,
    subject: actor.subject,
    householdId: request.householdId,
  });
  if (
    !membership ||
    membership.householdId !== request.householdId ||
    !householdRoles.includes(membership.role)
  )
    throw new CreditCardAuthorizationError(
      "The authenticated identity cannot access these credit cards.",
    );
  if (write && membership.role === "read-only")
    throw new CreditCardAuthorizationError(
      "Read-only household access cannot change card statements.",
    );
  return { actor, role: membership.role };
}

export function createCreditCardService(options: {
  verifier: AccessIdentityVerifier;
  store: CreditCardServiceStore;
}) {
  const getBookForAuthorizedHousehold = async (
    householdId: string,
    role: HouseholdRole,
  ): Promise<HouseholdCreditCardBook> => {
    const [accounts, statements, mortgages, plan, strategy, confirmedBases] = await Promise.all([
      options.store.listAccounts(householdId),
      options.store.listCreditCardStatements(householdId),
      options.store.listMortgageStatements(householdId),
      options.store.getHouseholdPlan(householdId),
      options.store.householdStrategy().latestSnapshot(householdId),
      options.store.listEffectiveCompletedPaycheckBases?.(householdId) ?? [],
    ]);
    if (
      accounts.some((account) => account.householdId !== householdId) ||
      statements.some((entry) => entry.householdId !== householdId) ||
      (plan && plan.householdId !== householdId) ||
      (strategy && strategy.householdId !== householdId)
    )
      throw new CreditCardAuthorizationError(
        "Stored credit card data does not match the authorized household.",
      );
    const mortgageAccounts = new Set(mortgages.map((entry) => entry.statement.accountId));
    const statementByAccount = new Map(
      statements.map((entry) => [entry.statement.accountId, entry]),
    );
    const incomeSchedules: readonly IncomeSchedule[] =
      plan?.sourceDraft.incomeSources.status === "known"
        ? plan.sourceDraft.incomeSources.value.map((source) => ({
            incomeSourceId: source.id,
            schedule: source.schedule,
          }))
        : [];
    const cards = accounts.filter(
      (account) => account.kind === "credit" && !mortgageAccounts.has(account.id),
    );
    const debtRules = (strategy?.allocations ?? []).filter(
      (rule) => rule.target.kind === "debt" && cards.some((card) => card.id === rule.target.id),
    );
    return Object.freeze({
      householdId,
      role,
      strategyRevision: strategy?.revision ?? 0,
      debtRules: Object.freeze(debtRules),
      cards: Object.freeze(
        cards.map((account) => {
          const statement = statementByAccount.get(account.id) ?? null;
          return Object.freeze({
            account: Object.freeze({
              id: account.id,
              name: account.name,
              currency: account.currency,
            }),
            statement,
            payoff: statement
              ? projectCreditCardBudget({
                  statement: statement.statement,
                  strategy,
                  incomeSchedules,
                  confirmedBases,
                  maxPayments: 600,
                })
              : null,
          });
        }),
      ),
    });
  };
  const getBook = async (request: CreditCardServiceRequest): Promise<HouseholdCreditCardBook> => {
    const householdId = request.householdId;
    const accessToken = request.accessToken;
    const authorized = await authorize(
      options.verifier,
      options.store,
      { householdId, accessToken },
      false,
    );
    return getBookForAuthorizedHousehold(householdId, authorized.role);
  };
  const saveStatement = async (
    request: CreditCardServiceRequest & Readonly<{ input: unknown }>,
  ) => {
    const householdId = request.householdId;
    const accessToken = request.accessToken;
    const input: SaveCreditCardStatementRequest = parseSaveCreditCardStatementRequest(
      request.input,
    );
    const authorized = await authorize(
      options.verifier,
      options.store,
      { householdId, accessToken },
      true,
    );
    if (input.householdId !== householdId)
      throw new CreditCardAuthorizationError(
        "Statement household does not match the authorized household.",
      );
    const [accounts, mortgages] = await Promise.all([
      options.store.listAccounts(householdId),
      options.store.listMortgageStatements(householdId),
    ]);
    if (accounts.some((entry) => entry.householdId !== householdId))
      throw new CreditCardAuthorizationError(
        "Stored account does not match the authorized household.",
      );
    const account = accounts.find(
      (entry) => entry.id === input.statement.accountId && entry.kind === "credit",
    );
    if (!account)
      throw new CreditCardAccountConflictError(
        "Statement account is not an eligible household credit account.",
      );
    if (mortgages.some((entry) => entry.statement.accountId === account.id))
      throw new CreditCardAccountConflictError(
        "Mortgage-linked accounts cannot be saved as credit cards.",
      );
    const result = await options.store.saveCreditCardStatement({
      ...input,
      actor: authorized.actor,
    });
    const book = await getBookForAuthorizedHousehold(householdId, authorized.role);
    return Object.freeze({ ...book, saved: result.record, replayed: result.replayed });
  };
  return Object.freeze({ getBook, getBookForAuthorizedHousehold, saveStatement });
}
