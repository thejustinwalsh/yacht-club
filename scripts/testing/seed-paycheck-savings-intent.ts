import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { openStorage } from "../../packages/storage/index.ts";

const [directory, issuer] = process.argv.slice(2);
assert.ok(directory && issuer, "Expected an isolated fixture directory and Access issuer.");
const root = realpathSync(directory);
assert.match(basename(root), /^yacht-club-auth-test\.[A-Za-z0-9]+$/);
const issuerUrl = new URL(issuer);
assert.equal(issuerUrl.protocol, "https:");
assert.ok(issuerUrl.hostname.endsWith(".localhost"));

const householdId = "synthetic-household";
const actor = { issuer, subject: "synthetic-owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });
const storage = openStorage({ path: join(root, "household.sqlite") });
try {
  assert.equal(storage.getHouseholdPlan(householdId), null, "use a fresh test household");
  assert.equal(storage.householdStrategy().latestSnapshot(householdId), null);
  assert.equal(storage.getMembership({ ...actor, householdId })?.role, "owner");

  const account = storage.forHousehold(householdId).createAccount({
    id: "savings-intent-checking",
    name: "Synthetic savings-intent checking",
    kind: "checking",
    currency: "USD",
    actor,
  });
  const plan = storage.saveSetupDraft({
    householdId,
    actor,
    expectedRevision: 0,
    requestId: "savings-intent-setup",
    draft: {
      baseCurrency: known("USD"),
      householdTimeZone: known("America/Detroit"),
      asOfOn: known("2026-10-01"),
      availableFunds: known({ currency: "USD", minor: "0" }),
      incomeSources: known([
        {
          id: "savings-intent-income",
          label: "Synthetic salary",
          schedule: { kind: "weekly", anchorOn: "2026-10-01" },
          pay: { mode: "net", takeHome: known({ currency: "USD", minor: "100000" }) },
        },
      ]),
      obligations: known([]),
      emptyObligationsAcknowledged: true,
    },
  });
  storage.completeSetup({ householdId, actor, expectedRevision: plan.revision });
  storage.householdStrategy().saveSnapshot({
    householdId,
    currency: "USD",
    allocations: [
      {
        id: "savings-intent-reserve-rule",
        label: "Browser savings reserve",
        target: { kind: "reserve", id: "savings-intent-reserve" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "10000" } },
        schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
        startsOn: "2026-10-01",
        endsOn: "2026-10-01",
      },
    ],
    expectedRevision: 0,
    requestId: "savings-intent-strategy",
    actor: { ...actor, role: "owner" },
  });
  storage.importLedger({
    householdId,
    actor,
    requestId: "savings-intent-paycheck",
    pairs: [],
    transactions: [
      {
        sourceId: "synthetic:savings-intent:browser",
        accountId: account.id,
        postedAt: "2026-10-01T16:00:00Z",
        amount: { currency: "USD", minor: "100000" },
        status: "posted",
        classification: "paycheck",
      },
    ],
  });
  console.log("Seeded a fresh synthetic setup, one reserve rule, and one paycheck.");
} finally {
  storage.close();
}
