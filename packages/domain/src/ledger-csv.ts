import {
  parseImportLedgerRequestInput,
  type ImportLedgerRequestInput,
} from "./ledger-validation.ts";
import type { LedgerSourceTransactionDto } from "./ledger-reconciliation.ts";

export const MAX_LEDGER_CSV_BYTES = 1_000_000;
export const MAX_LEDGER_CSV_ROWS = 1_000;
export const MAX_LEDGER_CSV_FIELD_LENGTH = 2_048;

/** Named columns only: no provider format is inferred from descriptions or positions. */
export interface LedgerCsvTemplate {
  readonly sourceIdColumn: string;
  readonly postedAtColumn: string;
  readonly amountMinorColumn: string;
  readonly currencyColumn: string;
  readonly classificationColumn: string;
  readonly statusColumn: string;
  readonly supersedesSourceIdColumn?: string;
}

/** The first supported interchange format; values are synthetic in documentation and tests. */
export const canonicalLedgerCsvTemplate: Readonly<LedgerCsvTemplate> = Object.freeze({
  sourceIdColumn: "source_id",
  postedAtColumn: "posted_at",
  amountMinorColumn: "amount_minor",
  currencyColumn: "currency",
  classificationColumn: "classification",
  statusColumn: "status",
  supersedesSourceIdColumn: "supersedes_source_id",
});

/** Synthetic documentation/download sample; it contains no household or provider data. */
export const canonicalLedgerCsvExample = [
  "source_id,posted_at,amount_minor,currency,classification,status,supersedes_source_id",
  "demo-purchase-001,2028-03-01T12:00:00Z,-1250,USD,purchase,posted,",
].join("\r\n");

export interface LedgerCsvStagingInput {
  readonly csvText: string;
  /** The account is selected in the authorized UI; it is never taken from the CSV. */
  readonly accountId: string;
  /** Stable provider/manual namespace that prevents source identities crossing accounts. */
  readonly sourceNamespace: string;
  readonly template?: LedgerCsvTemplate;
}

export interface LedgerCsvIssue {
  /** Physical CSV row number; zero describes file-level configuration or size errors. */
  readonly row: number;
  readonly message: string;
}

export interface LedgerCsvStagingResult {
  /** Valid rows for preview only. A nonempty `issues` list blocks import commit. */
  readonly transactions: readonly LedgerSourceTransactionDto[];
  readonly issues: readonly LedgerCsvIssue[];
  /** Data rows encountered, excluding the header and ignored trailing blank line. */
  readonly rowCount: number;
}

/**
 * Parses one declared CSV template into canonical ledger source facts. It has
 * no storage effects and never guesses a financial classification.
 */
export function stageLedgerCsv(input: LedgerCsvStagingInput): LedgerCsvStagingResult {
  if (typeof input.csvText !== "string") return failed("CSV text must be a string.");
  if (utf8ByteLength(input.csvText) > MAX_LEDGER_CSV_BYTES) {
    return failed(`CSV exceeds the ${MAX_LEDGER_CSV_BYTES}-byte staging limit.`);
  }
  try {
    validateStagingContext(input);
  } catch (error) {
    return failed(error instanceof Error ? error.message : "CSV staging context is invalid.");
  }
  const template = input.template ?? canonicalLedgerCsvTemplate;
  let rows: readonly CsvRow[];
  try {
    rows = parseRfcCsv(input.csvText);
  } catch (error) {
    const issue = error instanceof CsvSyntaxError
      ? { row: error.row, message: error.message }
      : { row: 0, message: "CSV could not be parsed." };
    return { transactions: [], issues: [issue], rowCount: 0 };
  }
  if (rows.length === 0) return failed("CSV must include a header row.", 1);

  let columns: Readonly<Record<LedgerCsvField, number>>;
  try {
    columns = headerColumns(rows[0]!.fields, template);
  } catch (error) {
    return { transactions: [], issues: [{ row: rows[0]!.row, message: error instanceof Error ? error.message : "CSV header is invalid." }], rowCount: Math.max(0, rows.length - 1) };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length > MAX_LEDGER_CSV_ROWS) {
    return { transactions: [], issues: [{ row: 0, message: `CSV must contain at most ${MAX_LEDGER_CSV_ROWS} data rows.` }], rowCount: dataRows.length };
  }

  const issues: LedgerCsvIssue[] = [];
  const transactions: LedgerSourceTransactionDto[] = [];
  const firstRowBySourceId = new Map<string, number>();
  for (const row of dataRows) {
    if (row.fields.length !== rows[0]!.fields.length) {
      issues.push({ row: row.row, message: `Expected ${rows[0]!.fields.length} columns, received ${row.fields.length}.` });
      continue;
    }
    try {
      const transaction = parseRow(row.fields, columns, input);
      const firstRow = firstRowBySourceId.get(transaction.sourceId);
      if (firstRow !== undefined) {
        issues.push({ row: firstRow, message: `Duplicate source_id conflicts with row ${row.row}.` });
        issues.push({ row: row.row, message: `Duplicate source_id conflicts with row ${firstRow}.` });
        continue;
      }
      firstRowBySourceId.set(transaction.sourceId, row.row);
      transactions.push(transaction);
    } catch (error) {
      issues.push({ row: row.row, message: error instanceof Error ? error.message : "Row is invalid." });
    }
  }
  return { transactions, issues, rowCount: dataRows.length };
}

