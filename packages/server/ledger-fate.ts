import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  parseCreateLedgerAccountInput,
  parseImportLedgerRequestInput,
  InvalidLedgerRequestError,
} from "../domain/src/ledger-validation.ts";
import {
  DuplicateLedgerPairConflictError,
  DuplicateLedgerSourceConflictError,
  InvalidLedgerReconciliationInputError,
  type LedgerPairDto,
  type LedgerSourceTransactionDto,
} from "../domain/src/ledger-reconciliation.ts";
import { AccountConflictError, LedgerImportRequestConflictError } from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  LedgerAuthorizationError,
  type HouseholdLedger,
  type LedgerServiceRequest,
} from "./ledger-service.ts";

const identifier = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export type LedgerFateContext = Readonly<{ accessToken: string }>;

export type LedgerFateService = Readonly<{
  getAccountStatus(request: LedgerServiceRequest): Promise<{
    householdId: string;
    role: HouseholdLedger["role"];
    accountCount: number;
  }>;
  getLedger(request: LedgerServiceRequest): Promise<HouseholdLedger>;
  createAccount(
    request: LedgerServiceRequest &
      Readonly<{
        requestId: string;
        name: string;
        kind: string;
        currency: string;
      }>,
  ): Promise<HouseholdLedger & Readonly<{ account: Readonly<{ id: string }> }>>;
  importLedger(
    request: LedgerServiceRequest &
      Readonly<{
        requestId: string;
        transactions: readonly LedgerSourceTransactionDto[];
        pairs: readonly LedgerPairDto[];
      }>,
  ): Promise<HouseholdLedger>;
}>;

export type LedgerFateApiOptions = Readonly<{
  service: LedgerFateService;
  /** Extracts an assertion only. The service validates it for every operation. */
  accessTokenFromRequest: (request: Request) => string;
}>;

export class LedgerFateInputError extends Error {
  override name = "LedgerFateInputError";
}

function parseLedgerQueryArgs(value: unknown): Readonly<{ householdId: string }> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new LedgerFateInputError("ledger query args must be an object.");
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).length !== 1 || !("householdId" in record)) {
    throw new LedgerFateInputError("ledger query args must contain only householdId.");
  }
  if (typeof record.householdId !== "string" || !identifier.test(record.householdId)) {
    throw new LedgerFateInputError("householdId must be a 1–128 character identifier.");
  }
  return Object.freeze({ householdId: record.householdId });
}

/** Return plain data DTOs; this surface deliberately exposes no Fate source nodes. */
function ledgerRecord(result: HouseholdLedger) {
  return Object.freeze({
    __typename: "HouseholdLedger" as const,
    id: `ledger:${result.householdId}`,
    householdId: result.householdId,
    role: result.role,
    balances: result.balances ?? null,
    accounts: result.accounts.map((account) => Object.freeze({ ...account })),
    sources: result.sources.map((source) =>
      Object.freeze({
        ...source,
        amount: Object.freeze({ ...source.amount }),
      }),
    ),
    pairs: result.pairs.map((pair) => Object.freeze({ ...pair })),
  });
}

async function asFateResult<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof FateRequestError) throw error;
    if (error instanceof AccessTokenVerificationError) {
      throw new FateRequestError(
        "UNAUTHORIZED",
        "A valid Cloudflare Access assertion is required.",
        { status: 401 },
      );
    }
    if (error instanceof LedgerAuthorizationError) {
      throw new FateRequestError(
        "FORBIDDEN",
        "This identity is not permitted to access this household ledger.",
        { status: 403 },
      );
    }
    if (
      error instanceof LedgerImportRequestConflictError ||
      error instanceof AccountConflictError
    ) {
      throw new FateRequestError("BAD_REQUEST", error.message, { status: 409 });
    }
    if (
      error instanceof LedgerFateInputError ||
      error instanceof InvalidLedgerRequestError ||
      error instanceof InvalidLedgerReconciliationInputError ||
      error instanceof DuplicateLedgerSourceConflictError ||
      error instanceof DuplicateLedgerPairConflictError
    ) {
      throw new FateRequestError("VALIDATION_ERROR", "Ledger input is not valid.");
    }
    throw error;
  }
}

type NoEntitySources = Readonly<{
  registry: SourceRegistry<LedgerFateContext>;
  getSource: <Item extends Record<string, unknown>>() => never;
}>;

const noLedgerSources: NoEntitySources = Object.freeze({
  registry: new Map(),
  getSource() {
    throw new Error("Yacht Club ledger Fate does not expose source roots.");
  },
});

/** Creates request-bound native Fate handlers without opening storage at import time. */
export function createLedgerFateApi(options: LedgerFateApiOptions) {
  const fate = createFateServer<LedgerFateContext>({
    context: ({ request }) =>
      Object.freeze({ accessToken: options.accessTokenFromRequest(request) }),
    queries: {
      ledgerAccountStatus: {
        type: "HouseholdLedgerAccountStatus",
        resolve: ({ ctx, input }: { ctx: LedgerFateContext; input: { args?: unknown } }) =>
          asFateResult(async () => {
            const args = parseLedgerQueryArgs(input.args);
            const status = await options.service.getAccountStatus({
              accessToken: ctx.accessToken,
              householdId: args.householdId,
            });
            return {
              __typename: "HouseholdLedgerAccountStatus",
              id: `ledger-account-status:${status.householdId}`,
              ...status,
            };
          }),
      },
      ledger: {
        resolve: async ({
          ctx,
          input,
        }: Readonly<{ ctx: LedgerFateContext; input: Readonly<{ args?: unknown }> }>) => {
          const args = parseLedgerQueryArgs(input.args);
          return asFateResult(async () =>
            ledgerRecord(
              await options.service.getLedger({
                accessToken: ctx.accessToken,
                householdId: args.householdId,
              }),
            ),
          );
        },
        type: "HouseholdLedger",
      },
    },
    mutations: {
      "account.create": {
        input: { parse: parseCreateLedgerAccountInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: LedgerFateContext;
          input: ReturnType<typeof parseCreateLedgerAccountInput>;
        }>) =>
          asFateResult(async () => {
            const result = await options.service.createAccount({
              accessToken: ctx.accessToken,
              ...input,
            });
            return Object.freeze({
              ...ledgerRecord(result),
              createdAccountId: result.account.id,
            });
          }),
        type: "HouseholdLedger",
      },
      "ledger.import": {
        input: { parse: parseImportLedgerRequestInput },
        resolve: async ({
          ctx,
          input,
        }: Readonly<{
          ctx: LedgerFateContext;
          input: ReturnType<typeof parseImportLedgerRequestInput>;
        }>) =>
          asFateResult(async () =>
            ledgerRecord(
              await options.service.importLedger({
                accessToken: ctx.accessToken,
                ...input,
              }),
            ),
          ),
        type: "HouseholdLedger",
      },
    },
    roots: {},
    sources: noLedgerSources,
  });
  return Object.freeze({ fate, handler: createFateFetchHandler(fate) });
}
