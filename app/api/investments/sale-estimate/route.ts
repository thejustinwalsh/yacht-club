import { prepareSaleGoalComparison } from "../../../../packages/server/sale-goal-context.ts";
import { GoalPolicyAuthorizationError } from "../../../../packages/server/goal-policy-service.ts";
import { getApplicationRuntime } from "../../../../packages/http/runtime.ts";
import { accessTokenFromRequest } from "../../../../packages/http/access-token.ts";
import {
  boundJsonRequest,
  privateResponse,
  validateBrowserRequest,
} from "../../../../packages/http/request-boundary.ts";
import { AccessTokenVerificationError } from "../../../../packages/server/access.ts";
import { InvestmentAuthorizationError } from "../../../../packages/server/investment-service.ts";
import { TaxAssumptionsAuthorizationError } from "../../../../packages/server/tax-assumptions-service.ts";
import { prepareSaleEstimate } from "../../../../packages/server/sale-estimate-context.ts";
import { calculateSaleTaxEstimate } from "../../../../packages/domain/src/sale-tax-estimate.ts";
import { isCalendarDate } from "../../../../packages/domain/src/schedules.ts";

export async function POST(request: Request) {
  try {
    const runtime = getApplicationRuntime();
    const rejected = validateBrowserRequest(request, runtime.config.applicationOrigin);
    if (rejected) return privateResponse(rejected);
    const bounded = await boundJsonRequest(request, 2048);
    if (bounded instanceof Response) return privateResponse(bounded);
    let body: unknown;
    try {
      body = await bounded.json();
    } catch {
      return invalid();
    }
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).length !== 3 ||
      !("ruleId" in body) ||
      !("saleOn" in body) ||
      !("fees" in body)
    )
      return invalid();
    const { ruleId, saleOn, fees } = body;
    if (
      typeof ruleId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(ruleId) ||
      typeof saleOn !== "string" ||
      !isCalendarDate(saleOn)
    )
      return invalid();
    if (
      !fees ||
      typeof fees !== "object" ||
      Array.isArray(fees) ||
      Object.keys(fees).length !== 2 ||
      !("minor" in fees) ||
      !("currency" in fees) ||
      typeof fees.minor !== "string" ||
      !/^(0|[1-9]\d{0,29})$/.test(fees.minor) ||
      typeof fees.currency !== "string" ||
      !/^[A-Z]{3}$/.test(fees.currency)
    )
      return invalid();
    const context = {
      householdId: runtime.config.householdId,
      accessToken: accessTokenFromRequest(request),
    };
    const book = await runtime.investmentService.getBook(context);
    const assumptions = await runtime.taxAssumptionsService.getBook(context);
    const prepared = prepareSaleEstimate({
      book,
      assumptions: assumptions.assumptions,
      ruleId,
      saleOn,
      fees: { minor: fees.minor, currency: fees.currency },
    });
    if (prepared.status === "blocked") return privateResponse(Response.json(prepared));
    const estimate = calculateSaleTaxEstimate(prepared);
    const goals = await runtime.goalPolicyService.getSnapshot(context);
    return privateResponse(
      Response.json({
        estimate,
        goalComparison: prepareSaleGoalComparison(goals.snapshot, estimate),
        provenance: prepared.provenance,
        economics: prepared.economics,
      }),
    );
  } catch (error) {
    const status =
      error instanceof AccessTokenVerificationError
        ? 401
        : error instanceof InvestmentAuthorizationError ||
            error instanceof TaxAssumptionsAuthorizationError ||
            error instanceof GoalPolicyAuthorizationError
          ? 403
          : error instanceof TypeError || error instanceof RangeError
            ? 400
            : 503;
    return privateResponse(
      Response.json(
        {
          error:
            status === 401
              ? "Sign in to estimate a sale."
              : status === 403
                ? "Household access is required."
                : status === 400
                  ? "Check the sale date, fees, and saved assumptions."
                  : "The sale estimate is unavailable.",
        },
        { status },
      ),
    );
  }
}
function invalid() {
  return privateResponse(
    Response.json(
      { error: "Choose a rule, a valid sale date, and explicit fees." },
      { status: 400 },
    ),
  );
}