type LedgerCsvField = "sourceId" | "postedAt" | "amountMinor" | "currency" | "classification" | "status" | "supersedesSourceId";

interface CsvRow {
  readonly row: number;
  readonly fields: readonly string[];
}

class CsvSyntaxError extends Error {
  readonly row: number;

  constructor(row: number, message: string) {
    super(message);
    this.name = "CsvSyntaxError";
    this.row = row;
  }
}

function parseRow(
  fields: readonly string[],
  columns: Readonly<Record<LedgerCsvField, number>>,
  input: LedgerCsvStagingInput,
): LedgerSourceTransactionDto {
  const rawSourceId = fields[columns.sourceId]!;
  const sourceId = namespacedSourceId(input.sourceNamespace, input.accountId, rawSourceId);
  const supersedesRaw = columns.supersedesSourceId < 0 ? "" : fields[columns.supersedesSourceId]!;
  const candidate: ImportLedgerRequestInput = parseImportLedgerRequestInput({
    householdId: "csv-staging",
    requestId: "csv-staging-row",
    transactions: [{
      sourceId,
      accountId: input.accountId,
      postedAt: fields[columns.postedAt]!,
      amount: { currency: fields[columns.currency]!, minor: fields[columns.amountMinor]! },
      classification: fields[columns.classification]!,
      status: fields[columns.status]!,
      ...(supersedesRaw === "" ? {} : { supersedesSourceId: namespacedSourceId(input.sourceNamespace, input.accountId, supersedesRaw) }),
    }],
    pairs: [],
  });
  return candidate.transactions[0]!;
}

function headerColumns(header: readonly string[], template: LedgerCsvTemplate): Readonly<Record<LedgerCsvField, number>> {
  const expected: ReadonlyArray<readonly [LedgerCsvField, string]> = [
    ["sourceId", templateHeader(template.sourceIdColumn, "source_id")],
    ["postedAt", templateHeader(template.postedAtColumn, "posted_at")],
    ["amountMinor", templateHeader(template.amountMinorColumn, "amount_minor")],
    ["currency", templateHeader(template.currencyColumn, "currency")],
    ["classification", templateHeader(template.classificationColumn, "classification")],
    ["status", templateHeader(template.statusColumn, "status")],
  ];
  const optional = template.supersedesSourceIdColumn === undefined
    ? []
    : [["supersedesSourceId", templateHeader(template.supersedesSourceIdColumn, "supersedes_source_id")] as const];
  const allowed = new Set<string>([...expected, ...optional].map(([, name]) => name));
  if (new Set(header).size !== header.length) throw new Error("CSV header cannot contain duplicate columns.");
  for (const name of header) if (!allowed.has(name)) throw new Error(`Unexpected CSV column: ${name}.`);
  for (const [, name] of expected) if (!header.includes(name)) throw new Error(`Missing required CSV column: ${name}.`);
  const index = (name: string) => header.indexOf(name);
  return {
    sourceId: index(expected[0]![1]),
    postedAt: index(expected[1]![1]),
    amountMinor: index(expected[2]![1]),
    currency: index(expected[3]![1]),
    classification: index(expected[4]![1]),
    status: index(expected[5]![1]),
    supersedesSourceId: optional.length === 0 ? -1 : index(optional[0]![1]),
  };
}

