import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const h = await openHarness({
  viewport: { width: 390, height: 844 },
  gpu: true,
});
h.page.setDefaultTimeout(20_000);
const syntheticToken = "synthetic-setup-token-never-sent-to-provider";
const connected = {
  connectionId: "synthetic-simplefin-1",
  provider: "simplefin",
  state: "connected",
  updatedAt: "2026-09-30T12:00:00.000Z",
  sync: {
    state: "complete",
    lastAttemptAt: "2026-09-30T11:59:00.000Z",
    lastSuccessfulAt: "2026-09-30T12:00:00.000Z",
    sourceDataThroughAt: "2026-09-30T11:58:00.000Z",
  },
};
let mode = "success";
let connectionRead = "ok";
let linkingReady = true;
let linkingReason;
let connections = [];
let expectedHouseholdId;
let postBodies = [];
let postCount = 0;
let listCount = 0;
let disconnectCount = 0;
let releaseClaim;
let claimStarted;

const json = (body, status = 200) => ({
  status,
  contentType: "application/json",
  body: JSON.stringify(body),
});

try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/accounts#connections");
  await h.page.reload();

  // Prove the authenticated route works against the running product before
  // replacing it with synthetic responses. The fixture starts with no links.
  const empty = await h.page.evaluate(async () => {
    const response = await fetch("/api/connections/simplefin", {
      cache: "no-store",
    });
    return { status: response.status, body: await response.json() };
  });
  assert.equal(empty.status, 200);
  assert.ok(Array.isArray(empty.body.connections));
  assert.doesNotMatch(JSON.stringify(empty.body), /token|credential/i);
  expectedHouseholdId = empty.body.householdId;
  assert.equal(typeof empty.body.linking?.ready, "boolean");
  assert.equal(empty.body.linking?.reason, "synthetic-environment");
  assert.equal(empty.body.linking.ready, false);
  const blocked = await h.page.evaluate(async (setupToken) => {
    const response = await fetch("/api/connections/simplefin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ setupToken }),
    });
    return { status: response.status, body: await response.json() };
  }, syntheticToken);
  assert.equal(blocked.status, 503);
  assert.match(blocked.body.error, /synthetic test environment/);
  await h.page.getByText(/This is a synthetic test household/).waitFor();
  await h.page.locator("#connections").screenshot({
    path: await h.outputPath("account-connections-synthetic-boundary.png"),
  });

  await h.page.route("**/api/connections/simplefin/accounts?*", async (route) => {
    const complete = connections[0]?.sync?.state === "complete";
    await route.fulfill(
      json({
        householdId: expectedHouseholdId,
        localConnectionId: connected.connectionId,
        connectionState: "connected",
        latestSnapshotId: complete ? "synthetic-snapshot" : null,
        latestObservedAt: complete ? connected.updatedAt : null,
        sync: { state: complete ? "complete" : "none", completedThroughSec: null },
        errors: [],
        accounts: complete
          ? [
              {
                providerConnectionId: "synthetic-bank",
                providerAccountId: "synthetic-checking",
                name: "Synthetic synced checking",
                currency: "USD",
                balance: "100.00",
                balanceDate: 1790769600,
                snapshotId: "synthetic-snapshot",
                observedAt: connected.updatedAt,
                mapping: null,
              },
            ]
          : [],
      }),
    );
  });

  await h.page.route("**/api/connections/simplefin", async (route) => {
    if (route.request().method() === "GET") {
      listCount += 1;
      if (connectionRead === "401" || connectionRead === "403") {
        await route.fulfill(json({ error: "access denied" }, Number(connectionRead)));
        return;
      }
      await route.fulfill(
        json({
          householdId:
            connectionRead === "mismatch" ? "foreign-synthetic-household" : expectedHouseholdId,
          connections,
          linking: { ready: linkingReady, reason: linkingReason },
        }),
      );
      return;
    }
    if (route.request().method() === "POST") {
      postCount += 1;
      const body = route.request().postDataJSON();
      postBodies.push(body);
      if (mode === "success") connections = [connected];
      claimStarted?.();
      await new Promise((resolve) => {
        releaseClaim = resolve;
      });
      await route.fulfill(
        mode === "uncertain" ? json({ error: "uncertain" }, 502) : json(connected, 201),
      );
      return;
    }
    await route.continue();
  });
  await h.page.route("**/api/connections/simplefin/disconnect", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    disconnectCount += 1;
    const body = route.request().postDataJSON();
    assert.deepEqual(body, { connectionId: connected.connectionId });
    connections = [];
    await route.fulfill(
      json({
        ...connected,
        state: "disconnected",
        disconnectedAt: "2026-09-30T12:01:00.000Z",
      }),
    );
  });

  linkingReady = false;
  linkingReason = "synthetic-environment";
  await h.visit("/accounts#connections");
  await h.page.reload();
  await h.page.getByText(/This is a synthetic test household/).waitFor();
  assert.equal(await h.page.getByLabel(/SimpleFIN setup token/).count(), 0);
  assert.equal(postCount, 0);
  linkingReason = undefined;
  await h.visit("/accounts#connections");
  await h.page.reload();
  await h.page.getByText(/Account linking needs secure storage/).waitFor();
  assert.equal(
    await h.page
      .getByRole("button", { name: "Link a SimpleFIN connection", exact: true })
      .isDisabled(),
    true,
  );
  assert.equal(await h.page.getByLabel(/SimpleFIN setup token/).count(), 0);
  assert.equal(postCount, 0);
  linkingReady = true;
  await h.page.getByRole("button", { name: "Check connection readiness", exact: true }).click();
  await h.page.getByRole("heading", { name: "Accounts", exact: true }).waitFor();
  await h.page.waitForFunction(() => document.readyState === "complete");
  const listDeadline = Date.now() + 5_000;
  while (listCount < 1 && Date.now() < listDeadline) await h.page.waitForTimeout(50);
  assert.equal(listCount >= 1, true, "connection list should settle before interaction");
  await h.page.getByRole("button", { name: "Link a SimpleFIN connection", exact: true }).click();
  await h.page.waitForTimeout(250);
  const tokenInput = h.page.getByLabel(/SimpleFIN setup token/);
  try {
    await tokenInput.waitFor();
  } catch (error) {
    console.error(
      "Connection form did not open:",
      (await h.page.locator("body").innerText()).slice(0, 1200),
    );
    throw error;
  }
  const bridgeLink = h.page.getByRole("link", { name: "SimpleFIN Bridge", exact: true });
  const setupTokenLink = h.page.getByRole("link", {
    name: "create a setup token",
    exact: true,
  });
  assert.equal(await bridgeLink.getAttribute("href"), "https://bridge.simplefin.org/");
  assert.equal(
    await setupTokenLink.getAttribute("href"),
    "https://bridge.simplefin.org/simplefin/create",
  );
  assert.equal(await bridgeLink.getAttribute("target"), "_blank");
  assert.equal(await setupTokenLink.getAttribute("target"), "_blank");
  await h.page.getByText(/Both links open in a new tab/).waitFor();
  await h.page.locator("#connections").screenshot({
    path: await h.outputPath("account-connections-linking-390.png"),
  });
  await tokenInput.fill(syntheticToken);
  const submit = h.page.getByRole("button", {
    name: "Link connection",
    exact: true,
  });
  let started = new Promise((resolve) => {
    claimStarted = resolve;
  });
  await submit.click();
  await started;
  assert.equal(await tokenInput.inputValue(), "", "setup token clears before the claim resolves");
  releaseClaim();
  await h.page.getByText("Connected", { exact: true }).waitFor();
  assert.deepEqual(postBodies[0], { setupToken: syntheticToken });

  connections = [{ ...connected, sync: { state: "queued" } }];
  await h.page.goto(`${h.url}/accounts#connections`);
  await h.page.reload();
  await h.page.getByText("Queued", { exact: true }).waitFor();
  await h.page.getByText("Synthetic synced checking", { exact: true }).waitFor({ state: "hidden" });
  const postsBeforeStatusRefresh = postCount;
  connections = [{ ...connected, sync: { state: "running" } }];
  await h.page.getByText("Syncing", { exact: true }).waitFor();
  connections = [connected];
  await h.page.getByText("Sync complete", { exact: true }).waitFor();
  await h.page.getByText("Synthetic synced checking", { exact: true }).waitFor();
  assert.equal(
    postCount,
    postsBeforeStatusRefresh,
    "metadata polling must not trigger a provider claim",
  );
  assert.deepEqual(
    await h.page.evaluate(() => ({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      hash: location.hash,
    })),
    { width: 390, scrollWidth: 390, hash: "#connections" },
  );
  await h.page.screenshot({
    path: await h.outputPath("account-connections-status-390.png"),
    fullPage: true,
    animations: "disabled",
  });
  await h.page.setViewportSize({ width: 834, height: 1194 });
  await h.page.goto(`${h.url}/accounts#connections`);
  await h.page.getByText("Sync complete", { exact: true }).waitFor();
  assert.deepEqual(
    await h.page.evaluate(() => ({
      width: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    })),
    { width: 834, scrollWidth: 834 },
  );
  await h.page.screenshot({
    path: await h.outputPath("account-connections-status-ipad.png"),
    fullPage: true,
    animations: "disabled",
  });
  await h.page.setViewportSize({ width: 390, height: 844 });

  await h.page.getByRole("button", { name: "Disconnect local access", exact: true }).click();
  await h.page.getByText("Connected", { exact: true }).waitFor({ state: "detached" });
  assert.equal(disconnectCount, 1);

  mode = "uncertain";
  postCount = 0;
  postBodies = [];
  listCount = 0;
  await h.page.getByRole("button", { name: "Link a SimpleFIN connection", exact: true }).click();
  await tokenInput.fill(syntheticToken);
  const uncertainSubmit = h.page.getByRole("button", {
    name: "Link connection",
    exact: true,
  });
  started = new Promise((resolve) => {
    claimStarted = resolve;
  });
  await uncertainSubmit.click();
  await started;
  assert.equal(await tokenInput.inputValue(), "", "uncertain claim also clears before response");
  releaseClaim();
  await h.page
    .getByText("The connection status is uncertain. Check the list before trying again.", {
      exact: true,
    })
    .waitFor();
  assert.equal(postCount, 1, "uncertain claim must not auto-retry");
  assert.equal(listCount, 1, "uncertain claim checks status once");

  for (const denied of ["401", "403", "mismatch"]) {
    connectionRead = "ok";
    connections = [{ ...connected, sync: { state: "queued" } }];
    // A real 401 may clear the session. Each denial case starts independently.
    await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
    await h.visit("/accounts#connections");
    await h.page.reload();
    await h.page.getByText("Queued", { exact: true }).waitFor();
    await h.page.getByRole("button", { name: "Link a SimpleFIN connection", exact: true }).click();
    await tokenInput.fill(syntheticToken);
    connectionRead = denied;
    await tokenInput.waitFor({ state: "hidden" });
    await h.page.getByText(/connected account access still needs review/).waitFor();
    assert.equal(await h.page.getByText("Queued", { exact: true }).count(), 0);
    const readsAfterDenial = listCount;
    await h.page.waitForTimeout(5500);
    assert.equal(
      listCount,
      readsAfterDenial,
      "authorization loss must not trigger a remount/poll loop",
    );
    assert.equal(await tokenInput.count(), 0);
    if (denied === "mismatch")
      await h.page.screenshot({
        path: await h.outputPath("account-connections-access-cleared.png"),
      });
  }
  connectionRead = "ok";

  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  await h.visit("/accounts#connections");
  await h.page.reload();
  assert.equal(await h.page.getByLabel(/SimpleFIN setup token/).count(), 0);
  assert.equal(
    await h.page.getByRole("button", { name: "Link connection", exact: true }).count(),
    0,
  );
  assert.equal(
    await h.page.getByRole("button", { name: "Disconnect local access", exact: true }).count(),
    0,
  );
  assert.ok(await h.page.evaluate(() => innerWidth <= 390));
  await h.page.screenshot({
    path: await h.outputPath("account-connections-readonly-390.png"),
    fullPage: true,
    animations: "disabled",
  });
  // The uncertain claim deliberately returns one 502 and the synthetic boundary returns 503; all other console/page errors fail.
  const unexpected = h.errors.filter(
    (error) =>
      !/^console: Failed to load resource: the server responded with a status of (401|403|502|503)/.test(
        error,
      ),
  );
  assert.deepEqual(unexpected, []);
  console.log(
    "Account connection UI: authenticated GET, synthetic claim/disconnect, token clearing, uncertain no-retry/status refresh, queued/complete status badges, deep-link and phone/iPad overflow checks passed.",
  );
} finally {
  await h.close();
}
