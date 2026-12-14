import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
const h = await openHarness({ viewport: { width: 1456, height: 900 }, colorScheme: "light" });
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  const health = await h.page.evaluate(async () => {
    const session = await (await fetch("/api/session")).json();
    if (session.householdId !== "synthetic-household") throw Error("Synthetic fixture required");
    const response = await fetch("/api/fate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        version: 1,
        operations: [
          {
            id: "health",
            kind: "query",
            name: "householdPlan",
            args: { householdId: session.householdId },
            select: [],
          },
        ],
      }),
    });
    const body = await response.json();
    if (!body.results?.[0]?.ok) throw Error("Plan query failed");
    return body.results[0].data.providerDataHealth;
  });
  assert.ok(health && Number.isInteger(health.unreviewedTransactionCount));
  assert.ok(!JSON.stringify(health).match(/credential|token|amount_minor/));
  const strip = h.page.locator('[aria-labelledby="plan-account-data-title"]');
  await strip.waitFor();
  for (const width of [1456, 820, 390]) {
    await h.page.setViewportSize({ width, height: 900 });
    await strip.scrollIntoViewIfNeeded();
    await h.settleVisuals();
    assert.ok(await strip.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
    await strip.screenshot({ path: await h.outputPath(`plan-account-data-${width}.png`) });
  }
  await h.page.reload();
  await strip.waitFor();
  await strip.getByRole("link").click();
  await h.page.waitForURL(/\/accounts#connections/);
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/plan");
  await strip.getByRole("link", { name: "View accounts", exact: true }).waitFor();
  h.assertNoErrors();
  console.log(
    "Plan account-data status: authorized live query, responsive strip, reload, account handoff and read-only action passed.",
  );
} finally {
  await h.close();
}
