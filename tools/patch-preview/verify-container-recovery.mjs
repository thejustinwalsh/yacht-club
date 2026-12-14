import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

// Run after the shared mortgage journey, then again after recreation/restore.
// This checks recovery and production boundaries; it does not repeat editor tests.
const marker = process.env.YACHT_TEST_PERSISTED_TEXT;
assert.ok(marker, "Supply the unique synthetic statement source created by the browser journey.");
const h = await openHarness({ colorScheme: "light", viewport: { width: 820, height: 1000 } });
try {
  assert.equal((await h.page.request.get(`${h.url}/api/session`)).status(), 401);
  assert.equal((await h.page.request.get(`${h.url}/__local/sign-in`)).status(), 404);
  for (const [cookie, role] of [
    [process.env.YACHT_TEST_OWNER_COOKIE, "owner"],
    [process.env.YACHT_TEST_READ_ONLY_COOKIE, "read-only"],
  ]) {
    await setAccessCookie(h.page, h.url, cookie);
    assert.equal((await (await h.page.request.get(`${h.url}/api/session`)).json()).role, role);
    await h.visit("/mortgages");
    const card = h.page.locator("article").filter({ hasText: marker });
    await card.getByText(marker, { exact: true }).waitFor();
    await card.getByText("Balance differs from schedule", { exact: true }).waitFor();
    await card.getByText("−USD 100.00", { exact: true }).waitFor();
    assert.equal(await card.getByRole("button", { name: "Edit statement", exact: true }).isDisabled(), role === "read-only");
    assert.ok(await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.match(await h.page.locator("body").evaluate(el => getComputedStyle(el).fontFamily), /Inter/);
    assert.equal(await h.page.locator('script[src*="stylex:runtime"]').count(), 0);
  }
  await h.page.locator("article").filter({ hasText: marker }).screenshot({ path: await h.outputPath("container-recovery-tablet.png"), animations: "disabled" });
  h.assertNoErrors();
  console.log("Production recovery: authenticated persisted record, owner/reader controls, StyleX, dev-login denial and anonymous denial passed.");
} finally { await h.close(); }
