import { ROBINHOOD_ACTIVITY_MAX_BYTES } from "./robinhood-activity.ts";

export type SaveRobinhoodReportRequest = Readonly<{
  householdId: string;
  accountId: string;
  requestId: string;
  fileName: string;
  csvText: string;
}>;
function object(input: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new TypeError("Report input is invalid.");
  const entries = Object.entries(input);
  if (entries.length !== keys.length || entries.some(([key]) => !keys.includes(key)))
    throw new TypeError("Report input is invalid.");
  return Object.fromEntries(entries);
}
function id(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
    throw new TypeError("Report identifier is invalid.");
  return value;
}
export function parseSaveRobinhoodReportRequest(input: unknown): SaveRobinhoodReportRequest {
  const row = object(input, ["householdId", "accountId", "requestId", "fileName", "csvText"]);
  if (
    typeof row.fileName !== "string" ||
    !row.fileName.trim() ||
    row.fileName.length > 160 ||
    Array.from(row.fileName).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    throw new TypeError("Report filename is invalid.");
  if (
    typeof row.csvText !== "string" ||
    new TextEncoder().encode(row.csvText).length > ROBINHOOD_ACTIVITY_MAX_BYTES
  )
    throw new TypeError("Report source is invalid or too large.");
  return {
    householdId: id(row.householdId),
    accountId: id(row.accountId),
    requestId: id(row.requestId),
    fileName: row.fileName,
    csvText: row.csvText,
  };
}
export function parseRobinhoodReportScope(input: unknown): {
  householdId: string;
  reportId: string;
} {
  const row = object(input, ["householdId", "reportId"]);
  return { householdId: id(row.householdId), reportId: id(row.reportId) };
}
