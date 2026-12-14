import {
  RobinhoodReportsConflictError,
  RobinhoodReportsForbiddenError,
  RobinhoodReportsInvalidError,
} from "../storage/robinhood-reports.ts";
import {
  parseRobinhoodReportScope,
  parseSaveRobinhoodReportRequest,
} from "../domain/src/robinhood-report-validation.ts";
import type { createRobinhoodReportService } from "./robinhood-report-service.ts";
import {
  parseRobinhoodActivationReview,
  InvalidRobinhoodActivationError,
} from "../domain/src/robinhood-activation.ts";
import {
  RobinhoodActivationConflictError,
  RobinhoodActivationForbiddenError,
  RobinhoodActivationInvalidError,
} from "../storage/robinhood-activation.ts";
import {
  createFateFetchHandler,
  createFateServer,
  FateRequestError,
  type SourceRegistry,
} from "@nkzw/fate/server";
import {
  parseSaveInvestmentLotRequest,
  parseAppendInvestmentQuoteRequest,
  parseSaveSellRuleRequest,
  InvalidInvestmentRequestError,
} from "../domain/src/investment-validation.ts";
import { InvalidInvestmentRuleInputError } from "../domain/src/investment-rules.ts";
import { parsePreparedInvestmentRuleCandidates } from "../domain/src/prepared-investment-rule-candidates.ts";
import type { PreparedInvestmentRuleCandidate } from "../domain/src/prepared-investment-rule-candidates.ts";
import {
  parseRecordInvestmentDecisionRequest,
  InvalidInvestmentDecisionRequestError,
} from "../domain/src/investment-decision-validation.ts";
import { InvalidInvestmentDecisionError } from "../domain/src/investment-decisions.ts";
import {
  InvalidTaxLotMetadataRequestError,
  parseSaveTaxLotMetadataRequest,
} from "../domain/src/tax-lot-metadata.ts";
import {
  InvestmentImmutableConflictError,
  InvestmentRequestConflictError,
  InvestmentRuleRevisionConflictError,
  InvestmentDecisionEvidenceConflictError,
  TaxLotMetadataRevisionConflictError,
  PreparedInvestmentRuleReviewConflictError,
  PreparedInvestmentRuleReviewForbiddenError,
} from "../storage/index.ts";
import { AccessTokenVerificationError } from "./access.ts";
import {
  InvestmentAuthorizationError,
  type createInvestmentService,
  type HouseholdInvestmentBook,
} from "./investment-service.ts";

