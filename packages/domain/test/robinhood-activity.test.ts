import assert from "node:assert/strict";
import test from "node:test";
import {
  parseRobinhoodActivityCsv,
  ROBINHOOD_ACTIVITY_MAX_BYTES,
  ROBINHOOD_ACTIVITY_MAX_ROWS,
} from "../src/robinhood-activity.ts";

const header =
  "Activity Date,Process Date,Settle Date,Instrument,Description,Trans Code,Quantity,Price,Amount";
const row = (values: readonly string[]) =>
  values.map((value) => `"${value.replaceAll('"', '""')}"`).join(",");
const csv = (...rows: string[]) => `${header}\r\n${rows.join("\r\n")}`;

test("parses RFC4180 BOM, reordered/extra headers, escaped quotes, multiline descriptions and exact values", () => {
  const headers = [
    "Account Type",
    "Description",
    "Amount",
    "Trans Code",
    "Instrument",
    " Activity Date ",
    "Quantity",
    "Price",
    "Settle Date",
    "Process Date",
    "Suppressed",
  ];
  const record = [
    "Individual",
    "Synthetic reinvestment, said " + '"Buy"' + "\nCUSIP: 000000001",
    "($44.99)",
    "Buy",
    "SYN1",
    "3/14/2028",
    "0.812345",
    "$55.39",
    "3/16/2028",
    "3/14/2028",
    "false",
  ];
  const output = parseRobinhoodActivityCsv(`\uFEFF${row(headers)}\r\n${row(record)}`);
  assert.equal(output.rows.length, 1);
  assert.deepEqual(output.rows[0].quantity, { atoms: "812345", scale: 6 });
  assert.deepEqual(output.rows[0].amount, { currency: "USD", minor: "-4499" });
  assert.deepEqual(output.rows[0].price, { atoms: "5539", scale: 2 });
  assert.equal(output.rows[0].activityOn, "2028-03-14");
  assert.equal(output.rows[0].settleOn, "2028-03-16");
  assert.equal(output.rows[0].description, 'Synthetic reinvestment, said "Buy"\nCUSIP: 000000001');
  assert.equal(output.headers[0], "Account Type");
  assert.equal(output.headers[5], " Activity Date ");
  assert.equal(output.rows[0].cells.length, headers.length);
  assert.equal(output.issues.length, 0);
});

test("recognizes only documented Buy/Sell/CDIV classes and keeps unknown rows for review", () => {
  const out = parseRobinhoodActivityCsv(
    csv(
      row(["1/2/2024", "", "", "XYZ", "buy", "Buy", "1", "$1.23", "($1.23)"]),
      row(["1/2/2024", "", "1/4/2024", "XYZ", "sell", "Sell", "2", "$4.56", "$9.12"]),
      row(["1/2/2024", "1/2/2024", "", "", "Cash div", "CDIV", "", "", "$2.00"]),
      row(["1/2/2024", "", "", "XYZ", "Unmapped", "OEXP", "", "", ""]),
    ),
  );
  assert.deepEqual(
    out.rows.map((item) => item.kind),
    ["buy", "sell", "cash-dividend", "needs-review"],
  );
  assert.match(out.issues[0].message, /not recognized/);
  assert.deepEqual(out.rows[3].quantity, null);
});

test("validates dates, trade requirements, signs, cents, decimal precision, and cell counts without echoing data", () => {
  const out = parseRobinhoodActivityCsv(
    csv(
      row(["2/30/2024", "", "", "SECRET", "", "Buy", "1", "$1.00", "($1.00)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Buy", "0", "$1.00", "($1.00)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Sell", "-0", "$1.00", "$1.00"]),
      row(["2/1/2024", "", "", "XYZ", "", "Sell", "1", "$1.00", "($1.00)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Buy", "1", "-$1.00", "($1.00)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Buy", "$1.00", "$1.00", "($1.00)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Buy", "1", "$1,00", "($1.00)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Buy", "1", "$1.00", "($1.001)"]),
      row(["2/1/2024", "", "", "XYZ", "", "Buy", "1.0000000000000000001", "$1.00", "($1.00)"]),
    ),
  );
  assert.equal(out.rows.length, 0);
  assert.ok(out.issues.some((issue) => issue.message.includes("valid M/D/YYYY")));
  assert.ok(out.issues.some((issue) => issue.message.includes("greater than zero")));
  assert.ok(
    out.issues.some((issue) => issue.message.includes("Trade price must be greater than zero")),
  );
  assert.ok(out.issues.some((issue) => issue.message.includes("sign conflicts")));
  assert.ok(out.issues.some((issue) => issue.message.includes("fraction smaller than one cent")));
  assert.ok(out.issues.some((issue) => issue.message.includes("18 fractional digits")));
  assert.ok(
    out.issues.some((issue) => issue.message.includes("Quantity must be a signed decimal")),
  );
  assert.ok(out.issues.every((issue) => !issue.message.includes("SECRET")));
  const malformed = parseRobinhoodActivityCsv(
    `${header}\n"2/1/2024","","","XYZ","bad "quote,Buy,1,$1.00,($1.00)`,
  );
  assert.equal(malformed.issues[0].message, "CSV syntax is invalid.");
});

