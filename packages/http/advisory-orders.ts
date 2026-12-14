import { accessTokenFromRequest } from "./access-token.ts";
import { boundJsonRequest, privateResponse, validateBrowserRequest } from "./request-boundary.ts";
import { AccessTokenVerificationError } from "../server/access.ts";
import {
  AdvisoryOrderAuthorizationError,
  type createAdvisoryOrderService,
  type AdvisoryOrderPlanOrderInput,
} from "../server/advisory-order-service.ts";
import { AdvisoryOrderConflictError } from "../storage/advisory-order-plans.ts";

export type AdvisoryOrdersService = Pick<
  ReturnType<typeof createAdvisoryOrderService>,
  "list" | "save" | "recordExternalCopy"
>;

export function createAdvisoryOrdersHandler(
  options: Readonly<{
    applicationOrigin: string;
    householdId: string;
    service: AdvisoryOrdersService;
  }>,
) {
  return async (request: Request): Promise<Response> => {
    try {
      const accessToken = accessTokenFromRequest(request);
      if (request.method === "GET")
        return privateResponse(
          Response.json({
            plans: await options.service.list({ accessToken, householdId: options.householdId }),
          }),
        );
      const rejected = validateBrowserRequest(request, options.applicationOrigin);
      if (rejected) return privateResponse(rejected);
      const bounded = await boundJsonRequest(request, 262144);
      if (bounded instanceof Response) return privateResponse(bounded);
      let body: unknown;
      try {
        body = await bounded.json();
      } catch {
        throw new TypeError("Invalid JSON");
      }
      if (!isRecord(body)) throw new TypeError("Invalid advisory order plan.");
      const value = body;
      if (value.operation === "copy") {
        if (!hasOnlyKeys(value, ["operation", "requestId", "planId"]))
          throw new TypeError("Invalid advisory order copy.");
        return privateResponse(
          Response.json(
            await options.service.recordExternalCopy({
              accessToken,
              householdId: options.householdId,
              requestId: identifier(value.requestId, "Request id"),
              planId: identifier(value.planId, "Plan id"),
            }),
          ),
        );
      }
      if (!hasOnlyKeys(value, ["requestId", "comparisonId", "order"]))
        throw new TypeError("Invalid advisory order plan.");
      return privateResponse(
        Response.json(
          await options.service.save({
            accessToken,
            householdId: options.householdId,
            requestId: identifier(value.requestId, "Request id"),
            comparisonId: identifier(value.comparisonId, "Comparison id"),
            order: parseOrder(value.order),
          }),
        ),
      );
    } catch (error) {
      const status =
        error instanceof AccessTokenVerificationError
          ? 401
          : error instanceof AdvisoryOrderAuthorizationError
            ? 403
            : error instanceof AdvisoryOrderConflictError
              ? 409
              : error instanceof TypeError || error instanceof RangeError
                ? 400
                : 503;
      return privateResponse(
        Response.json(
          {
            error:
              status === 401
                ? "Sign in to access advisory order plans."
                : status === 403
                  ? "Household access is required."
                  : status === 409
                    ? "This plan request conflicts with a saved record."
                    : status === 400
                      ? "Check the advisory order details and evidence."
                      : "Advisory order plans are unavailable.",
          },
          { status },
        ),
      );
    }
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function identifier(value: unknown, label: string): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError(`${label} is invalid.`);
  return value;
}

function parseOrder(value: unknown): AdvisoryOrderPlanOrderInput {
  if (!isRecord(value) || !hasOnlyKeys(value, ["quantity", "limitPrice", "lotInstruction"]))
    throw new TypeError("Advisory order parameters are invalid.");
  const quantity = value.quantity;
  if (
    !isRecord(quantity) ||
    !hasOnlyKeys(quantity, ["atoms", "scale"]) ||
    typeof quantity.atoms !== "string" ||
    !isExactDecimal(quantity.atoms) ||
    quantity.atoms === "0" ||
    !isValidScale(quantity.scale)
  )
    throw new TypeError("Order quantity is invalid.");
  const limitPrice = value.limitPrice;
  if (
    !isRecord(limitPrice) ||
    !hasOnlyKeys(limitPrice, ["currency", "minorAtoms", "scale"]) ||
    typeof limitPrice.currency !== "string" ||
    !/^[A-Z]{3}$/.test(limitPrice.currency) ||
    typeof limitPrice.minorAtoms !== "string" ||
    !isExactDecimal(limitPrice.minorAtoms) ||
    limitPrice.minorAtoms === "0" ||
    !isValidScale(limitPrice.scale)
  )
    throw new TypeError("Limit price is invalid.");
  if (value.lotInstruction !== "specific-lots" && value.lotInstruction !== "broker-default")
    throw new TypeError("Lot instruction is invalid.");
  return {
    quantity: { atoms: quantity.atoms, scale: quantity.scale },
    limitPrice: {
      currency: limitPrice.currency,
      minorAtoms: limitPrice.minorAtoms,
      scale: limitPrice.scale,
    },
    lotInstruction: value.lotInstruction,
  };
}

function isSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function isValidScale(value: unknown): value is number {
  return isSafeInteger(value) && value >= 0 && value <= 18;
}

function isExactDecimal(value: string): boolean {
  return value.length <= 128 && /^(?:0|[1-9]\d*)$/.test(value);
}
