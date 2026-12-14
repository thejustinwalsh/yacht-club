import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
import { fillCalendarDate, fillEntryTimestamp, chooseSelect } from "./form-controls.mjs";

const h = await openHarness({ colorScheme: "dark" });
h.page.setDefaultTimeout(25000);
const asset = `signal-check-${crypto.randomUUID().slice(0, 8)}`;
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/investments");
  assert.equal(
    await h.page.evaluate(() =>
      fetch("/api/session")
        .then((r) => r.json())
        .then((s) => s.householdId),
    ),
    "synthetic-household",
  );
  await h.page.getByRole("button", { name: "Add lot", exact: true }).click();
  await h.page.getByLabel("Asset identifier", { exact: false }).fill(asset);
  await fillCalendarDate(h.page, "Acquired on", "2026-01-15");
  await h.page.getByLabel("Cost basis currency", { exact: false }).fill("USD");
  await h.page.getByLabel("Quantity", { exact: false }).fill("10");
  await h.page.getByLabel("Total cost basis", { exact: false }).fill("1000");
  await h.page.getByRole("button", { name: "Save lot", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save lot", exact: true })
    .waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Add observed price", exact: true }).click();
  await h.page.getByLabel("Unit price", { exact: false }).fill("200");
  await fillEntryTimestamp(h.page, new Date(Date.now() - 1000).toISOString());
  await h.page
    .getByRole("textbox", { name: "Source", exact: false })
    .fill("Synthetic signal verification");
  await h.page.getByLabel("Delayed observation").check();
  await h.page.getByRole("button", { name: "Save observed quote", exact: true }).click();
  await h.page
    .getByRole("button", { name: "Save observed quote", exact: true })
    .waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Add review condition", exact: true }).click();
  await chooseSelect(h.page, "Condition", "Price at or above");
  await h.page.getByLabel("Price threshold", { exact: false }).fill("190");
  await h.page.getByLabel("Review fraction (%)", { exact: false }).fill("25");
  const ruleForm = h.page
    .locator("form")
    .filter({ has: h.page.getByRole("group", { name: "Lot review rule" }) });
  await ruleForm.getByRole("button", { name: "Add review condition", exact: true }).click();
  await ruleForm.waitFor({ state: "detached" });
  await h.page.getByText("Review condition met", { exact: true }).waitFor();
  console.log("Saved observed price and condition through Investments");
  const ask = (body) =>
    h.page.evaluate(async (body) => {
      const response = await fetch("/api/assistant/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return {
        status: response.status,
        cache: response.headers.get("cache-control"),
        body: await response.json(),
      };
    }, body);
  const fact = await ask({ intent: "investment-signals" });
  assert.equal(fact.status, 200);
  assert.equal(fact.cache, "no-store");
  assert.equal(fact.body.source.kind, "saved-investment-signals");
  assert.ok(fact.body.source.rules.some((rule) => rule.status === "met"));
  assert.ok(fact.body.text.includes(asset));
  assert.ok(fact.body.text.includes("USD 200"));
  await h.expectRejectedRequests(async () => {
    assert.equal((await ask({ intent: "investment-signals", householdId: "other" })).status, 400);
  }, [{ status: 400, path: "/api/assistant/plan" }]);
  let hostedCalls = 0;
  h.page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/assistant/chat") hostedCalls++;
  });
  await h.page.evaluate(() => localStorage.setItem("yacht-club.patch.muted", "true"));
  await h.page.reload();
  await h.page.getByRole("article", { name: /holding decision$/ }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.getByRole("button", { name: "Investment signals", exact: true }).click();
  await h.page.getByText(fact.body.text, { exact: true }).waitFor();
  assert.equal(hostedCalls, 0, "saved signals use the bounded local reader");
  await h.page.screenshot({ path: await h.outputPath("patch-investment-signals.png") });
  await h.page.keyboard.press("Escape");
  await h.visit("/plan");
  const signals = h.page.getByRole("region", { name: "Investment signals", exact: true });
  await signals.getByRole("link").filter({ hasText: asset }).waitFor();
  const link = signals.getByRole("link").filter({ hasText: asset });
  const href = await link.getAttribute("href");
  assert.ok(href?.includes("lot=") && href.includes("rule="));
  for (const [width, height, theme] of [
    [1180, 820, "dark"],
    [820, 1180, "light"],
    [390, 844, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height });
    await h.page.emulateMedia({ colorScheme: theme });
    await signals.evaluate((el) => el.scrollIntoView({ block: "start" }));
    await h.settleVisuals();
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await h.page.screenshot({ path: await h.outputPath(`plan-investment-signals-${width}.png`) });
  }
  assert.match(await link.innerText(), /USD 190\.00/);
  await link.click();
  await h.page.getByRole("heading", { name: asset, exact: true }).waitFor();
  await h.page.getByText("Review condition met", { exact: true }).waitFor();
  assert.ok(h.page.url().includes(new URL(href, h.url).search));
  await h.page.reload();
  await h.page.getByRole("heading", { name: asset, exact: true }).waitFor();
  await h.page.getByText("Review condition met", { exact: true }).waitFor();
  console.log("Exact holding and rule survive navigation and reload");
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/plan");
  const readOnlyFact = await ask({ intent: "investment-signals" });
  assert.equal(readOnlyFact.status, 200);
  assert.equal(readOnlyFact.body.source.kind, "saved-investment-signals");
  await signals.getByRole("link").filter({ hasText: asset }).waitFor();
  await signals.getByRole("link").filter({ hasText: asset }).click();
  await h.page.getByText("Review condition met", { exact: true }).waitFor();
  assert.equal(
    await h.page.getByRole("button", { name: "Add lot", exact: true }).isDisabled(),
    true,
  );
  h.assertNoErrors();
  console.log("Read-only review works; no browser errors");
} finally {
  await h.close();
}
