import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { formatMoneyValue } from "../../packages/ui/money-input.ts";
import { openDisclosure } from "./form-controls.mjs";
const h = await openHarness({ viewport: { width: 1456, height: 853 }, colorScheme: "dark" });
h.page.setDefaultTimeout(25000);
async function book() {
  return h.page.evaluate(async () => {
    const session = await (await fetch("/api/session")).json();
    if (session.householdId !== "synthetic-household") throw Error("Synthetic household required.");
    const response = await fetch("/api/month-end-reviews", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 1,
        operations: [
          {
            id: "read",
            kind: "query",
            name: "monthEndReview",
            args: { householdId: session.householdId, month: "2026-09" },
            select: [],
          },
        ],
      }),
    });
    const body = await response.json();
    if (!body.results?.[0]?.ok) throw Error("Monthly review read failed.");
    return body.results[0].data;
  });
}
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/month-end-reviews");
  await h.page.getByLabel("Review month", { exact: true }).fill("2026-09");
  const before = await book();
  await openDisclosure(h.page, "Review or update evidence");
  console.log("Loaded monthly review editor.");
  assert.ok(before.providerEvidence, "Authorized monthly read includes provider observations.");
  assert.equal(before.providerEvidence.month, "2026-09");
  assert.equal(before.providerEvidence.closingOn, "2026-09-30");
  const imported = h.page
    .locator("summary")
    .filter({ hasText: /^Review imported balances$/ })
    .locator("..");
  await imported.locator("summary").click();
  if (before.providerEvidence.accounts.length) {
    await imported
      .getByRole("table", { name: "Imported month-end balance observations" })
      .waitFor();
    await imported.getByRole("button", { name: "Copy CSV", exact: true }).waitFor();
    await imported.getByRole("button", { name: "Export CSV", exact: true }).waitFor();
  }
  if (before.providerEvidence.candidateTotal) {
    await imported
      .getByRole("button", { name: "Use observed total for review", exact: true })
      .click();
    assert.equal(
      await h.page.getByRole("checkbox", { name: /I reconciled this month's amounts/ }).isChecked(),
      false,
    );
  } else {
    assert.equal(
      await imported
        .getByRole("button", { name: "Use observed total for review", exact: true })
        .count(),
      0,
    );
  }
  await h.page.setViewportSize({ width: 390, height: 844 });
  await imported.scrollIntoViewIfNeeded();
  await h.page.screenshot({ path: await h.outputPath("month-end-provider-evidence-390.png") });
  await h.page.setViewportSize({ width: 1456, height: 853 });
  await imported.locator("summary").click();
  assert.ok(before.context.goalPolicy?.goals.length, "Configured synthetic goals required.");
  await h.page.getByLabel(/^Closing cash at month-end/).fill("100000.00");
  await h.page.getByLabel(/^Unpaid obligations/).fill("200.00");
  await h.page.getByLabel(/^Cash already earmarked for goals/).fill("100.00");
  // Each field is filled through the rendered editor; saved evidence is read back independently.
  for (const input of await h.page.getByLabel(/Existing funded amount/).all())
    await input.fill("0.00");
  for (const input of await h.page.getByLabel(/Evidence source/).all())
    await input.fill("Synthetic reconciled September statement");
  await h.page.getByRole("checkbox", { name: /I reconciled this month's amounts/ }).check();
  const response = h.page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/month-end-reviews") &&
      r.request().postData()?.includes("monthEndReview.save"),
  );
  await h.page.getByRole("button", { name: "Save review", exact: true }).click();
  assert.equal((await response).status(), 200);
  console.log("Save returned; verifying the persisted review.");
  await h.page.waitForFunction(async (previous) => {
    const session = await (await fetch("/api/session")).json();
    const result = await (
      await fetch("/api/month-end-reviews", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          version: 1,
          operations: [
            {
              id: "read",
              kind: "query",
              name: "monthEndReview",
              args: { householdId: session.householdId, month: "2026-09" },
              select: [],
            },
          ],
        }),
      })
    ).json();
    return result.results?.[0]?.data?.record?.revision === previous + 1;
  }, before.record?.revision ?? 0);
  const after = await book();
  assert.equal(after.record.input.evidence.closingCash.minor, "10000000");
  assert.equal(after.record.input.goals[0].label, before.context.goalPolicy.goals[0].label);
  assert.equal(after.result.status, "ready");
  assert.equal(
    BigInt(after.result.surplus.minor) + BigInt(after.result.protected.total.minor),
    10000000n,
  );
  assert.equal(
    after.result.allocations.reduce((sum, a) => sum + BigInt(a.amount.minor), 0n) +
      BigInt(after.result.remainder.minor),
    BigInt(after.result.surplus.minor),
  );
  await h.page.reload();
  await h.page.getByLabel("Review month", { exact: true }).fill("2026-09");
  assert.deepEqual((await book()).record, after.record);
  await h.page.getByRole("heading", { name: "Saved proposal", exact: true }).waitFor();
  const surplusChart = h.page.locator(
    '[aria-labelledby="month-end-surplus-split"] [data-patch-protected="chart"]',
  );
  if (BigInt(after.result.surplus.minor) > 0n) {
    await surplusChart.scrollIntoViewIfNeeded();
    await h.page.waitForFunction(
      (chart) =>
        chart.dataset.renderer === "typegpu-slug" &&
        Number(chart.querySelector("canvas")?.dataset.drawCount ?? 0) > 0,
      await surplusChart.elementHandle(),
    );
    const destinations = h.page.getByRole("group", { name: "Surplus destinations" });
    assert.equal(
      await destinations.getByRole("button").count(),
      after.result.allocations.length + 1,
    );
    const destination = destinations.getByRole("button").first();
    await destination.click();
    await h.page.waitForFunction(
      (chart) => chart.dataset.selectedAllocation !== "",
      await surplusChart.elementHandle(),
    );
    assert.equal(await destination.getAttribute("aria-pressed"), "true");
    await destination.press("Escape");
    assert.equal(await destination.getAttribute("aria-pressed"), "false");
    await destination.click();
    await h.page.getByRole("button", { name: "Clear selected destination", exact: true }).click();
    assert.equal(await destination.getAttribute("aria-pressed"), "false");
  }
  assert.equal(
    await h.page.getByText(before.context.goalPolicy.goals[0].label, { exact: true }).count(),
    2,
  );
  for (const width of [1456, 820, 390]) {
    await h.page.setViewportSize({ width, height: 853 });
    await h.settleVisuals();
    assert.equal(
      await h.page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await h.page.screenshot({
      path: await h.outputPath(`month-end-review-${width}.png`),
      fullPage: true,
    });
  }
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/month-end-reviews");
  await h.page.getByLabel("Review month", { exact: true }).fill("2026-09");
  const readonly = await book();
  assert.equal(readonly.role, "read-only");
  assert.deepEqual(readonly.record, after.record);
  assert.equal(
    await h.page
      .getByRole("button", { name: "Use observed total for review", exact: true })
      .count(),
    0,
  );
  assert.equal(await h.page.getByRole("button", { name: "Save review", exact: true }).count(), 0);
  const changedMonth = h.page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/month-end-reviews") && r.request().postData()?.includes("2026-08"),
  );
  await h.page.getByLabel("Review month", { exact: true }).fill("2026-08");
  assert.equal((await changedMonth).status(), 200);
  await h.page.getByLabel("Review month", { exact: true }).fill("2026-09");
  let hostedChatRequests = 0;
  await h.page.route("**/api/assistant/chat", (route) => {
    hostedChatRequests++;
    return route.abort();
  });
  await h.page.evaluate(() => localStorage.setItem("yacht-club.patch.muted", "true"));
  await h.visit("/plan");
  const monthlySummary = h.page.locator('[aria-label="Month-end review"]');
  await monthlySummary.getByRole("link", { name: "Review", exact: true }).waitFor();
  assert.ok((await monthlySummary.innerText()).includes(formatMoneyValue(after.result.surplus)));
  assert.equal(
    await monthlySummary.getByRole("link", { name: "Review", exact: true }).getAttribute("href"),
    `/month-end-reviews?month=${after.record.month}`,
  );
  for (const width of [1456, 820, 390]) {
    await h.page.setViewportSize({ width, height: 853 });
    await monthlySummary.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    assert.equal(
      await h.page.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false,
    );
    await monthlySummary.screenshot({ path: await h.outputPath(`plan-month-end-${width}.png`) });
  }
  await monthlySummary.getByRole("link", { name: "Review", exact: true }).click();
  await h.page.getByLabel("Review month", { exact: true }).waitFor();
  assert.equal(
    await h.page.getByLabel("Review month", { exact: true }).inputValue(),
    after.record.month,
  );
  await h.visit("/plan");
  const monthlyFact = await h.page.evaluate(async () => {
    const response = await fetch("/api/assistant/plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ intent: "month-end" }),
    });
    if (!response.ok) throw Error("Saved month-end fact unavailable.");
    return response.json();
  });
  assert.equal(monthlyFact.source.kind, "saved-month-end-review");
  assert.equal(monthlyFact.source.revision, after.record.revision);
  assert.equal(monthlyFact.source.month, after.record.month);
  assert.ok(monthlyFact.text.includes(after.record.input.goals[0].label));
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page
    .getByRole("textbox", { name: "Ask Patch", exact: true })
    .fill("Explain my saved month-end review");
  await h.page.getByRole("button", { name: "Send", exact: true }).click();
  await h.page.getByText(monthlyFact.text, { exact: true }).waitFor();
  assert.equal(
    hostedChatRequests,
    0,
    "Monthly question stays on the shared deterministic fact path",
  );
  await h.page.screenshot({ path: await h.outputPath("patch-month-end-review.png") });
  h.assertNoErrors();
  console.log(
    "Monthly review UI and Patch: exact saved proposal, reload persistence, responsive layouts, read-only month switching, matching shared facts, and no hosted inference passed.",
  );
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("month-end-review-failure.png"),
    fullPage: true,
  });
  throw error;
} finally {
  await h.close();
}
