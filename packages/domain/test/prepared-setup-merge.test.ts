import assert from "node:assert/strict";
import test from "node:test";
import { mergePreparedSetup } from "../src/prepared-setup-merge.ts";
import type { SetupDraftDto, SetupObligationDto } from "../src/setup.ts";

const known = <T>(value: T) => ({ status: "known" as const, value });
const missing = { status: "not-entered" as const };
const money = (minor: string, currency = "USD") => ({ currency, minor });
const obligation = (id: string, label = id, minor = "1000"): SetupObligationDto => ({
  id,
  label,
  amount: known(money(minor)),
  schedule: { kind: "monthly", day: { policy: "exact-day", day: 15 } },
  nextDueOn: "2026-10-15",
  essential: true,
});
const draft = (overrides: Partial<SetupDraftDto> = {}): SetupDraftDto => ({
  baseCurrency: known("USD"),
  householdTimeZone: known("America/Detroit"),
  asOfOn: known("2026-10-03"),
  availableFunds: known(money("25000")),
  incomeSources: known([]),
  obligations: known([obligation("rent", "Rent")]),
  emptyObligationsAcknowledged: false,
  ...overrides,
});

test("missing fields preserve current values and estimates cannot replace known answers", () => {
  const current = draft({
    householdTimeZone: known("America/Detroit"),
    availableFunds: known(money("25000")),
  });
  const incoming = draft({
    baseCurrency: missing,
    householdTimeZone: { status: "estimated", value: "America/New_York" },
    availableFunds: { status: "estimated", value: money("1") },
    incomeSources: missing,
    obligations: missing,
  });
  const merged = mergePreparedSetup(current, incoming);
  assert.equal(merged.baseCurrency.status, "known");
  assert.deepEqual(merged.householdTimeZone, known("America/Detroit"));
  assert.deepEqual(merged.availableFunds, known(money("25000")));
  assert.deepEqual(merged.obligations, current.obligations);
});

test("known explicit zero is an answer and changed balances discard provider evidence", () => {
  const evidence = {
    kind: "provider-account-balance" as const,
    accountId: "acct-1",
    balanceKind: "balance" as const,
    amount: money("25000"),
    observedAt: "2026-10-03T12:00:00.000Z",
    receivedAt: "2026-10-03T12:01:00.000Z",
    snapshotId: "snap-1",
    localConnectionId: "local-1",
    providerConnectionId: "provider-1",
    providerAccountId: "remote-1",
  };
  const current = draft({ availableFundsEvidence: evidence });
  const same = mergePreparedSetup(current, draft({ availableFunds: known(money("25000")) }));
  assert.deepEqual(same.availableFundsEvidence, evidence);
  const zero = mergePreparedSetup(current, draft({ availableFunds: known(money("0")) }));
  assert.deepEqual(zero.availableFunds, known(money("0")));
  assert.equal(zero.availableFundsEvidence, undefined);
});

test("known collections replace matching IDs and preserve unrelated IDs without name matching", () => {
  const current = draft({
    obligations: known([obligation("id-a", "Same name"), obligation("id-b", "Bills")]),
  });
  const incoming = draft({
    obligations: known([obligation("id-a", "Updated", "3000"), obligation("id-c", "Same name")]),
  });
  const result = mergePreparedSetup(current, incoming);
  assert.deepEqual(
    result.obligations,
    known([
      obligation("id-a", "Updated", "3000"),
      obligation("id-b", "Bills"),
      obligation("id-c", "Same name"),
    ]),
  );
});

test("estimated collections preserve a known complete collection; acknowledged known empty obligations clear it", () => {
  const current = draft();
  const estimated = draft({ obligations: { status: "estimated", value: [obligation("new")] } });
  assert.deepEqual(mergePreparedSetup(current, estimated).obligations, current.obligations);
  const cleared = mergePreparedSetup(
    current,
    draft({ obligations: known([]), emptyObligationsAcknowledged: true }),
  );
  assert.deepEqual(cleared.obligations, known([]));
  assert.equal(cleared.emptyObligationsAcknowledged, true);
  const unacknowledged = mergePreparedSetup(current, draft({ obligations: known([]) }));
  assert.deepEqual(unacknowledged.obligations, current.obligations);
});

test("merged currency mismatches and collection-limit violations throw without mutating input drafts", () => {
  const current = draft();
  const before = structuredClone(current);
  assert.throws(() => mergePreparedSetup(current, draft({ baseCurrency: known("CAD") })));
  assert.deepEqual(current, before);

  const excessive = Array.from({ length: 501 }, (_, index) => obligation(`id-${index}`));
  assert.throws(() => mergePreparedSetup(current, draft({ obligations: known(excessive) })));
  assert.deepEqual(current, before);
});

