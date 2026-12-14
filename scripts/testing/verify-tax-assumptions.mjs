import assert from "node:assert/strict";

// API slice verification against the existing synthetic HTTPS app; no new server.
const origin = new URL(
  process.env.YACHT_TEST_URL ?? "https://yacht-club-test.localhost:1355",
).origin;
assert.ok(
  new URL(origin).hostname.endsWith(".localhost") &&
    origin.startsWith("https:"),
);
const owner = process.env.YACHT_TEST_OWNER_COOKIE;
const reader = process.env.YACHT_TEST_READ_ONLY_COOKIE;
assert.ok(owner && reader, "Source the private synthetic access fixture.");
const householdId = "synthetic-household";
const run = crypto.randomUUID();
async function call(path, operation, cookie = owner) {
  const response = await fetch(`${origin}/api/${path}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", cookie },
    body: JSON.stringify({
      version: 1,
      operations: [{ id: "op", select: [], ...operation }],
    }),
  });
  assert.equal(response.headers.get("cache-control"), "no-store");
  return (await response.json()).results[0];
}
const account = await call("ledger", {
  kind: "mutation",
  name: "account.create",
  input: {
    householdId,
    requestId: run,
    name: `Synthetic tax scope ${run}`,
    kind: "investment",
    currency: "USD",
  },
});
assert.equal(account.ok, true);
const accountId = account.data.accounts.find(
  (value) => value.name === `Synthetic tax scope ${run}`,
).id;
const input = {
  householdId,
  requestId: `draft-${run}`,
  expectedRevision: 0,
  assumptions: {
    id: `policy-${run}`,
    effectiveFrom: "2026-01-01",
    effectiveThrough: "2026-12-31",
    status: "draft",
    assetTaxProfile: "taxable-security",
    accountIds: [accountId],
    sourceEvidence: [],
    components: [
      {
        id: "unreviewed",
        jurisdiction: "Synthetic jurisdiction",
        treatment: "unknown",
        sourceEvidenceId: null,
        shortTermRateBps: null,
        longTermRateBps: null,
      },
    ],
  },
};
const save = (value, cookie) =>
  call(
    "tax-assumptions",
    { kind: "mutation", name: "taxAssumptions.save", input: value },
    cookie,
  );
assert.equal((await save(input)).ok, true);
const approved = {
  ...input,
  requestId: `approved-${run}`,
  expectedRevision: 1,
  assumptions: { ...input.assumptions, status: "approved" },
};
assert.equal((await save(approved, reader)).error.code, "FORBIDDEN");
assert.equal((await save(approved)).ok, true);
assert.equal((await save(approved)).ok, true); // Same actor and payload replay, no new revision.
assert.equal(
  (await save({ ...approved, requestId: `stale-${run}` })).error.code,
  "BAD_REQUEST",
);
const read = await call(
  "tax-assumptions",
  { kind: "query", name: "taxAssumptions", args: { householdId } },
  reader,
);
assert.equal(read.ok, true);
const stored = read.data.assumptions.find(
  (value) => value.assumptions.id === input.assumptions.id,
);
assert.equal(stored.revision, 2);
assert.equal(stored.assumptions.components[0].treatment, "unknown");
assert.equal(stored.assumptions.components[0].shortTermRateBps, null);
const denied = await fetch(`${origin}/api/tax-assumptions`, {
  method: "POST",
  headers: {
    origin: "https://other.example.test",
    "content-type": "application/json",
    cookie: owner,
  },
  body: "{}",
});
assert.equal(denied.status, 403);
console.log(
  "Tax API: persisted draft/approval, reader denial/read, replay, stale conflict, unknown-rate preservation and origin boundary passed.",
);
