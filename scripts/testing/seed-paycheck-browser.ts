import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { openStorage } from "../../packages/storage/index.ts";

const [directory, issuer] = process.argv.slice(2);
assert.ok(directory && issuer, "Expected synthetic fixture directory and issuer.");
const root = realpathSync(directory);
assert.match(basename(root), /^yacht-club-auth-test\.[A-Za-z0-9]+$/);
const url = new URL(issuer);
assert.equal(url.protocol, "https:");
assert.ok(url.hostname.endsWith(".localhost"));
const storage = openStorage({ path: join(root, "household.sqlite") });
const known = <T>(value: T) => ({ status: "known" as const, value });
try {
  const actor = { issuer, subject: "synthetic-owner" };
  assert.equal(
    storage.getMembership({ ...actor, householdId: "synthetic-household" })?.role,
    "owner",
  );
  assert.equal(storage.getHouseholdPlan("synthetic-household"), null);
  const saved = storage.saveSetupDraft({
    householdId: "synthetic-household",
    actor,
    expectedRevision: 0,
    draft: {
      baseCurrency: known("USD"),
      householdTimeZone: known("America/Detroit"),
      asOfOn: known("2026-09-29"),
      availableFunds: known({ currency: "USD", minor: "90025" }),
      incomeSources: known([
        {
          id: "synthetic-pay",
          label: "Synthetic pay",
          schedule: { kind: "fortnightly", anchorOn: "2026-09-29" },
          pay: { mode: "net", takeHome: known({ currency: "USD", minor: "210050" }) },
        },
      ]),
      obligations: known([
        {
          id: "synthetic-bill",
          label: "Synthetic commitment",
          amount: known({ currency: "USD", minor: "65000" }),
          essential: true,
          schedule: { kind: "monthly", day: { policy: "exact-day", day: 1 } },
          nextDueOn: "2026-10-01",
        },
      ]),
      emptyObligationsAcknowledged: false,
    },
  });
  storage.completeSetup({
    householdId: "synthetic-household",
    actor,
    expectedRevision: saved.revision,
  });
  console.log("Prepared synthetic pay-period configuration; no ledger entries created.");
} finally {
  storage.close();
}
