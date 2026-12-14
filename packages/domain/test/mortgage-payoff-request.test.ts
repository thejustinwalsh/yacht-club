import assert from "node:assert/strict";
import test from "node:test";
import {
  InvalidMortgagePayoffRequestError,
  parseMortgagePayoffRequest,
} from "../src/mortgage-payoff-request.ts";

const valid = {
  householdId: "home",
  mortgageId: "mortgage-1",
  statementRevision: 2,
  termsRevision: 3,
  extraMonthlyPrincipal: { currency: "USD", minor: "0" },
};

test("parses the exact payoff scenario request", () => {
  assert.deepEqual(parseMortgagePayoffRequest(valid), valid);
});

test("parses a saved strategy request without accepting client events", () => {
  const saved = {
    householdId: "home",
    mortgageId: "mortgage-1",
    statementRevision: 2,
    termsRevision: 3,
    mode: "saved-strategy",
    strategyRevision: 4,
  } as const;
  assert.deepEqual(parseMortgagePayoffRequest(saved), saved);
  assert.throws(
    () => parseMortgagePayoffRequest({ ...saved, extraPrincipalEvents: [] }),
    InvalidMortgagePayoffRequestError,
  );
  assert.throws(
    () => parseMortgagePayoffRequest({ ...saved, strategyRevision: -1 }),
    InvalidMortgagePayoffRequestError,
  );
});

test("rejects authority, model, and nested extra keys", () => {
  for (const input of [
    { ...valid, actor: { subject: "owner" } },
    { ...valid, model: null },
    { ...valid, extraMonthlyPrincipal: { ...valid.extraMonthlyPrincipal, model: "x" } },
  ]) {
    assert.throws(() => parseMortgagePayoffRequest(input), InvalidMortgagePayoffRequestError);
  }
});

test("rejects negative, noncanonical, and overlong exact money", () => {
  for (const minor of ["-1", "01", "9".repeat(31)]) {
    assert.throws(
      () =>
        parseMortgagePayoffRequest({ ...valid, extraMonthlyPrincipal: { currency: "USD", minor } }),
      InvalidMortgagePayoffRequestError,
    );
  }
});

test("rejects invalid identifiers and revisions", () => {
  assert.throws(
    () => parseMortgagePayoffRequest({ ...valid, mortgageId: "" }),
    InvalidMortgagePayoffRequestError,
  );
  assert.throws(
    () => parseMortgagePayoffRequest({ ...valid, statementRevision: 0 }),
    InvalidMortgagePayoffRequestError,
  );
  assert.throws(
    () => parseMortgagePayoffRequest({ ...valid, termsRevision: 1.5 }),
    InvalidMortgagePayoffRequestError,
  );
});
