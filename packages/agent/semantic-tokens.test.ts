import assert from "node:assert/strict";
import test from "node:test";
import {
  parseSemanticText,
  projectSemanticSpeech,
  projectSemanticText,
} from "./semantic-tokens.ts";

test("semantic tokens preserve exact values for display and speech", () => {
  const segments = parseSemanticText(
    "Balance [[money|USD|-123.45]] on [[date|2026-10-01]] is [[percent|12.5]].",
  );
  assert.deepEqual(
    segments.filter((segment) => segment.kind === "token").map((segment) => segment.token),
    [
      {
        kind: "money",
        currency: "USD",
        value: "-123.45",
        display: "USD -123.45",
        speech: "minus one hundred twenty three dollars and forty five cents",
      },
      {
        kind: "date",
        value: "2026-10-01",
        display: "2026-10-01",
        speech: "October first, two thousand twenty six",
      },
      {
        kind: "percent",
        value: "12.5",
        display: "12.5%",
        speech: "twelve point five percent",
      },
    ],
  );
});

test("malformed tokens stay inert text and never become markup", () => {
  const text = "[[money|USD|12.345]] <script>alert(1)</script> [[date|2026-02-30]]";
  const segments = parseSemanticText(text);
  assert.ok(segments.every((segment) => segment.kind === "text"));
  assert.equal(segments.map((segment) => segment.value).join(""), text);
});

test("identifier tokens use a bounded grammar and speak labels, never values", () => {
  assert.deepEqual(parseSemanticText("[[identifier|checking-123]]"), [
    {
      kind: "token",
      token: {
        kind: "identifier",
        value: "checking-123",
        display: "checking-123",
        speech: "reference number",
      },
    },
  ]);
  assert.deepEqual(parseSemanticText("[[identifier|account name]]"), [
    { kind: "text", value: "[[identifier|account name]]" },
  ]);
});

test("dates and identifiers use deterministic speech without changing display values", () => {
  const segments = parseSemanticText(
    "[[date|2026-10-01]] [[identifier|invoice-84920173]] [[identifier|account-00521]]",
  );
  const tokens = segments
    .filter((segment) => segment.kind === "token")
    .map((segment) => segment.token);
  assert.deepEqual(
    tokens.map((item) => item.speech),
    ["October first, two thousand twenty six", "invoice number", "account reference"],
  );
  assert.deepEqual(
    tokens.map((item) => item.display),
    ["2026-10-01", "invoice-84920173", "account-00521"],
  );
  assert.equal(
    projectSemanticSpeech("Payment [[identifier|payment-12345678]] confirmed."),
    "Payment payment reference confirmed.",
  );
  assert.equal(
    projectSemanticSpeech("[[identifier|txn-84920173]]; [[identifier|ref-73]]."),
    "transaction ID; reference number.",
  );
});

test("stream projections hide split tokens and expose only validated display and speech text", () => {
  assert.equal(projectSemanticText("[", false), "");
  assert.equal(projectSemanticText("[[money|USD|12", false), "");
  assert.equal(projectSemanticText("Pay [[money|USD|12.", false), "Pay ");
  assert.equal(projectSemanticText("Pay [[money|USD|12.34]] today.", true), "Pay USD 12.34 today.");
  assert.equal(
    projectSemanticSpeech("Pay [[money|USD|12.34]] today."),
    "Pay twelve dollars and thirty four cents today.",
  );
});

test("an incomplete trailing bracket hides only that bracket, preserving preceding reply text", () => {
  assert.equal(
    projectSemanticText("Pay [[money|USD|12.34]] today [", false),
    "Pay USD 12.34 today ",
  );
});

test("completed unknown semantic syntax remains literal text", () => {
  const text = "Keep [[unknown|future-token]] visible as written.";
  assert.equal(projectSemanticText(text, true), text);
});