type Context = Readonly<{ accessToken: string }>;
type Service = ReturnType<typeof createInvestmentService>;
type StageRuleReviewRequest = Readonly<{
  householdId: string;
  requestId: string;
  expectedStageId: string | null;
  candidates: readonly PreparedInvestmentRuleCandidate[] | null;
}>;
function parseStageRuleReviewRequest(value: unknown): StageRuleReviewRequest {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new InvalidInvestmentRequestError("Invalid investment rule review input.");
  const input = value as Record<string, unknown>;
  if (
    Object.keys(input).length !== 4 ||
    !["householdId", "requestId", "expectedStageId", "candidates"].every((key) =>
      Object.hasOwn(input, key),
    )
  )
    throw new InvalidInvestmentRequestError("Invalid investment rule review input.");
  if (
    typeof input.householdId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.householdId) ||
    typeof input.requestId !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.requestId) ||
    (input.expectedStageId !== null &&
      (typeof input.expectedStageId !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.expectedStageId)))
  )
    throw new InvalidInvestmentRequestError("Invalid investment rule review input.");
  return {
    householdId: input.householdId,
    requestId: input.requestId,
    expectedStageId: input.expectedStageId as string | null,
    candidates:
      input.candidates === null ? null : parsePreparedInvestmentRuleCandidates(input.candidates),
  };
}
function householdArgs(input: unknown): { householdId: string } {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).length !== 1 ||
    !Object.hasOwn(input, "householdId")
  )
    throw new InvalidInvestmentRequestError("Only householdId is accepted.");
  const householdId = (input as { householdId: unknown }).householdId;
  if (typeof householdId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(householdId))
    throw new InvalidInvestmentRequestError("Invalid household identifier.");
  return { householdId };
}
function record(book: HouseholdInvestmentBook) {
  return {
    __typename: "HouseholdInvestments" as const,
    id: `investments:${book.householdId}`,
    ...book,
  };
}
async function result<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof AccessTokenVerificationError)
      throw new FateRequestError(
        "UNAUTHORIZED",
        "A valid Cloudflare Access assertion is required.",
        { status: 401 },
      );
    if (
      error instanceof InvestmentAuthorizationError ||
      error instanceof RobinhoodReportsForbiddenError ||
      error instanceof RobinhoodActivationForbiddenError ||
      error instanceof PreparedInvestmentRuleReviewForbiddenError
    )
      throw new FateRequestError("FORBIDDEN", "This identity cannot access these investments.", {
        status: 403,
      });
    if (error instanceof RobinhoodActivationConflictError)
      throw new FateRequestError("BAD_REQUEST", error.message, { status: 409 });
    if (
      error instanceof RobinhoodReportsConflictError ||
      error instanceof InvestmentImmutableConflictError ||
      error instanceof InvestmentRequestConflictError ||
      error instanceof InvestmentRuleRevisionConflictError ||
      error instanceof InvestmentDecisionEvidenceConflictError ||
      error instanceof TaxLotMetadataRevisionConflictError ||
      error instanceof PreparedInvestmentRuleReviewConflictError
    )
      throw new FateRequestError(
        "BAD_REQUEST",
        "The investment record changed or this request conflicts with an earlier save. Reload before trying again.",
        { status: 409 },
      );
    if (
      error instanceof RobinhoodReportsInvalidError ||
      error instanceof RobinhoodActivationInvalidError ||
      error instanceof InvalidRobinhoodActivationError ||
      error instanceof InvalidInvestmentRequestError ||
      error instanceof InvalidInvestmentDecisionRequestError ||
      error instanceof InvalidInvestmentDecisionError ||
      error instanceof InvalidTaxLotMetadataRequestError ||
      error instanceof InvalidInvestmentRuleInputError ||
      error instanceof TypeError ||
      error instanceof RangeError
    )
      throw new FateRequestError(
        "VALIDATION_ERROR",
        "Investment input is invalid or does not match its holding.",
      );
    throw error;
  }
}
async function bookResult(operation: () => Promise<HouseholdInvestmentBook>) {
  return record(await result(operation));
}
export function createInvestmentFateApi(options: {
  reports?: ReturnType<typeof createRobinhoodReportService>;
  service: Service;
  accessTokenFromRequest(request: Request): string;
}) {
  const sources: {
    registry: SourceRegistry<Context>;
    getSource: <_Item extends Record<string, unknown>>() => never;
  } = {
    registry: new Map(),
    getSource() {
      throw new Error("Investment sources are not public roots.");
    },
  };
  const fate = createFateServer<Context>({
    context: ({ request }) => ({
      accessToken: options.accessTokenFromRequest(request),
    }),
    queries: {
      robinhoodReports: {
        type: "RobinhoodReports",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          result(async () => {
            if (!options.reports) throw new Error("Report service unavailable.");
            return options.reports.list({
              ...householdArgs(input.args),
              accessToken: ctx.accessToken,
            });
          }),
      },
      robinhoodReport: {
        type: "RobinhoodReport",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          result(async () => {
            if (!options.reports) throw new Error("Report service unavailable.");
            return options.reports.get({
              ...parseRobinhoodReportScope(input.args),
              accessToken: ctx.accessToken,
            });
          }),
      },
      investments: {
        type: "HouseholdInvestments",
        resolve: ({ ctx, input }: { ctx: Context; input: { args?: unknown } }) =>
          bookResult(() =>
            options.service.getBook({
              ...householdArgs(input.args),
              accessToken: ctx.accessToken,
            }),
          ),
      },
    },
    mutations: {
      "investment.activateRobinhoodReport": {
        type: "RobinhoodReport",
        input: { parse: parseRobinhoodActivationReview },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseRobinhoodActivationReview>;
        }) =>
          result(async () => {
            if (!options.reports) throw new Error("Report service unavailable.");
            return options.reports.activate({
              householdId: input.householdId,
              accessToken: ctx.accessToken,
              input,
            });
          }),
      },
      "investment.saveRobinhoodReport": {
        type: "RobinhoodReport",
        input: { parse: parseSaveRobinhoodReportRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveRobinhoodReportRequest>;
        }) =>
          result(async () => {
            if (!options.reports) throw new Error("Report service unavailable.");
            return options.reports.save({
              householdId: input.householdId,
              accessToken: ctx.accessToken,
              input,
            });
          }),
      },
      "investment.recordDecision": {
        type: "HouseholdInvestments",
        input: { parse: parseRecordInvestmentDecisionRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseRecordInvestmentDecisionRequest>;
        }) =>
          bookResult(() =>
            options.service.recordDecision({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
      "investment.saveLot": {
        type: "HouseholdInvestments",
        input: { parse: parseSaveInvestmentLotRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveInvestmentLotRequest>;
        }) =>
          bookResult(() =>
            options.service.saveLot({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
      "investment.appendQuote": {
        type: "HouseholdInvestments",
        input: { parse: parseAppendInvestmentQuoteRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseAppendInvestmentQuoteRequest>;
        }) =>
          bookResult(() =>
            options.service.appendQuote({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
      "investment.saveRule": {
        type: "HouseholdInvestments",
        input: { parse: parseSaveSellRuleRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveSellRuleRequest>;
        }) =>
          bookResult(() =>
            options.service.saveRule({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
      "investment.saveTaxLotMetadata": {
        type: "HouseholdInvestments",
        input: { parse: parseSaveTaxLotMetadataRequest },
        resolve: ({
          ctx,
          input,
        }: {
          ctx: Context;
          input: ReturnType<typeof parseSaveTaxLotMetadataRequest>;
        }) =>
          bookResult(() =>
            options.service.saveTaxLotMetadata({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
      "investment.stageRuleReview": {
        type: "HouseholdInvestments",
        input: { parse: parseStageRuleReviewRequest },
        resolve: ({ ctx, input }: { ctx: Context; input: StageRuleReviewRequest }) =>
          bookResult(() =>
            options.service.stageRuleReview({
              accessToken: ctx.accessToken,
              householdId: input.householdId,
              input,
            }),
          ),
      },
    },
    roots: {},
    sources,
  });
  return { fate, handler: createFateFetchHandler(fate) };
}
