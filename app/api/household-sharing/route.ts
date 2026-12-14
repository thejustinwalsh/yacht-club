import { getApplicationRuntime } from "../../../packages/http/runtime.ts";
export async function POST(request: Request) {
  return getApplicationRuntime().householdSharingHandler(request);
}
