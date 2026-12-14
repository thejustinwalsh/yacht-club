import type { MoneyDto } from "./money.ts";
import type { FixedQuantityDto } from "./investment-rules.ts";

export const ROBINHOOD_ACTIVITY_MAX_BYTES = 2_000_000;
export const ROBINHOOD_ACTIVITY_MAX_ROWS = 10_000;

export interface RobinhoodActivityRow {
  readonly row: number;
  readonly cells: readonly string[];
  readonly activityOn: string;
  readonly processOn: string | null;
  readonly settleOn: string | null;
  readonly instrument: string;
  readonly description: string;
  readonly code: string;
  readonly kind: "buy" | "sell" | "cash-dividend" | "needs-review";
  readonly quantity: FixedQuantityDto | null;
  readonly amount: MoneyDto | null;
  readonly price: Readonly<{ atoms: string; scale: number }> | null;
}

export interface RobinhoodActivityPreview {
  readonly headers: readonly string[];
  readonly rows: readonly RobinhoodActivityRow[];
  readonly issues: readonly Readonly<{ row: number; message: string }>[];
  readonly rowCount: number;
}

const REQUIRED = [
  "Activity Date",
  "Process Date",
  "Settle Date",
  "Instrument",
  "Description",
  "Trans Code",
  "Quantity",
  "Price",
  "Amount",
] as const;
const MAX_FIELD_LENGTH = 4_096;
const MAX_HEADERS = 64;
const MAX_NUMERIC_DIGITS = 48;

