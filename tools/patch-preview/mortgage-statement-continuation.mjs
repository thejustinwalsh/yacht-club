import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { basename } from "node:path";
import { fillCalendarDate, openDisclosure } from "./form-controls.mjs";
import { setAccessCookie } from "./browser-harness.mjs";

/** Runs only against the disposable, independently seeded synthetic household. */
export async function verifyStatementContinuation(h) {
  const directory = process.env.YACHT_TEST_FIXTURE_DIR;
  assert.ok(directory && basename(directory).startsWith("yacht-club-auth-test."));
  const db = new DatabaseSync(`${directory}/household.sqlite`, { readOnly: true });
  const household = "synthetic-household";
  const rows = () =>
    db
      .prepare(
        "SELECT mortgage_id, revision, statement_json FROM mortgage_statement_revisions WHERE household_id = ? ORDER BY mortgage_id, revision",
      )
      .all(household);
  const termsRows = () =>
    db
      .prepare(
        "SELECT mortgage_id, revision, statement_revision, terms_json FROM mortgage_terms_revisions WHERE household_id = ? ORDER BY mortgage_id, revision",
      )
      .all(household);
  const receipts = () =>
    db
      .prepare("SELECT COUNT(*) AS count FROM mortgage_statement_requests WHERE household_id = ?")
      .get(household).count;
  const planRows = () =>
    db
      .prepare(
        "SELECT setup_revision, snapshot_json FROM household_plan_snapshots WHERE household_id = ? ORDER BY setup_revision",
      )
      .all(household);
  try {
    const before = rows();
    assert.equal(before.length, 1, "Use a fresh demo fixture with one prior statement");
    const initial = JSON.parse(before[0].statement_json);
    assert.equal(initial.accountId, "demo-mortgage");
    const planBefore = planRows();
    const receiptsBefore = receipts();
    await h.visit("/mortgages");
    await h.page.getByRole("button", { name: "Add loan terms", exact: true }).click();
    await fillCalendarDate(h.page, "Effective date", "2026-09-30");
    await h.page
      .getByRole("textbox", { name: /^Source/ })
      .fill("Independent synthetic original terms");
    await h.page.getByRole("button", { name: "Save terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Save terms", exact: true })
      .waitFor({ state: "detached" });
    const termsBefore = termsRows();
    assert.equal(termsBefore.length, 1);

    await h.page.getByRole("button", { name: "Add statement", exact: true }).click();
    await h.page.getByRole("heading", { name: "Add statement", exact: true }).waitFor();
    const form = h.page
      .locator("form")
      .filter({ has: h.page.getByRole("button", { name: "Save statement", exact: true }) });
    const reference = h.page.getByLabel("Saved statement", { exact: true });
    await h.settleVisuals();
    const referenceLabel = await reference.getByRole("img").getAttribute("aria-label");
    for (const label of ["Account", "Monthly budget bill"])
      assert.ok(await form.getByRole("button", { name: new RegExp(`${label}$`) }).isDisabled());
    for (const label of [
      /^Principal(?:\s*\*)?$/,
      /Note interest rate/,
      /Principal & interest/,
      /Escrow/,
      /Mortgage insurance/,
      /Other charges/,
      /Total payment/,
      /^Source/,
    ])
      assert.equal(
        await form.getByRole("textbox", { name: label }).inputValue(),
        "",
        "New evidence must start blank",
      );
    for (const label of ["Statement date", "Next payment date"])
      for (const segment of await form
        .getByRole("group", { name: label, exact: true })
        .getByRole("spinbutton")
        .all())
        assert.equal(await segment.getAttribute("aria-valuenow"), null);
    await form.getByRole("button", { name: "Save statement", exact: true }).click();
    await form.getByRole("alert").waitFor();
    assert.deepEqual(rows(), before, "Blank entry must not create a revision");
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await h.page.reload();
    await h.page.getByRole("button", { name: "Add statement", exact: true }).click();
    await h.page.getByRole("button", { name: "Back to Mortgage", exact: true }).click();
    assert.deepEqual(rows(), before, "Back must not create a revision");
    await h.page.getByRole("button", { name: "Add statement", exact: true }).click();
    await fillObservation(form);
    assert.equal(await reference.getByRole("img").getAttribute("aria-label"), referenceLabel);

    for (const [width, height] of [
      [1440, 1000],
      [1180, 820],
      [820, 1180],
      [507, 900],
      [390, 844],
      [320, 800],
    ]) {
      for (const theme of ["dark", "light"]) {
        await h.page.setViewportSize({ width, height });
        await h.page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
        await h.page.evaluate(() => window.scrollTo(0, 0));
        await h.settleVisuals();
        assert.ok(
          await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        );
        for (const name of ["Cancel", "Save statement"]) {
          const b = await form.getByRole("button", { name, exact: true }).boundingBox();
          const f = await form.boundingBox();
          assert.ok(
            b &&
              f &&
              b.height >= 43 &&
              b.width >= 43 &&
              b.x >= f.x - 1 &&
              b.x + b.width <= f.x + f.width + 1,
          );
        }
        for (const label of ["Account", "Monthly budget bill"])
          for (const control of await form.getByLabel(label, { exact: true }).all())
            if (await control.isVisible()) assert.ok(await control.isDisabled());
        if (
          (width === 1440 && theme === "dark") ||
          (width === 820 && theme === "light") ||
          (width === 390 && theme === "light")
        )
          await h.page.screenshot({
            path: await h.outputPath(`statement-next-${width}-${theme}.png`),
            fullPage: width === 390,
          });
        console.log(`PASS: new statement ${width} ${theme}`);
      }
    }
    await h.page.setViewportSize({ width: 1440, height: 1000 });
    await h.page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
    await form.getByRole("button", { name: "Save statement", exact: true }).click();
    await form.waitFor({ state: "detached" });
    await h.page.reload();
    await openDisclosure(h.page, "Statement details");
    await h.page.getByText("Independent synthetic next statement", { exact: true }).waitFor();
    const after = rows();
    assert.equal(after.length, 2);
    assert.deepEqual(after[0], before[0], "Prior evidence is immutable");
    assert.equal(after[1].mortgage_id, before[0].mortgage_id);
    assert.equal(after[1].revision, before[0].revision + 1);
    const saved = JSON.parse(after[1].statement_json);
    assert.equal(saved.accountId, initial.accountId);
    assert.equal(saved.obligationId, initial.obligationId);
    assert.equal(saved.principal.minor, "18599963");
    assert.equal(saved.asOfOn, "2026-10-31");
    assert.equal(saved.nextPaymentOn, "2026-11-01");
    assert.equal(saved.monthlyMortgageInsurance, null);
    assert.equal(saved.monthlyOtherCharges.minor, "0");
    assert.equal(saved.totalMonthlyPayment.minor, "194000");
    assert.equal(receipts(), receiptsBefore + 1);
    assert.deepEqual(
      planRows(),
      planBefore,
      "A statement does not create another budget bill or reservation",
    );
    assert.deepEqual(
      termsRows(),
      termsBefore,
      "Terms must not silently rebase to the new evidence",
    );
    await h.page.getByRole("button", { name: "Edit loan terms", exact: true }).click();
    await h.page
      .getByRole("button", { name: "Use current statement after review", exact: true })
      .waitFor();
    assert.ok(await h.page.getByRole("button", { name: "Save terms", exact: true }).isDisabled());
    await h.page.getByRole("button", { name: "Cancel", exact: true }).click();
    await h.page.getByRole("button", { name: "Edit statement", exact: true }).click();
    assert.equal(
      await form.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).inputValue(),
      "185999.63",
    );
    await form.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).fill("12345");
    await form.getByRole("button", { name: "Cancel", exact: true }).click();
    await h.page.reload();
    assert.deepEqual(rows(), after);
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
    await h.page.reload();
    for (const name of ["Add statement", "Edit statement"])
      assert.ok(await h.page.getByRole("button", { name, exact: true }).isDisabled());
    h.assertNoErrors();
    console.log(
      "PASS: authenticated next statement Save/reload preserves mortgage links, exact evidence, prior revision, budget and pinned terms; blank/Cancel/Back/read-only paths pass.",
    );
  } finally {
    db.close();
  }
}

async function fillObservation(form) {
  await form.getByRole("textbox", { name: /^Principal(?:\s*\*)?$/ }).fill("185999.63");
  await fillCalendarDate(form, "Statement date", "2026-10-31");
  await fillCalendarDate(form, "Next payment date", "2026-11-01");
  await form.getByLabel("Note interest rate", { exact: false }).fill("6.125");
  await form.getByLabel("Principal & interest", { exact: false }).fill("1450");
  await form.getByLabel("Escrow", { exact: false }).fill("390");
  await form.getByLabel("Other charges", { exact: false }).fill("0");
  await form.getByLabel("Total payment", { exact: false }).fill("1940");
  await form.getByRole("textbox", { name: /^Source/ }).fill("Independent synthetic next statement");
}
