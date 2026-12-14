import { clientRoot, createClient, createHTTPTransport, mutation, view } from "@nkzw/fate";
import type {
  RobinhoodReportsRecord,
  RobinhoodReportRecord,
} from "../../server/robinhood-report-service.ts";
export type {
  RobinhoodReportsRecord,
  RobinhoodReportRecord,
} from "../../server/robinhood-report-service.ts";
import type { SaveRobinhoodReportRequest } from "../../domain/src/robinhood-report-validation.ts";
import type { RobinhoodActivationReview } from "../../domain/src/robinhood-activation.ts";
export const robinhoodReportsView = view<RobinhoodReportsRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  reports: true,
});
export const robinhoodReportView = view<RobinhoodReportRecord>()({
  __typename: true,
  id: true,
  householdId: true,
  report: {
    id: true,
    accountId: true,
    fileName: true,
    createdAt: true,
    parsedRows: true,
    issueCount: true,
    sourceDigest: true,
    csvText: true,
  },
  activation: {
    reportId: true,
    accountId: true,
    createdAt: true,
    sourceLotCount: true,
    activeLotCount: true,
    saleCount: true,
  },
  context: { events: true, lots: true, allocations: true },
});
const roots = {
  robinhoodReports: clientRoot<RobinhoodReportsRecord, "RobinhoodReports", { householdId: string }>(
    "RobinhoodReports",
  ),
  robinhoodReport: clientRoot<
    RobinhoodReportRecord,
    "RobinhoodReport",
    { householdId: string; reportId: string }
  >("RobinhoodReport"),
};
const mutations = {
  "investment.activateRobinhoodReport": mutation<
    RobinhoodReportRecord,
    RobinhoodActivationReview,
    RobinhoodReportRecord
  >("RobinhoodReport"),
  "investment.saveRobinhoodReport": mutation<
    RobinhoodReportRecord,
    SaveRobinhoodReportRequest,
    RobinhoodReportRecord
  >("RobinhoodReport"),
};
function recordId(value: unknown): string {
  if (!value || typeof value !== "object" || !("id" in value) || typeof value.id !== "string")
    throw new TypeError("Invalid report record.");
  return value.id;
}
export function createRobinhoodReportClient() {
  return createClient<[typeof roots, typeof mutations], "yacht-robinhood-reports-v1">({
    hydrationScope: "yacht-robinhood-reports-v1",
    roots,
    mutations,
    transport: createHTTPTransport<{
      mutations: {
        "investment.activateRobinhoodReport": {
          input: RobinhoodActivationReview;
          output: RobinhoodReportRecord;
        };
        "investment.saveRobinhoodReport": {
          input: SaveRobinhoodReportRequest;
          output: RobinhoodReportRecord;
        };
      };
    }>({ url: "/api/investments", live: false }),
    types: [
      { type: "RobinhoodReports", getId: recordId },
      { type: "RobinhoodReport", getId: recordId },
    ],
  });
}