function templateHeader(value: string, defaultName: string): string {
  if (typeof value !== "string" || value.length === 0 || value.length > 128 || /[\r\n,\"]/.test(value)) {
    throw new Error(`CSV template column ${defaultName} is invalid.`);
  }
  return value;
}

function namespacedSourceId(namespace: string, accountId: string, rawSourceId: string): string {
  if (typeof namespace !== "string" || namespace.trim().length === 0 || namespace.length > 64 || /[\u0000-\u001F\u007F]/.test(namespace)) {
    throw new Error("sourceNamespace must be non-empty, bounded, and free of control characters.");
  }
  if (rawSourceId.length === 0) throw new Error("source_id is required.");
  return `${namespace}:${accountId}:${rawSourceId}`;
}

function validateStagingContext(input: LedgerCsvStagingInput): void {
  parseImportLedgerRequestInput({
    householdId: "csv-staging",
    requestId: "csv-staging-context",
    transactions: [{
      sourceId: namespacedSourceId(input.sourceNamespace, input.accountId, "context"),
      accountId: input.accountId,
      postedAt: "2028-03-01T00:00:00Z",
      amount: { currency: "USD", minor: "0" },
      classification: "opening-balance",
      status: "posted",
    }],
    pairs: [],
  });
}

function parseRfcCsv(text: string): readonly CsvRow[] {
  const source = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const rows: CsvRow[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let closedQuote = false;
  let row = 1;
  let recordRow = 1;
  let recordStarted = false;
  const append = (character: string) => {
    field += character;
    recordStarted = true;
    if (field.length > MAX_LEDGER_CSV_FIELD_LENGTH) throw new CsvSyntaxError(row, `CSV field exceeds the ${MAX_LEDGER_CSV_FIELD_LENGTH}-character limit.`);
  };
  const endField = () => { fields.push(field); field = ""; closedQuote = false; };
  const endRow = () => {
    endField();
    rows.push({ row: recordRow, fields });
    fields = [];
    recordStarted = false;
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index]!;
    const next = source[index + 1];
    if (inQuotes) {
      if (character === "\"") {
        if (next === "\"") { append("\""); index += 1; }
        else { inQuotes = false; closedQuote = true; }
      } else {
        append(character);
        if (character === "\n") row += 1;
        else if (character === "\r" && next !== "\n") row += 1;
      }
      continue;
    }
    if (closedQuote) {
      if (character === ",") { endField(); continue; }
      if (character === "\n" || character === "\r") {
        if (character === "\r" && next === "\n") index += 1;
        endRow(); row += 1; recordRow = row; continue;
      }
      throw new CsvSyntaxError(row, "Unexpected character after closing CSV quote.");
    }
    if (character === "\"") {
      if (field.length !== 0) throw new CsvSyntaxError(row, "CSV quotes must begin a field.");
      inQuotes = true;
      recordStarted = true;
    } else if (character === ",") {
      endField();
      recordStarted = true;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && next === "\n") index += 1;
      if (recordStarted || fields.length > 0 || field.length > 0) endRow();
      row += 1;
      recordRow = row;
    } else {
      append(character);
    }
  }
  if (inQuotes) throw new CsvSyntaxError(row, "CSV contains an unterminated quoted field.");
  if (recordStarted || fields.length > 0 || field.length > 0) endRow();
  return rows;
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function failed(message: string, row = 0): LedgerCsvStagingResult {
  return { transactions: [], issues: [{ row, message }], rowCount: 0 };
}
