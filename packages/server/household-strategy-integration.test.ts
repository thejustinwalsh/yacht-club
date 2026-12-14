import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { openStorage } from "../storage/index.ts";
import { createHouseholdStrategyService } from "./household-strategy-service.ts";
import { householdStrategyReferences } from "./household-strategy-references.ts";
import {
  resolveStrategyPeriod,
  type StrategyAllocation,
} from "../domain/src/household-strategy.ts";

const actor = { issuer: "https://synthetic.invalid", subject: "owner" };
const known = <T>(value: T) => ({ status: "known" as const, value });
test("real storage joins only committed household destinations and persists the authorized strategy with one audit", async () => {
  const directory = mkdtempSync(join(tmpdir(), "yacht-strategy-integration-"));
  const path = join(directory, "test.sqlite");
  let storage = openStorage({ path });
  try {
    for (const householdId of ["home", "other"]) {
      storage.createHousehold({ id: householdId, name: "Synthetic household" });
      storage.bootstrapMembership({ householdId, ...actor, role: "owner", actor });
      storage.forHousehold(householdId).createAccount({
        id: `${householdId}-invest`,
        name: "Investments",
        kind: "investment",
        currency: "USD",
        actor,
      });
    }
    storage.forHousehold("home").createAccount({
      id: "euro-invest",
      name: "EUR account",
      kind: "investment",
      currency: "EUR",
      actor,
    });
    const draft = storage.saveSetupDraft({
      householdId: "home",
      expectedRevision: 0,
      actor,
      draft: {
        baseCurrency: known("USD"),
        householdTimeZone: known("America/Detroit"),
        asOfOn: known("2026-10-01"),
        availableFunds: known({ currency: "USD", minor: "200000" }),
        incomeSources: known([
          {
            id: "salary",
            label: "Salary",
            schedule: { kind: "fortnightly", anchorOn: "2026-10-01" },
            pay: { mode: "net", takeHome: known({ currency: "USD", minor: "200000" }) },
          },
        ]),
        obligations: known([]),
        emptyObligationsAcknowledged: true,
      },
    });
    const refs = householdStrategyReferences(storage, "home", "USD");
    assert.equal(refs.incomeSourceExists("salary"), true);
    assert.equal(refs.incomeSourceExists("missing"), false);
    assert.equal(refs.targetExists({ kind: "investment", id: "home-invest" }), true);
    assert.equal(refs.targetExists({ kind: "debt", id: "home-invest" }), false);
    assert.equal(refs.targetExists({ kind: "investment", id: "other-invest" }), false);
    assert.equal(refs.targetExists({ kind: "investment", id: "euro-invest" }), false);
    assert.equal(refs.targetExists({ kind: "budget-category", id: "invented" }), false);
    assert.throws(() => householdStrategyReferences(storage, "home", "EUR"));
    const allocations: StrategyAllocation[] = [
      {
        id: "contribution",
        label: "Investing",
        target: { kind: "investment", id: "home-invest" },
        funding: "available-cash",
        amount: { kind: "fixed", amount: { currency: "USD", minor: "12000" } },
        schedule: { kind: "fortnightly", anchorOn: "2026-10-01" },
        startsOn: "2026-10-01",
        endsOn: null,
      },
    ];
    let referencesAvailable = true;
    const service = createHouseholdStrategyService({
      verifier: { authenticate: async () => actor },
      store: storage.householdStrategy(),
      references: (id, currency) => {
        const references = householdStrategyReferences(storage, id, currency);
        return referencesAvailable
          ? references
          : { targetExists: () => false, incomeSourceExists: () => false };
      },
    });
    const request = {
      accessToken: "synthetic",
      householdId: "home",
      input: { currency: "USD", expectedRevision: 0, requestId: "save-1", allocations },
    };
    const saved = await service.save(request);
    assert.equal(saved.snapshot.revision, 1);
    // A later uncompleted edit remains configuration only while no completed
    // plan exists; once one does, its source draft stays authoritative.
    storage.completeSetup({ householdId: "home", expectedRevision: draft.revision, actor });
    const laterDraft = {
      ...draft.draft,
      baseCurrency: known("EUR"),
      availableFunds: known({ currency: "EUR", minor: "200000" }),
      incomeSources: known([
        {
          id: "later-salary",
          label: "Later salary",
          schedule: { kind: "fortnightly" as const, anchorOn: "2026-10-01" },
          pay: { mode: "net" as const, takeHome: known({ currency: "EUR", minor: "200000" }) },
        },
      ]),
    };
    storage.saveSetupDraft({
      householdId: "home",
      expectedRevision: draft.revision,
      actor,
      draft: laterDraft,
    });
    const completedReferences = householdStrategyReferences(storage, "home", "USD");
    assert.equal(completedReferences.incomeSourceExists("salary"), true);
    assert.equal(completedReferences.incomeSourceExists("later-salary"), false);
    assert.throws(() => householdStrategyReferences(storage, "home", "EUR"));
    referencesAvailable = false;
    assert.equal((await service.save(request)).replayed, true);
    assert.equal(
      storage
        .forHousehold("home")
        .listAuditEvents()
        .filter((event) => event.action === "household-strategy.save").length,
      1,
    );
    referencesAvailable = true;
    await assert.rejects(() =>
      service.save({
        ...request,
        input: {
          ...request.input,
          requestId: "invalid-destination",
          expectedRevision: 1,
          allocations: [{ ...allocations[0]!, target: { kind: "investment", id: "other-invest" } }],
        },
      }),
    );
    assert.equal(storage.householdStrategy().latestSnapshot("home")?.revision, 1);
    storage.close();
    storage = openStorage({ path });
    const reopened = storage.householdStrategy().latestSnapshot("home")!;
    assert.deepEqual(reopened, saved.snapshot);
    assert.deepEqual(
      resolveStrategyPeriod(reopened, { startsOn: "2026-10-01", endsOn: "2026-10-14" }, [])
        .cashCommitments,
      { currency: "USD", minor: "12000" },
    );
  } finally {
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
