import type { ProviderAccountBalancesProjection } from "../../storage/provider-account-balances.ts";
import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type {
  Account,
  LedgerSourceObservation,
  LedgerReconciliationPair,
} from "../../storage/index.ts";
import type {
  CreateLedgerAccountInput,
  ImportLedgerRequestInput,
} from "../../domain/src/ledger-validation.ts";
export interface HouseholdLedgerRecord {
  readonly __typename: "HouseholdLedger";
  readonly id: string;
  readonly householdId: string;
  readonly role: "owner" | "editor" | "read-only";
  readonly accounts: readonly Account[];
  readonly sources: readonly LedgerSourceObservation[];
  readonly pairs: readonly LedgerReconciliationPair[];
  readonly balances?: ProviderAccountBalancesProjection | null;
}
export interface HouseholdLedgerAccountCountRecord {
  readonly __typename: "HouseholdLedgerAccountStatus";
  readonly id: string;
  readonly householdId: string;
  readonly role: HouseholdLedgerRecord["role"];
  readonly accountCount: number;
}
export interface HouseholdLedgerAccountCreatedRecord extends HouseholdLedgerRecord {
  readonly createdAccountId: string;
}
export const ledgerView = view<HouseholdLedgerRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  accounts: true,
  sources: true,
  pairs: true,
  balances: { evaluatedAt: true, accounts: true },
});
export const ledgerAccountCountView = view<HouseholdLedgerAccountCountRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  accountCount: true,
});
export const ledgerAccountCreatedView = view<HouseholdLedgerAccountCreatedRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  role: true,
  accounts: true,
  sources: true,
  pairs: true,
  balances: { evaluatedAt: true, accounts: true },
  createdAccountId: true,
});
const roots = {
  ledgerAccountStatus: clientRoot<
    HouseholdLedgerAccountCountRecord,
    "HouseholdLedgerAccountStatus",
    { householdId: string }
  >("HouseholdLedgerAccountStatus"),
  ledger: clientRoot<HouseholdLedgerRecord, "HouseholdLedger", { householdId: string }>(
    "HouseholdLedger",
  ),
};
const mutations = {
  "account.create": mutation<
    HouseholdLedgerRecord,
    CreateLedgerAccountInput,
    HouseholdLedgerAccountCreatedRecord
  >("HouseholdLedger"),
  "ledger.import": mutation<HouseholdLedgerRecord, ImportLedgerRequestInput, HouseholdLedgerRecord>(
    "HouseholdLedger",
  ),
};
export function createLedgerClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-ledger-v1">({
    hydrationScope: "yacht-ledger-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "account.create": {
          input: CreateLedgerAccountInput;
          output: HouseholdLedgerAccountCreatedRecord;
        };
        "ledger.import": {
          input: ImportLedgerRequestInput;
          output: HouseholdLedgerRecord;
        };
      };
    }>({ url: "/api/ledger", live: false }),
    types: [
      {
        type: "HouseholdLedgerAccountStatus",
        getId(record) {
          if (
            typeof record !== "object" ||
            record === null ||
            !("id" in record) ||
            typeof record.id !== "string"
          )
            throw new TypeError("Account status id is invalid.");
          return record.id;
        },
      },
      {
        type: "HouseholdLedger",
        getId(record) {
          return (record as HouseholdLedgerRecord).id;
        },
      },
    ],
  });
}
