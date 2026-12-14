import assert from "node:assert/strict";
import test from "node:test";
import { tableRowsToCsv } from "./table-csv.ts";
test("CSV preserves exact cells, commas, quotes and multiline values", () => {
  assert.equal(
    tableRowsToCsv([
      ["Name", "Amount"],
      ['A, "B"\nC', "1250.25"],
    ]),
    '"Name","Amount"\r\n"A, ""B""\nC","1250.25"\r\n',
  );
});
test("CSV blocks spreadsheet formulas while retaining signed numeric values", () => {
  assert.equal(
    tableRowsToCsv([["=1+1", " @SUM(A1)", "-23.50", "+2", "-cmd"]]),
    '"\'=1+1","\' @SUM(A1)","-23.50","+2","\'-cmd"\r\n',
  );
});
