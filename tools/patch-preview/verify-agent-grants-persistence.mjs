import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { realpathSync } from "node:fs";
import { basename, relative, resolve } from "node:path";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const required = [
  "YACHT_TEST_URL",
  "YACHT_TEST_OWNER_COOKIE",
  "YACHT_TEST_ACCESS_ISSUER",
  "YACHT_TEST_OWNER_SUBJECT",
  "YACHT_TEST_FIXTURE_DIR",
];
for (const name of required)
  assert.ok(process.env[name], `Set ${name} in the private synthetic fixture.`);

const fixtureRoot = realpathSync(resolve(process.env.YACHT_TEST_FIXTURE_DIR));
assert.match(basename(fixtureRoot), /^yacht-club-auth-test\.[^/]+$/);
const databasePath = realpathSync(
  resolve(process.env.YACHT_TEST_DATABASE_PATH ?? `${fixtureRoot}/household.sqlite`),
);
assert.equal(
  relative(fixtureRoot, databasePath).startsWith(".."),
  false,
  "Fixture database must remain inside the isolated fixture.",
);

const run = crypto.randomUUID().slice(0, 8);
let grantId;
let credentialId;
const agentId = `planning-assistant-${run}`;
const issuer = process.env.YACHT_TEST_ACCESS_ISSUER;
const subject = process.env.YACHT_TEST_OWNER_SUBJECT;
const allowedUnavailable = new Set(["/api/offline/key"]);
const h = await openHarness({ gpu: false });
h.page.setDefaultTimeout(20_000);
const unexpectedResponses = [];
const unexpectedErrors = [];
h.page.on("pageerror", (error) => unexpectedErrors.push(error.message));
h.page.on("console", (message) => {
  if (message.type() !== "error") return;
  const url = message.location().url;
  if (url && new URL(url).pathname === "/api/offline/key" && message.text().includes("503")) return;
  unexpectedErrors.push(message.text());
});
h.page.on("response", (response) => {
  const path = new URL(response.url()).pathname;
  if (response.status() >= 400 && !(response.status() === 503 && allowedUnavailable.has(path)))
    unexpectedResponses.push(`${response.status()} ${path}`);
});

function inspectDatabase() {
  const db = new DatabaseSync(databasePath, { enableForeignKeyConstraints: true });
  try {
    const grant = db
      .prepare(
        `SELECT id, agent_id, household_id, issuer, subject, revoked_at
         FROM agent_grants WHERE id = ?`,
      )
      .get(grantId);
    assert.equal(grant.id, grantId);
    assert.equal(grant.agent_id, agentId);
    assert.equal(grant.issuer, issuer);
    assert.equal(grant.subject, subject);
    assert.ok(grant.revoked_at);

    const credential = db
      .prepare(
        `SELECT c.id, c.grant_id, c.token_digest, c.revoked_at
         FROM agent_credentials c WHERE c.grant_id = ? ORDER BY c.created_at DESC LIMIT 1`,
      )
      .get(grantId);
    assert.equal(credential.grant_id, grantId);
    assert.match(credential.token_digest, /^[0-9a-f]{64}$/);
    assert.ok(credential.revoked_at);
    const events = db
      .prepare(
        "SELECT action, entity_id, actor_issuer, actor_subject FROM audit_events WHERE entity_id IN (?, ?) ORDER BY action",
      )
      .all(grantId, credentialId);
    assert.deepEqual(
      events.map((event) => event.action),
      [
        "agent-credential.created",
        "agent-credential.revoked",
        "agent-grant.created",
        "agent-grant.revoked",
      ],
    );
    for (const event of events) {
      assert.equal(event.actor_issuer, issuer);
      assert.equal(event.actor_subject, subject);
    }
  } finally {
    db.close();
  }
}

