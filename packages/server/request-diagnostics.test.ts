import assert from "node:assert/strict";
import test from "node:test";
import { requestFailureDiagnostic } from "./request-diagnostics.ts";

test("request diagnostics omit financial messages, identifiers and absolute paths", () => {
  const error = new TypeError("Private account secret; USD 123.45");
  error.stack =
    "TypeError: Private account secret; USD 123.45\n" +
    "    at privateAccountLabel (/Users/private/releases/id/dist/server/index.js:42:3)\n" +
    "    at /Users/private/Developer/yacht-club/packages/server/fate.ts:19:2\n" +
    "    at /Users/private/financial-records.json:1:2";
  assert.deepEqual(requestFailureDiagnostic(error), {
    kind: "TypeError",
    locations: ["dist/server/index.js:42:3", "packages/server/fate.ts:19:2"],
  });
  assert.deepEqual(requestFailureDiagnostic({ payload: "Private account secret" }), {
    kind: "Error",
    locations: [],
  });
});
