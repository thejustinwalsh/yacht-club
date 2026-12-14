import {
  parseRobinhoodReportScope,
  parseSaveRobinhoodReportRequest,
} from "../domain/src/robinhood-report-validation.ts";
import type {
  RobinhoodReportsStore,
  RobinhoodReportMeta,
  RobinhoodReportDetail,
} from "../storage/robinhood-reports.ts";
import type {
  RobinhoodActivation,
  RobinhoodActivationStore,
} from "../storage/robinhood-activation.ts";
import {
  parseRobinhoodActivationReview,
  type RobinhoodActivationContext,
} from "../domain/src/robinhood-activation.ts";
import type { AccessIdentityVerifier } from "./access.ts";
import {
  authorizeInvestmentRequest,
  type InvestmentServiceStore,
  type InvestmentServiceRequest,
} from "./investment-service.ts";

export interface RobinhoodReportsRecord {
  __typename: "RobinhoodReports";
  id: string;
  householdId: string;
  reports: readonly RobinhoodReportMeta[];
}
export interface RobinhoodReportRecord {
  __typename: "RobinhoodReport";
  id: string;
  householdId: string;
  report: RobinhoodReportDetail;
  activation: RobinhoodActivation | null;
  context: {
    events: RobinhoodActivationContext["events"];
    lots: RobinhoodActivationContext["lots"];
    allocations: RobinhoodActivationContext["allocations"];
  } | null;
}
export function createRobinhoodReportService(options: {
  verifier: AccessIdentityVerifier;
  memberships: Pick<InvestmentServiceStore, "getMembership">;
  reports: Pick<RobinhoodReportsStore, "list" | "get" | "save">;
  activations?: Pick<RobinhoodActivationStore, "get" | "activate" | "getContext">;
  clock(): string;
}) {
  return {
    async list(request: InvestmentServiceRequest): Promise<RobinhoodReportsRecord> {
      await authorizeInvestmentRequest(options.verifier, options.memberships, request, false);
      return {
        __typename: "RobinhoodReports",
        id: `robinhood-reports:${request.householdId}`,
        householdId: request.householdId,
        reports: options.reports.list(request.householdId),
      };
    },
    async get(
      request: InvestmentServiceRequest & { reportId: string },
    ): Promise<RobinhoodReportRecord> {
      const scope = parseRobinhoodReportScope({
        householdId: request.householdId,
        reportId: request.reportId,
      });
      await authorizeInvestmentRequest(options.verifier, options.memberships, request, false);
      const report = options.reports.get(scope.householdId, scope.reportId);
      if (!report) throw new TypeError("Report is unavailable.");
      const activation = options.activations?.get(scope.householdId, report.id) ?? null;
      return {
        __typename: "RobinhoodReport",
        id: report.id,
        householdId: scope.householdId,
        report,
        activation,
        context: activation
          ? null
          : (options.activations?.getContext(scope.householdId, report.id) ?? null),
      };
    },
    async save(
      request: InvestmentServiceRequest & { input: unknown },
    ): Promise<RobinhoodReportRecord> {
      const actor = await authorizeInvestmentRequest(
        options.verifier,
        options.memberships,
        request,
        true,
      );
      const input = parseSaveRobinhoodReportRequest(request.input);
      if (input.householdId !== request.householdId)
        throw new TypeError("Report household does not match.");
      const report = options.reports.save({
        ...input,
        actor: actor.actor,
        createdAt: options.clock(),
      });
      const activation = options.activations?.get(input.householdId, report.id) ?? null;
      return {
        __typename: "RobinhoodReport",
        id: report.id,
        householdId: input.householdId,
        report,
        activation,
        context: null,
      };
    },
    async activate(
      request: InvestmentServiceRequest & { input: unknown },
    ): Promise<RobinhoodReportRecord> {
      const identity = await authorizeInvestmentRequest(
        options.verifier,
        options.memberships,
        request,
        true,
      );
      const review = parseRobinhoodActivationReview(request.input);
      if (review.householdId !== request.householdId)
        throw new TypeError("Report household does not match.");
      if (!options.activations) throw new Error("Holdings activation is unavailable.");
      const activation = options.activations.activate({
        review,
        actor: identity.actor,
        createdAt: options.clock(),
      });
      const report = options.reports.get(review.householdId, review.reportId);
      if (!report) throw new Error("Activated report is unavailable.");
      return {
        __typename: "RobinhoodReport",
        id: report.id,
        householdId: review.householdId,
        report,
        activation,
        context: null,
      };
    },
  };
}
