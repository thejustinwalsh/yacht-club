import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openHarness } from "./browser-harness.mjs";
const h = await openHarness({ gpu: false, viewport: { width: 820, height: 1000 } });
const createButton = () => h.page.getByRole("button", { name: /^Create (first )?passkey$/ });
async function prepareEnrollment() {
  await h.page
    .getByRole("button", {
      name: /^(Continue setup|Create (first )?passkey|Sign in with passkey)$/,
    })
    .waitFor();
  const codeField = h.page.locator("#local-bootstrap-code");
  if (await codeField.isVisible()) {
    const path = process.env.YACHT_TEST_ENROLLMENT_CODE_FILE;
    assert.ok(path, "Source the synthetic browser.env containing the enrollment code path.");
    await codeField.fill((await readFile(path, "utf8")).trim());
    await h.page.getByRole("button", { name: "Continue setup", exact: true }).click();
  }
  await createButton().waitFor();
}
try {
  const cdp = await h.page.context().newCDPSession(h.page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await h.visit("/sign-in?returnTo=%2Finvestments");
  // Pending and rejected ceremonies must not resize/recenter the sign-in card.
  for (const width of [320, 390, 820]) {
    await h.page.setViewportSize({ width, height: 1000 });
    await h.visit("/sign-in?returnTo=%2Finvestments");
    await prepareEnrollment();
    const button = createButton();
    await h.page.waitForFunction(() => !document.querySelector("button")?.disabled);
    const bounds = () => h.page.locator("main section").boundingBox();
    const before = await bounds();
    await h.page.route("**/__local/auth/register/options", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.fulfill({ status: 200, contentType: "application/json", body: "null" });
    });
    await button.click();
    assert.deepEqual(await bounds(), before, "Pending sign-in should keep its bounds");
    await h.page.getByRole("alert").waitFor();
    assert.deepEqual(await bounds(), before, "Rejected sign-in should keep its bounds");
    await h.page.unroute("**/__local/auth/register/options");
  }
  await h.visit("/sign-in?returnTo=%2Finvestments");
  await prepareEnrollment();
  await createButton().click();
  await h.page.waitForURL("**/investments");
  assert.equal(await h.page.evaluate(async () => (await fetch("/api/session")).status), 200);
  const cookie = (await h.page.context().cookies()).find((c) => c.name === "CF_Authorization");
  assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === "Strict");
  await h.visit("/sign-in");
  const logout = await h.page.evaluate(
    async () =>
      (
        await fetch("/__local/auth/logout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        })
      ).status,
  );
  assert.equal(logout, 200);
  assert.ok(!(await h.page.context().cookies()).some((c) => c.name === "CF_Authorization"));
  const extraRegistration = await h.page.request.post(h.url + "/__local/auth/register/options", {
    headers: { Origin: h.url },
    data: {},
  });
  assert.equal(extraRegistration.status(), 400, "Signed-out users cannot add another passkey");
  const crossOrigin = await h.page.request.post(h.url + "/__local/auth/authenticate/options", {
    headers: { Origin: "https://unrelated.invalid" },
    data: {},
  });
  assert.equal(crossOrigin.status(), 403);
  await h.visit("/sign-in?returnTo=%2Finvestments");
  await h.page.getByRole("button", { name: "Sign in with passkey", exact: true }).click();
  await h.page.waitForURL("**/investments");
  assert.equal(await h.page.evaluate(async () => (await fetch("/api/session")).status), 200);
  // Expire the real local session while the page remains open. Returning from
  // another app must route to sign-in and retain query/hash through WebAuthn.
  await h.visit("/accounts?view=recent#connections");
  await h.page.waitForLoadState("networkidle");
  await h.expectRejectedRequests(async () => {
    await h.page.evaluate(async () => {
      await fetch("/__local/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      window.dispatchEvent(new Event("focus"));
    });
    await h.page.waitForURL("**/sign-in?**");
  }, [{ path: "/api/session", status: 401 }]);
  assert.equal(
    new URL(h.page.url()).searchParams.get("returnTo"),
    "/accounts?view=recent#connections",
  );
  await h.page.getByRole("button", { name: "Sign in with passkey", exact: true }).click();
  await h.page.waitForURL("**/accounts?view=recent#connections");
  assert.equal(await h.page.evaluate(async () => (await fetch("/api/session")).status), 200);
  await h.visit("/sign-in");
  await h.page.getByRole("button", { name: "Sign in with passkey", exact: true }).waitFor();
  await h.page.waitForFunction(() => !document.querySelector("button")?.disabled);
  await h.page.screenshot({ path: await h.outputPath("passkey-sign-in-tablet.png") });
  h.assertNoErrors();
  console.log(
    "PASS: real WebAuthn registration and authentication, secure session, logout and return destination with isolated virtual authenticator.",
  );
} finally {
  await h.close();
}
