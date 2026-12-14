import assert from "node:assert/strict";
import { openStorage } from "../../packages/storage/index.ts";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { chooseSelect } from "./form-controls.mjs";

const fixture = process.env.YACHT_TEST_FIXTURE_DIR;
assert.ok(fixture, "The isolated synthetic browser fixture is required.");
assert.ok(process.env.YACHT_TEST_ACCESS_ISSUER);
assert.ok(process.env.YACHT_TEST_OWNER_SUBJECT);
const householdId = "synthetic-household";
const run = crypto.randomUUID().slice(0, 8);
const sourceId = "synthetic:savings-intent:browser";
const reserveId = "savings-intent-reserve";
const reserveLabel = "Browser savings reserve";
const storagePath = `${fixture}/household.sqlite`;
const h = await openHarness({ gpu: false, viewport: { width: 1180, height: 900 } });
h.page.setDefaultTimeout(20_000);

function readStorage(operation) {
  const storage = openStorage({ path: storagePath });
  try {
    return operation(storage);
  } finally {
    storage.close();
  }
}

async function readPaycheckReviews() {
  return h.page.evaluate(async () => {
    const session = await (await fetch("/api/session")).json();
    const response = await fetch("/api/paycheck-reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 1,
        operations: [
          {
            id: "read",
            kind: "query",
            name: "paycheckReviews",
            args: { householdId: session.householdId },
            select: [],
          },
        ],
      }),
    });
    const body = await response.json();
    if (!body.results?.[0]?.ok) throw Error("Authorized paycheck review read failed.");
    return body.results[0].data;
  });
}