/** Parses the public Robinhood brokerage activity CSV shape without inferring lots or event IDs. */
export function parseRobinhoodActivityCsv(csvText: string): RobinhoodActivityPreview {
  const issues: { row: number; message: string }[] = [];
  if (new TextEncoder().encode(csvText).length > ROBINHOOD_ACTIVITY_MAX_BYTES) {
    return {
      headers: [],
      rows: [],
      issues: [{ row: 1, message: "CSV exceeds the 2 MB limit." }],
      rowCount: 0,
    };
  }
  let parsed: CsvRecord[];
  try {
    parsed = parseRecords(csvText.replace(/^\uFEFF/, ""));
  } catch (error) {
    const line = error instanceof CsvSyntaxError || error instanceof CsvLimitError ? error.line : 1;
    const message = error instanceof CsvLimitError ? error.message : "CSV syntax is invalid.";
    return { headers: [], rows: [], issues: [{ row: line, message }], rowCount: 0 };
  }
  if (parsed.length === 0 || parsed[0].cells.every((cell) => cell.trim() === "")) {
    return {
      headers: [],
      rows: [],
      issues: [{ row: 1, message: "CSV header row is missing." }],
      rowCount: 0,
    };
  }
  const headers = parsed[0].cells;
  if (headers.length > MAX_HEADERS) {
    return {
      headers: [...headers],
      rows: [],
      issues: [{ row: parsed[0].row, message: "CSV exceeds the 64 column limit." }],
      rowCount: 0,
    };
  }
  const index = new Map<string, number>();
  const folded = headers.map((header) => header.trim().toLowerCase());
  const seen = new Set<string>();
  let duplicateHeader = false;
  for (const header of folded) {
    if (seen.has(header)) {
      issues.push({ row: parsed[0].row, message: "Duplicate header names are not supported." });
      duplicateHeader = true;
    }
    seen.add(header);
  }
  for (const name of REQUIRED) {
    const matches = folded.flatMap((header, i) => (header === name.toLowerCase() ? [i] : []));
    if (matches.length !== 1)
      issues.push({
        row: parsed[0].row,
        message: matches.length
          ? `Required header “${name}” is duplicated.`
          : `Required header “${name}” is missing.`,
      });
    else index.set(name, matches[0]);
  }
  const records = parsed.slice(1).filter((record) => !record.cells.every((cell) => cell === ""));
  if (records.length > ROBINHOOD_ACTIVITY_MAX_ROWS) {
    return {
      headers,
      rows: [],
      issues: [
        ...issues,
        { row: ROBINHOOD_ACTIVITY_MAX_ROWS + 2, message: "CSV exceeds the 10,000 row limit." },
      ],
      rowCount: records.length,
    };
  }
  const rows: RobinhoodActivityRow[] = [];
  if (duplicateHeader) return { headers: [...headers], rows, issues, rowCount: records.length };
  records.forEach(({ cells, row }) => {
    if (cells.length !== headers.length) {
      issues.push({ row, message: "Row has a different number of cells than the header." });
      return;
    }
    if (index.size !== REQUIRED.length) return;
    const get = (name: (typeof REQUIRED)[number]) => cells[index.get(name)!].trim();
    const activityOn = parseDate(get("Activity Date"));
    if (!activityOn) {
      issues.push({ row, message: "Activity Date must be a valid M/D/YYYY date." });
      return;
    }
    const processOn = optionalDate(get("Process Date"), row, "Process Date", issues);
    const settleOn = optionalDate(get("Settle Date"), row, "Settle Date", issues);
    if (processOn === undefined || settleOn === undefined) return;
    const code = get("Trans Code");
    const normalizedCode = code.toLowerCase();
    const suppressedColumn = folded.indexOf("suppressed");
    const suppressed =
      suppressedColumn >= 0 && cells[suppressedColumn].trim().toLowerCase() === "true";
    const codeKind =
      normalizedCode === "buy"
        ? "buy"
        : normalizedCode === "sell"
          ? "sell"
          : normalizedCode === "cdiv"
            ? "cash-dividend"
            : "needs-review";
    const kind = suppressed ? "needs-review" : codeKind;
    const instrument = get("Instrument");
    if ((kind === "buy" || kind === "sell") && !instrument) {
      issues.push({ row, message: "Buy and Sell rows require an instrument." });
      return;
    }
    const quantityText = get("Quantity");
    const quantity = quantityText ? parseDecimal(quantityText, false) : null;
    if (quantityText && !quantity) {
      issues.push({
        row,
        message: "Quantity must be a signed decimal with at most 18 fractional digits.",
      });
      return;
    }
    if ((kind === "buy" || kind === "sell") && (!quantity || BigInt(quantity.atoms) <= 0n)) {
      issues.push({ row, message: "Buy and Sell quantity must be greater than zero." });
      return;
    }
    const amountText = get("Amount");
    const amount = amountText ? parseUsd(amountText) : null;
    if (amountText && !amount) {
      issues.push({
        row,
        message: "Amount must be a USD value with no fraction smaller than one cent.",
      });
      return;
    }
    if (
      !suppressed &&
      ((kind === "buy" && amount && BigInt(amount.minor) > 0n) ||
        (kind === "sell" && amount && BigInt(amount.minor) < 0n))
    ) {
      issues.push({ row, message: "Trade amount sign conflicts with the Buy/Sell code." });
      return;
    }
    if (!suppressed && (kind === "buy" || kind === "sell") && amount?.minor === "0") {
      issues.push({ row, message: "Zero-value trade requires review." });
      return;
    }
    const priceText = get("Price");
    const price = priceText ? parseDecimal(stripDollar(priceText), true) : null;
    if (priceText && !price) {
      issues.push({ row, message: "Price must be a decimal with at most 18 fractional digits." });
      return;
    }
    if (kind === "buy" || kind === "sell") {
      if (!quantity || !amount || !price) {
        issues.push({ row, message: "Buy and Sell rows require quantity, price, and amount." });
        return;
      }
      if (!suppressed && BigInt(price.atoms) <= 0n) {
        issues.push({ row, message: "Trade price must be greater than zero." });
        return;
      }
    }
    if (suppressed)
      issues.push({
        row,
        message: "Suppressed row requires review; it is not classified as a trade.",
      });
    else if (kind === "needs-review")
      issues.push({ row, message: "Transaction code is not recognized; review before importing." });
    rows.push({
      row,
      cells: [...cells],
      activityOn,
      processOn,
      settleOn,
      instrument,
      description: get("Description"),
      code,
      kind,
      quantity,
      amount,
      price,
    });
  });
  return { headers: [...headers], rows, issues, rowCount: records.length };
}

