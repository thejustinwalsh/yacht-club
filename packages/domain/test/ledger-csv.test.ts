import assert from "node:assert/strict";
import test from "node:test";

import {
  MAX_LEDGER_CSV_BYTES,
  MAX_LEDGER_CSV_FIELD_LENGTH,
  canonicalLedgerCsvTemplate,
  reconcileLedgerImport,
  stageLedgerCsv,
} from "../src/index.ts";

const header = "source_id,posted_at,amount_minor,currency,classification,status,supersedes_source_id";
const input = (csvText: string) => ({ csvText, accountId: "checking-a", sourceNamespace: "manual-csv" });

test("stages the canonical template with BOM, CRLF, and RFC quoted commas", () => {
  const csv = `\uFEFF${header}\r\n"source, ""one""",2028-02-29T23:59:59Z,-1200,USD,purchase,posted,\r\nsource-two,2028-03-01T08:00:00-05:00,1200,USD,income,pending,source-one\r\n`;
  const result = stageLedgerCsv(input(csv));
  assert.equal(result.rowCount, 2);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.transactions, [
    {
      sourceId: "manual-csv:checking-a:source, \"one\"",
      accountId: "checking-a",
      postedAt: "2028-02-29T23:59:59Z",
      amount: { currency: "USD", minor: "-1200" },
      classification: "purchase",
      status: "posted",
    },
    {
      sourceId: "manual-csv:checking-a:source-two",
      accountId: "checking-a",
      postedAt: "2028-03-01T08:00:00-05:00",
      amount: { currency: "USD", minor: "1200" },
      classification: "income",
      status: "pending",
      supersedesSourceId: "manual-csv:checking-a:source-one",
    },
  ]);
});

test("optional supersedes column may be absent, while unexpected or missing headers fail closed", () => {
  const withoutOptional = stageLedgerCsv(input("source_id,posted_at,amount_minor,currency,classification,status\nsource-a,2028-03-01T00:00:00Z,0,USD,opening-balance,posted"));
  assert.deepEqual(withoutOptional.issues, []);
  assert.equal(withoutOptional.transactions.length, 1);

  const unexpected = stageLedgerCsv(input(`${header},description\nsource-a,2028-03-01T00:00:00Z,0,USD,opening-balance,posted,,ignored`));
  assert.deepEqual(unexpected.transactions, []);
  assert.match(unexpected.issues[0]!.message, /Unexpected CSV column/);

  const missing = stageLedgerCsv(input("source_id,posted_at,amount_minor,currency,classification\nsource-a,2028-03-01T00:00:00Z,0,USD,opening-balance"));
  assert.match(missing.issues[0]!.message, /Missing required CSV column/);
});

test("row validation reports exact canonical-field failures and duplicates instead of replaying them", () => {
  const csv = `${header}\nsource-a,2028-03-01T00:00:00Z,-10,USD,purchase,posted,\nsource-a,2028-03-01T00:00:00Z,-10,USD,purchase,posted,\nsource-b,2028-02-30T00:00:00Z,12.5,usd,bonus,posted,`;
  const result = stageLedgerCsv(input(csv));
  assert.equal(result.rowCount, 3);
  assert.equal(result.transactions.length, 1);
  assert.deepEqual(result.issues.map((issue) => issue.row), [2, 3, 4]);
  assert.match(result.issues[0]!.message, /Duplicate source_id/);
  assert.match(result.issues[2]!.message, /postedAt/);
});

test("CSV keeps pending replacement identities account-scoped without relying on row order", () => {
  const staged = stageLedgerCsv(input(`${header}\nposted-observation,2028-03-02T00:00:00Z,-103,USD,purchase,posted,pending-observation\npending-observation,2028-03-01T00:00:00Z,-100,USD,purchase,pending,`));
  assert.deepEqual(staged.issues, []);
  assert.equal(staged.transactions[0]?.supersedesSourceId, "manual-csv:checking-a:pending-observation");
  assert.doesNotThrow(() => reconcileLedgerImport({ transactions: staged.transactions, pairs: [] }));
});

test("RFC quoted newlines and malformed CSV have bounded, row-addressable staging failures", () => {
  const quotedNewline = stageLedgerCsv(input(`${header}\n"source\nnewline",2028-03-01T00:00:00Z,-1,USD,purchase,posted,`));
  assert.equal(quotedNewline.rowCount, 1);
  assert.deepEqual(quotedNewline.issues.map((issue) => issue.row), [2]);

  const malformed = stageLedgerCsv(input(`${header}\n"unterminated,2028-03-01T00:00:00Z,-1,USD,purchase,posted,`));
  assert.deepEqual(malformed.transactions, []);
  assert.deepEqual(malformed.issues.map((issue) => issue.row), [2]);
});

test("a declared custom template maps only its own strict headers", () => {
  const template = {
    sourceIdColumn: "external",
    postedAtColumn: "time",
    amountMinorColumn: "minor",
    currencyColumn: "ccy",
    classificationColumn: "class",
    statusColumn: "state",
  };
  const result = stageLedgerCsv({
    ...input("external,time,minor,ccy,class,state\nsource-a,2028-03-01T00:00:00Z,-1,USD,purchase,posted"),
    template,
  });
  assert.deepEqual(result.issues, []);
  assert.equal(result.transactions[0]?.sourceId, "manual-csv:checking-a:source-a");
  assert.equal(canonicalLedgerCsvTemplate.sourceIdColumn, "source_id");
});

test("file-byte, row, and field-length limits fail before staging can commit", () => {
  const invalidContext = stageLedgerCsv({ csvText: header, accountId: "", sourceNamespace: "manual-csv" });
  assert.deepEqual(invalidContext.issues.map((issue) => issue.row), [0]);

  const oversized = stageLedgerCsv(input("x".repeat(MAX_LEDGER_CSV_BYTES + 1)));
  assert.deepEqual(oversized.issues.map((issue) => issue.row), [0]);

  const longField = stageLedgerCsv(input(`${header}\n${"x".repeat(MAX_LEDGER_CSV_FIELD_LENGTH + 1)},2028-03-01T00:00:00Z,-1,USD,purchase,posted,`));
  assert.deepEqual(longField.issues.map((issue) => issue.row), [2]);

  const row = "source-a,2028-03-01T00:00:00Z,-1,USD,purchase,posted,";
  const tooManyRows = stageLedgerCsv(input(`${header}\n${Array.from({ length: 1001 }, () => row).join("\n")}`));
  assert.equal(tooManyRows.rowCount, 1001);
  assert.deepEqual(tooManyRows.issues.map((issue) => issue.row), [0]);
});
