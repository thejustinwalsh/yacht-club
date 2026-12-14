import { getApplicationRuntime } from "../../../packages/http/runtime.ts";
export async function GET(request: Request) {
  return getApplicationRuntime().spendingHandler(request);
}
export async function POST(request: Request) {
  return getApplicationRuntime().spendingHandler(request);
}