test("bounds fields and numeric digits and keeps suppressed trades out of trade classification", () => {
  const headers = `${header},Suppressed`;
  const suppressed = row([
    "5/3/2028",
    "",
    "",
    "SYN2",
    "Canceled order",
    "Buy",
    "1",
    "$1.00",
    "($1.00)",
    "true",
  ]);
  const suppressedOut = parseRobinhoodActivityCsv(`${headers}\n${suppressed}`);
  assert.equal(suppressedOut.rows[0].kind, "needs-review");
  assert.match(suppressedOut.issues[0].message, /Suppressed row/);
  assert.equal(suppressedOut.rows[0].cells.at(-1), "true");

  const huge = "9".repeat(49);
  const out = parseRobinhoodActivityCsv(
    csv(row(["5/3/2028", "", "", "SYN2", "", "Buy", huge, "$1.00", "($1.00)"])),
  );
  assert.ok(
    out.issues.some((issue) => issue.message.includes("Quantity must be a signed decimal")),
  );
  const longField = parseRobinhoodActivityCsv(
    `${header}\n${row(["5/3/2028", "", "", "SYN2", "x".repeat(4097), "Buy", "1", "$1.00", "($1.00)"])}`,
  );
  assert.match(longField.issues[0].message, /4,096 character field limit/);
  const tooManyHeaders = parseRobinhoodActivityCsv(
    `${header},${Array.from({ length: 56 }, (_, i) => `extra${i}`).join(",")}`,
  );
  assert.match(tooManyHeaders.issues[0].message, /64 column/);
});

test("uses physical starting line numbers across blank records and multiline quoted fields", () => {
  const first = row([
    "5/3/2028",
    "",
    "",
    "SYN2",
    "line one\nline two",
    "Buy",
    "1",
    "$1.00",
    "($1.00)",
  ]);
  const bad = row(["2/30/2028", "", "", "SYN2", "bad date", "Buy", "1", "$1.00", "($1.00)"]);
  const out = parseRobinhoodActivityCsv(`${header}\r\n${first}\r\n\r\n${bad}`);
  assert.equal(out.rows[0].row, 2);
  assert.equal(out.issues[0].row, 5);
});

test("reports missing and duplicate required headers and accepts repeated legitimate rows", () => {
  const duplicate = `${header},Activity Date\n${row(["1/1/2024", "", "", "A", "", "Buy", "1", "$1.00", "($1.00)", "1/1/2024"])}`;
  const out = parseRobinhoodActivityCsv(duplicate);
  assert.ok(out.issues.some((issue) => issue.message.includes("duplicated")));
  const duplicateExtra = parseRobinhoodActivityCsv(`${header},Note,note`);
  assert.ok(
    duplicateExtra.issues.some((issue) => issue.message.includes("Duplicate header names")),
  );
  assert.equal(duplicateExtra.rows.length, 0);
  const repeated = parseRobinhoodActivityCsv(
    csv(
      row(["1/1/2024", "", "", "A", "", "Buy", "1", "$1.00", "($1.00)"]),
      row(["1/1/2024", "", "", "A", "", "Buy", "1", "$1.00", "($1.00)"]),
    ),
  );
  assert.equal(repeated.rows.length, 2);
  assert.deepEqual(repeated.rows[0].cells, repeated.rows[1].cells);
});

test("enforces the byte and row limits", () => {
  assert.match(
    parseRobinhoodActivityCsv("x".repeat(ROBINHOOD_ACTIVITY_MAX_BYTES + 1)).issues[0].message,
    /2 MB/,
  );
  const tooMany = `${header}\n${Array.from({ length: ROBINHOOD_ACTIVITY_MAX_ROWS + 1 }, () => row(["1/1/2024", "", "", "A", "", "Buy", "1", "$1.00", "($1.00)"])).join("\n")}`;
  const out = parseRobinhoodActivityCsv(tooMany);
  assert.equal(out.rows.length, 0);
  assert.equal(out.rowCount, ROBINHOOD_ACTIVITY_MAX_ROWS + 1);
  assert.match(out.issues.at(-1)!.message, /10,000 row/);
});
