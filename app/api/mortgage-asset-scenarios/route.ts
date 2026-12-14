import { createMortgageAssetScenarioFateApi } from "../../../packages/server/mortgage-asset-scenario-fate.ts";
import { getApplicationRuntime } from "../../../packages/http/runtime.ts";
import { accessTokenFromRequest } from "../../../packages/http/access-token.ts";
import {
  boundJsonRequest,
  privateResponse,
  validateBrowserRequest,
} from "../../../packages/http/request-boundary.ts";

export async function POST(request: Request) {
  let runtime: ReturnType<typeof getApplicationRuntime>;
  try {
    runtime = getApplicationRuntime();
  } catch {
    return privateResponse(
      Response.json({ error: "Yacht Club is not configured yet." }, { status: 503 }),
    );
  }
  const rejected = validateBrowserRequest(request, runtime.config.applicationOrigin);
  if (rejected) return rejected;
  const bounded = await boundJsonRequest(request);
  if (bounded instanceof Response) return privateResponse(bounded);
  const { handler } = createMortgageAssetScenarioFateApi({
    service: runtime.mortgageAssetScenarioService,
    application: runtime.mortgageAssetScenarioApplication,
    accessTokenFromRequest,
  });
  return privateResponse(await handler(bounded));
}