try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/setup");
  const settingsDisclosure = h.page.locator("details").filter({ has: h.page.locator("summary").filter({ hasText: /^Device & access settings$/ }) });
  assert.equal(await settingsDisclosure.getAttribute("open"), null);
  await h.page.getByText("Device & access settings", { exact: true }).click();
  await h.page.getByRole("heading", { name: "Approved agents", exact: true }).waitFor();
  await h.page.getByText("No agents are approved for this household.", { exact: true }).waitFor();

  await h.page.getByRole("button", { name: "Add agent", exact: true }).click();
  await h.page.getByLabel("Agent ID", { exact: true }).fill(agentId);
  await h.page.getByLabel("Identity issuer", { exact: true }).fill(issuer);
  await h.page.getByLabel("Identity subject", { exact: true }).fill(subject);
  const created = h.page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/agent/grants") &&
      response.request().postDataJSON()?.action === "create",
  );
  await h.page.getByRole("button", { name: "Approve agent", exact: true }).click();
  const createdResponse = await created;
  assert.equal(createdResponse.status(), 200);
  grantId = (await createdResponse.json()).grant.id;
  await h.page.getByText(agentId, { exact: true }).waitFor();

  await h.page.reload();
  await h.page.getByText(agentId, { exact: true }).waitFor();
  const grantRow = h.page
    .locator("li")
    .filter({ has: h.page.getByText(agentId, { exact: true }) })
    .first();
  const issued = h.page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/agent/credentials") &&
      !response.request().postDataJSON()?.action,
  );
  await grantRow.getByRole("button", { name: "Create token", exact: true }).click();
  const issuedResponse = await issued;
  assert.equal(issuedResponse.status(), 200);
  credentialId = (await issuedResponse.json()).credentialId;
  const tokenField = h.page.getByLabel("Agent token", { exact: true });
  await tokenField.waitFor();
  const token = await tokenField.inputValue();
  assert.match(token, /^yca_[A-Za-z0-9_-]+$/);
  assert.equal(await tokenField.getAttribute("type"), "password");
  assert.equal(
    await h.page.evaluate(
      (value) =>
        JSON.stringify(localStorage).includes(value) ||
        JSON.stringify(sessionStorage).includes(value),
      token,
    ),
    false,
  );
  await h.page.getByRole("button", { name: "Done", exact: true }).click();
  await tokenField.waitFor({ state: "detached" });

  await h.page.reload();
  await h.page.getByText(agentId, { exact: true }).waitFor();
  const reloadedRow = h.page
    .locator("li")
    .filter({ has: h.page.getByText(agentId, { exact: true }) })
    .first();
  await reloadedRow.getByRole("button", { name: "Manage tokens", exact: true }).click();
  await reloadedRow.getByText(credentialId, { exact: true }).waitFor();
  const credentialRow = reloadedRow.locator("li").filter({ hasText: credentialId }).first();
  await credentialRow.getByRole("button", { name: "Revoke token", exact: true }).click();
  await credentialRow.getByRole("button", { name: "Revoke access", exact: true }).click();
  await credentialRow.getByText(/^Revoked /).waitFor();

  await reloadedRow.getByRole("button", { name: "Revoke", exact: true }).click();
  await reloadedRow.getByRole("button", { name: "Revoke access", exact: true }).click();
  await reloadedRow.getByText("Revoked", { exact: true }).waitFor();
  inspectDatabase();

  for (const colorScheme of ["light", "dark"]) {
    await h.page.emulateMedia({ colorScheme });
    for (const width of [390, 820, 1440]) {
      await h.page.setViewportSize({ width, height: 1000 });
      await h.page.evaluate(() => document.fonts.ready);
      assert.equal(
        await h.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
      );
      await h.page.screenshot({
        path: await h.outputPath(`agents-persistence-${colorScheme}-${width}.png`),
        fullPage: true,
      });
    }
  }
  assert.deepEqual(unexpectedResponses, []);
  assert.deepEqual(unexpectedErrors, []);
  console.log(
    "PASS real authenticated agent grant create/reload/token inventory revoke/grant revoke with SQLite audit persistence and responsive paired-theme captures.",
  );
} catch (error) {
  await h.page.screenshot({
    path: await h.outputPath("agents-persistence-failure.png"),
    fullPage: true,
  });
  throw error;
} finally {
  await h.close();
}
