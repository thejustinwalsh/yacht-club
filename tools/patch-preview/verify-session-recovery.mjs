import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const h = await openHarness({gpu: true});
try {
  await h.page.context().clearCookies();
  await h.visit("/investments");
  await h.page.getByRole("button", {name: "Sign in", exact: true}).click();
  await h.page.waitForURL("**/sign-in?returnTo=*");
  assert.equal(new URL(h.page.url()).searchParams.get("returnTo"), "/investments");
  // WebAuthn itself is exercised once in verify-passkeys; this checks route recovery.
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  assert.equal((await h.page.request.get(`${h.url}/api/session`)).status(), 200);
  await h.page.getByRole("link", {name: "Investments", exact: true}).click();
  await h.page.getByRole("button", {name: "Add lot", exact: true}).waitFor({state: "visible"});
  assert.equal(await h.page.getByRole("button", {name: "Sign in", exact: true}).count(), 0);
  await h.page.screenshot({path: await h.outputPath("session-recovery-investments.png")});
  assert.deepEqual(h.errors.filter(error => !error.includes("401")), []);
  console.log("Signed-out Investments -> passkey route with returnTo -> restored fixture session -> Investments verified.");
} finally { await h.close(); }