try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/paycheck-reviews");
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((response) => response.json())
        .then((s) => s.householdId),
    ),
    householdId,
  );

  const seed = readStorage((store) => {
    const plan = store.getHouseholdPlan(householdId);
    const strategy = store.householdStrategy().latestSnapshot(householdId);
    assert.ok(plan);
    assert.ok(strategy);
    assert.equal(plan.setupRevision, 1);
    assert.equal(strategy.revision, 1);
    assert.equal(strategy.allocations.length, 1);
    assert.equal(plan.sourceDraft.baseCurrency.status, "known");
    assert.equal(plan.sourceDraft.baseCurrency.value, "USD");
    assert.equal(plan.sourceDraft.incomeSources.status, "known");
    const income = plan.sourceDraft.incomeSources.value[0];
    assert.ok(income);
    assert.equal(income.id, "savings-intent-income");
    assert.equal(income.label, "Synthetic salary");
    const account = store.forHousehold(householdId).getAccount("savings-intent-checking");
    assert.ok(account);
    assert.equal(strategy.allocations[0]?.target.id, reserveId);
    assert.equal(
      store.listLedgerSources(householdId).some((source) => source.sourceId === sourceId),
      true,
    );
    return { incomeLabel: income.label };
  });

  await h.visit(`/paycheck-reviews?source=${encodeURIComponent(sourceId)}`);
  await chooseSelect(h.page, "Income source", seed.incomeLabel);
  await h.page.getByRole("radio", { name: "Known", exact: true }).check();
  await h.page.getByLabel("Savings to set aside").fill("200.25");
  await h.page.getByRole("button", { name: "Save review settings", exact: true }).click();
  await h.page.getByRole("button", { name: "Save plan", exact: true }).click();
  const reviewId = await h.page.locator("[data-active-review]").getAttribute("data-active-review");
  assert.ok(reviewId);

  const applyBudget = h.page.getByRole("button", {
    name: "Apply budget to this paycheck",
    exact: true,
  });
  await applyBudget.waitFor();
  if (!(await applyBudget.isEnabled())) {
    const addGross = h.page.getByRole("button", { name: "Add gross pay", exact: true });
    if (await addGross.count()) {
      await addGross.click();
      await h.page.getByLabel(/Gross pay from pay stub/).fill("35000.00");
      await h.page.getByRole("button", { name: "Save gross pay", exact: true }).click();
    }
  }
  await applyBudget.waitFor({ state: "visible" });
  const chooseTreatment = h.page.getByRole("group", { name: "Review current budget" });
  await chooseTreatment.waitFor();
  await h.page.getByText("Review savings: USD 200.25", { exact: true }).waitFor();
  await h.page.getByText(`${reserveLabel} from budget: USD 100.00`, { exact: true }).waitFor();
  const useReserve = h.page.getByRole("radio", {
    name: `Use ${reserveLabel} from budget`,
    exact: true,
  });
  assert.equal(await applyBudget.isEnabled(), false, "an explicit choice is required");
  await useReserve.check();
  assert.equal(await useReserve.evaluate((element) => element.checked), true);
  await h.settleVisuals();
  await h.page.screenshot({ path: await h.outputPath(`paycheck-savings-choice-${run}.png`) });
  await applyBudget.click();
  await h.page.getByText("Saved allocation", { exact: true }).click();
  await h.page.getByRole("group", { name: "Plan saved", exact: true }).waitFor();
  const savedPanel = h.page.getByRole("group", { name: "Plan saved", exact: true });
  const savedPanelText = await savedPanel.innerText();
  console.log("Saved allocation panel:", savedPanelText);
  assert.match(
    savedPanelText,
    /Used Browser savings reserve \(USD 100\.00\) instead of this paycheck review’s USD 200\.25 savings target\./,
  );

  await h.page.reload();
  await h.page.locator(`[data-active-review="${reviewId}"]`).waitFor();
  const persisted = await readPaycheckReviews();
  const persistedProposal = persisted.proposals.find(
    (item) => item.proposal.sourceReviewId === reviewId,
  );
  assert.ok(persistedProposal);
  assert.deepEqual(persistedProposal.proposal.savingsTreatment, {
    kind: "included-in-reserve",
    targetId: reserveId,
    originalAmount: { currency: "USD", minor: "20025" },
    budgetAmount: { currency: "USD", minor: "10000" },
  });
  const storedProposal = readStorage((store) =>
    store
      .listPaycheckReviewProposals(householdId)
      .find((item) => item.proposal.id === persistedProposal.proposal.id),
  );
  assert.ok(storedProposal, "the saved treatment must survive a fresh SQLite read");
  assert.deepEqual(
    storedProposal.proposal.savingsTreatment,
    persistedProposal.proposal.savingsTreatment,
  );

  await h.visit("/plan");
  const planFact = await h.page.evaluate(async () => {
    const response = await fetch("/api/assistant/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intent: "summary" }),
    });
    if (!response.ok) throw Error("Saved-plan summary was unavailable.");
    return response.json();
  });
  assert.ok(
    planFact.text.includes("USD 100.00 instead of the review's USD 200.25 savings target"),
    "the saved deterministic plan summary must describe the selected treatment",
  );
  const overview = h.page.getByRole("region", { name: "Plan overview" });
  await overview.getByText("Available this period", { exact: true }).waitFor();
  assert.match(await overview.innerText(), /USD 900\.00/);
  await h.page.getByText("View data", { exact: true }).first().click();
  const allocationTable = h.page.getByRole("table", { name: "Exact allocation amounts" });
  const allocationRows = await allocationTable.locator("tr").allInnerTexts();
  assert.ok(
    allocationRows.some((row) => row.includes("Reserves") && /USD\s+100\.00/.test(row)),
    "the saved paycheck allocation must show USD 100 in reserves",
  );
  assert.ok(
    allocationRows.some((row) => row.includes("Flexible") && /USD\s+900\.00/.test(row)),
    "the saved paycheck allocation must show USD 900 flexible",
  );
  await h.settleVisuals();
  await h.page.screenshot({ path: await h.outputPath(`paycheck-savings-plan-${run}.png`) });
  h.assertNoErrors();
  console.log("Paycheck savings -> named reserve -> persisted proposal and plan summary passed.");
} finally {
  await h.close();
}
