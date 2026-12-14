import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { openHarness } from "./browser-harness.mjs";
const h = await openHarness({ gpu: true, viewport: { width: 1456, height: 1000 } });
let memberContext;
async function virtual(page) {
  const cdp = await page.context().newCDPSession(page);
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
}
try {
  await virtual(h.page);
  await h.visit("/sign-in?returnTo=%2Fspending");
  await h.page
    .locator("#local-bootstrap-code")
    .fill((await readFile(process.env.YACHT_TEST_ENROLLMENT_CODE_FILE, "utf8")).trim());
  await h.page.getByRole("button", { name: "Continue setup", exact: true }).click();
  await h.page.getByRole("button", { name: "Create first passkey", exact: true }).click();
  await h.page.waitForURL("**/spending");
  await h.page.getByRole("heading", { name: "Spending", exact: true }).waitFor();
  const before = await h.page.evaluate(async () => await (await fetch("/api/spending")).json());
  assert.equal(before.summary.purchaseMinor, "17825");
  assert.equal(before.recentCharges.length, 3);
  const row = h.page.getByRole("row").filter({ hasText: "Neighborhood Grocer" });
  await row.getByRole("button", { name: /Category/ }).click();
  await h.page.getByRole("option", { name: "Groceries", exact: true }).click();
  await row.getByLabel("Remember category for this merchant").check();
  await row.getByRole("button", { name: "Save category", exact: true }).click();
  await h.page.getByText("Neighborhood Grocer: Groceries saved.", { exact: true }).waitFor();
  await h.page.reload();
  const after = await h.page.evaluate(async () => await (await fetch("/api/spending")).json());
  assert.equal(
    after.recentCharges.find((charge) => charge.description === "Neighborhood Grocer").categoryId,
    "food",
  );
  assert.equal(after.summary.purchaseMinor, "17825");
  assert.equal(after.classification.enabled, false);
  for (const [width, theme] of [
    [1456, "dark"],
    [820, "light"],
    [390, "dark"],
  ]) {
    await h.page.setViewportSize({ width, height: 1000 });
    await h.page.emulateMedia({ colorScheme: theme });
    await h.page.waitForTimeout(200);
    assert.ok(
      await h.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    );
    await h.page.screenshot({
      path: await h.outputPath(`shared-spending-${width}-${theme}.png`),
      fullPage: true,
    });
  }
  await h.page.setViewportSize({ width: 1456, height: 1000 });
  await h.visit("/setup");
  await h.page.getByText("Device & access settings", { exact: true }).click();
  await h.page.getByRole("button", { name: "Create invitation", exact: true }).click();
  const link = await h.page
    .locator("p")
    .filter({ hasText: h.url + "/join#invite=" })
    .textContent();
  assert.ok(link?.includes("#invite="));
  assert.equal(new URL(link).search, "");
  memberContext = await h.page
    .context()
    .browser()
    .newContext({ viewport: { width: 820, height: 1000 }, ignoreHTTPSErrors: true });
  const member = await memberContext.newPage();
  await virtual(member);
  const leaked = [];
  member.on("request", (request) => {
    if (request.url().includes("invite=") && !request.url().includes("#"))
      leaked.push(request.url());
  });
  await member.goto(link);
  await member.getByRole("button", { name: "Create a passkey and join", exact: true }).click();
  await member.waitForURL("**/plan");
  const session = await member.evaluate(async () => await (await fetch("/api/session")).json());
  assert.equal(session.role, "read-only");
  await member.goto(h.url + "/spending");
  await member.getByRole("heading", { name: "Spending", exact: true }).waitFor();
  assert.equal(await member.getByRole("button", { name: "Save category", exact: true }).count(), 0);
  const denied = await member.evaluate(async () => {
    const view = await (await fetch("/api/spending")).json();
    const charge = view.recentCharges[0];
    return (
      await fetch("/api/spending", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "assign",
          sourceId: charge.id,
          sourceRevision: 1,
          expectedRevision: charge.assignmentRevision,
          categoryId: "food",
          learnMerchantRule: false,
          requestId: "reader-denied",
        }),
      })
    ).status;
  });
  assert.equal(denied, 403);
  assert.deepEqual(leaked, [], "invitation capability never enters a request URL");
  await h.page.reload();
  await h.page.getByText("Device & access settings", { exact: true }).click();
  const list = await h.page.evaluate(
    async () =>
      await (
        await fetch("/api/household-sharing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "list" }),
        })
      ).json(),
  );
  const newMember = list.members.find(
    (item) =>
      item.identity.subject !== "synthetic-owner" &&
      item.identity.subject !== process.env.YACHT_TEST_READ_ONLY_SUBJECT,
  );
  assert.ok(newMember);
  await h.page.getByLabel("Access for " + newMember.identity.subject).selectOption("editor");
  await h.page.getByText("Member access updated.", { exact: true }).waitFor();
  await member.reload();
  const upgraded = await member.evaluate(async () => await (await fetch("/api/session")).json());
  assert.equal(upgraded.role, "editor");
  await member.goto(h.url + "/sign-in");
  await member.evaluate(
    async () =>
      await fetch("/__local/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      }),
  );
  await member.reload();
  await member.getByRole("button", { name: "Sign in with passkey", exact: true }).click();
  await member.waitForURL("**/plan");
  assert.equal(
    (await member.evaluate(async () => await (await fetch("/api/session")).json())).role,
    "editor",
  );
  h.assertNoErrors();
  console.log(
    "PASS: separate invited passkey identity, role change, denied writes, spending persistence, merchant learning, responsive layouts and no URL token leakage.",
  );
} finally {
  await memberContext?.close();
  await h.close();
}