function optionalDate(
  value: string,
  row: number,
  label: string,
  issues: { row: number; message: string }[],
): string | null | undefined {
  if (!value) return null;
  const date = parseDate(value);
  if (!date) {
    issues.push({ row, message: `${label} must be a valid M/D/YYYY date or blank.` });
    return undefined;
  }
  return date;
}

function parseDate(value: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (!match) return null;
  const month = Number(match[1]),
    day = Number(match[2]),
    year = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseUsd(value: string): MoneyDto | null {
  const decimal = parseDecimal(value, true);
  if (!decimal || decimal.scale > 2) return null;
  return {
    currency: "USD",
    minor: (BigInt(decimal.atoms) * 10n ** BigInt(2 - decimal.scale)).toString(),
  };
}

function stripDollar(value: string): string {
  return value.startsWith("$") ? value.slice(1) : value;
}

function parseDecimal(
  source: string,
  allowCurrency: boolean,
): { atoms: string; scale: number } | null {
  let value = source.trim();
  if (allowCurrency) value = stripDollar(value);
  let negative = false;
  if (value.startsWith("(") && value.endsWith(")")) {
    negative = true;
    value = value.slice(1, -1);
  } else if (value.startsWith("-")) {
    negative = true;
    value = value.slice(1);
  } else if (value.startsWith("+")) value = value.slice(1);
  if (allowCurrency) value = stripDollar(value);
  if (value.includes("$") || value.includes("(") || value.includes(")")) return null;
  const match = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/.exec(value);
  if (!match) return null;
  const scale = match[1]?.length ?? 0;
  if (scale > 18) return null;
  const digits = value.replaceAll(",", "").replace(".", "");
  if (digits.length > MAX_NUMERIC_DIGITS) return null;
  let atoms = BigInt(digits).toString();
  if (negative && atoms !== "0") atoms = `-${atoms}`;
  return { atoms, scale };
}

interface CsvRecord {
  readonly cells: string[];
  readonly row: number;
}

class CsvSyntaxError extends Error {
  readonly line: number;
  constructor(line: number) {
    super();
    this.line = line;
  }
}

class CsvLimitError extends Error {
  readonly line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

function parseRecords(text: string): CsvRecord[] {
  const records: CsvRecord[] = [];
  let record: string[] = [],
    cell = "",
    quoted = false,
    afterQuote = false,
    line = 1,
    recordLine = 1,
    atRecordStart = true;
  const append = (value: string) => {
    cell += value;
    if (cell.length > MAX_FIELD_LENGTH)
      throw new CsvLimitError(recordLine, "CSV exceeds the 4,096 character field limit.");
  };
  const pushCell = () => {
    record.push(cell);
    if (record.length > MAX_HEADERS)
      throw new CsvLimitError(recordLine, "CSV exceeds the 64 column limit.");
    cell = "";
  };
  const pushRecord = () => {
    pushCell();
    records.push({ cells: record, row: recordLine });
    record = [];
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        append('"');
        i++;
      } else if (char === '"') {
        quoted = false;
        afterQuote = true;
      } else {
        append(char);
        if (char === "\n") line++;
      }
      continue;
    }
    if (afterQuote && char !== "," && char !== "\r" && char !== "\n")
      throw new CsvSyntaxError(line);
    if (char === '"') {
      if (cell !== "" || !atRecordStart) throw new CsvSyntaxError(line);
      quoted = true;
      atRecordStart = false;
    } else if (char === ",") {
      pushCell();
      afterQuote = false;
      atRecordStart = true;
    } else if (char === "\r" || char === "\n") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      pushRecord();
      afterQuote = false;
      atRecordStart = true;
      line++;
      recordLine = line;
    } else {
      append(char);
      atRecordStart = false;
    }
  }
  if (quoted) throw new CsvSyntaxError(line);
  if (cell !== "" || record.length || afterQuote) pushRecord();
  return records;
}
