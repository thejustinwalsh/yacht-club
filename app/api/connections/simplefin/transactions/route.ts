import { getApplicationRuntime } from "../../../../../packages/http/runtime.ts";
import { createProviderTransactionsApi } from "../../../../../packages/http/provider-transactions.ts";

export async function GET(request: Request) {
  const runtime = getApplicationRuntime();
  return createProviderTransactionsApi({
    service: runtime.providerTransactionService,
    householdId: runtime.config.householdId,
    applicationOrigin: runtime.config.applicationOrigin,
  }).list(request);
}

export async function POST(request: Request) {
  const runtime = getApplicationRuntime();
  return createProviderTransactionsApi({
    service: runtime.providerTransactionService,
    householdId: runtime.config.householdId,
    applicationOrigin: runtime.config.applicationOrigin,
  }).commit(request);
}