const income = (id: string): import("../src/setup.ts").IncomeSourceDto => ({
  id,
  label: id,
  schedule: { kind: "fortnightly", anchorOn: "2026-10-09" },
  pay: { mode: "net", takeHome: known(money("200000")) },
});

test("matching source IDs preserve known nested amounts when prepared answers are absent or estimated", () => {
  const savedIncome = income("salary");
  const saved = draft({ incomeSources: known([savedIncome, income("other")]) });
  const incoming = draft({
    incomeSources: known([{ ...savedIncome, pay: { mode: "net", takeHome: missing } }]),
    obligations: known([
      { ...obligation("rent", "Rent"), amount: { status: "estimated", value: money("1") } },
    ]),
  });
  const before = structuredClone(incoming);
  const merged = mergePreparedSetup(saved, incoming);
  assert.deepEqual(merged.incomeSources, saved.incomeSources);
  assert.deepEqual(merged.obligations, saved.obligations);
  assert.deepEqual(incoming, before);
  const updated = mergePreparedSetup(
    saved,
    draft({
      incomeSources: known([
        { ...savedIncome, pay: { mode: "net", takeHome: known(money("210000")) } },
      ]),
    }),
  );
  assert.deepEqual(
    updated.incomeSources,
    known([
      { ...savedIncome, pay: { mode: "net", takeHome: known(money("210000")) } },
      income("other"),
    ]),
  );
});

test("gross source merge preserves known pay and deduction answers without converting pay modes", () => {
  const saved = draft({
    incomeSources: known([
      {
        ...income("salary"),
        pay: {
          mode: "gross",
          grossPay: known(money("300000")),
          payrollDeductions: known([{ id: "tax", amount: money("50000") }]),
        },
      },
    ]),
  });
  const incoming = draft({
    incomeSources: known([
      {
        ...income("salary"),
        pay: {
          mode: "gross",
          grossPay: { status: "estimated", value: money("1") },
          payrollDeductions: missing,
        },
      },
    ]),
  });
  assert.deepEqual(mergePreparedSetup(saved, incoming).incomeSources, saved.incomeSources);
  assert.deepEqual(
    mergePreparedSetup(saved, draft({ incomeSources: known([income("salary")]) })).incomeSources,
    known([income("salary")]),
  );
});

test("merging collections cannot silently confirm retained estimates or bypass union limits", () => {
  const current = draft({ obligations: { status: "estimated", value: [obligation("old")] } });
  const union = mergePreparedSetup(current, draft({ obligations: known([obligation("new")]) }));
  assert.deepEqual(union.obligations, {
    status: "estimated",
    value: [obligation("old"), obligation("new")],
  });
  const replaced = mergePreparedSetup(current, draft({ obligations: known([obligation("old")]) }));
  assert.deepEqual(replaced.obligations, known([obligation("old")]));
  const half = Array.from({ length: 251 }, (_, index) => obligation(`id-${index}`));
  const second = Array.from({ length: 250 }, (_, index) => obligation(`id-${index + 251}`));
  assert.throws(() =>
    mergePreparedSetup(draft({ obligations: known(half) }), draft({ obligations: known(second) })),
  );
  const sources = Array.from({ length: 51 }, (_, index) => income(`income-${index}`));
  const extra = Array.from({ length: 50 }, (_, index) => income(`income-${index + 51}`));
  assert.throws(() =>
    mergePreparedSetup(
      draft({ incomeSources: known(sources) }),
      draft({ incomeSources: known(extra) }),
    ),
  );
});

test("balance evidence is never adopted from an import and loses provenance when its context changes", () => {
  const evidence: NonNullable<SetupDraftDto["availableFundsEvidence"]> = {
    kind: "provider-account-balance",
    accountId: "acct-1",
    balanceKind: "balance",
    amount: money("25000"),
    observedAt: "2026-10-03T12:00:00.000Z",
    receivedAt: "2026-10-03T12:01:00.000Z",
    snapshotId: "snap-1",
    localConnectionId: "local-1",
    providerConnectionId: "provider-1",
    providerAccountId: "remote-1",
  };
  assert.equal(
    mergePreparedSetup(draft(), draft({ availableFundsEvidence: evidence })).availableFundsEvidence,
    undefined,
  );
  const current = draft({ availableFundsEvidence: evidence });
  assert.equal(
    mergePreparedSetup(current, draft({ asOfOn: known("2026-10-04") })).availableFundsEvidence,
    undefined,
  );
  assert.equal(
    mergePreparedSetup(current, draft({ householdTimeZone: known("America/New_York") }))
      .availableFundsEvidence,
    undefined,
  );
  assert.deepEqual(
    mergePreparedSetup(
      current,
      draft({ availableFunds: missing, asOfOn: missing, householdTimeZone: missing }),
    ).availableFundsEvidence,
    evidence,
  );
});
