import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const h = await openHarness({ viewport: { width: 1180, height: 820 } });
h.page.setDefaultTimeout(25000);
try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.page.route("**/api/assistant/chat", (route) => route.fulfill({ status: 204, body: "" }));
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "Mortgage freedom", exact: true }).waitFor();
  await h.page
    .getByRole("heading", {
      name: /Remaining after commitments|Available this period|Household available spending/i,
    })
    .waitFor();
  const amount = await h.page
    .getByRole("heading", {
      name: /Remaining after commitments|Available this period|Household available spending/i,
    })
    .locator("..")
    .locator("[data-animated-number] > span:not([aria-hidden])")
    .textContent();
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
  const owner = await ask({ intent: "summary" });
  assert.equal(owner.status, 200);
  assert.equal(owner.cache, "no-store");
  assert.ok(owner.body.text.replaceAll(",", "").includes(amount.replaceAll(",", "")));
  assert.equal(owner.body.source.kind, "saved-plan");
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.getByRole("textbox", { name: "Ask Patch", exact: true }).waitFor();
  const voice = h.page.locator("[data-voice-enabled]");
  assert.equal(await voice.getAttribute("data-voice-enabled"), "true", "Voice defaults on");
  // Seed the existing device preference, not a control removed from the product.
  await h.page.evaluate(() => localStorage.setItem("yacht-club.patch.muted", "true"));
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Mortgage freedom", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.getByRole("textbox", { name: "Ask Patch", exact: true }).waitFor();
  assert.equal(await voice.getAttribute("data-voice-enabled"), "false", "Mute survives reload");
  await h.page.getByRole("textbox", { name: "Ask Patch", exact: true }).fill("Explain my plan");
  await h.page.getByRole("button", { name: "Send", exact: true }).click();
  await h.page.getByText(owner.body.text, { exact: true }).waitFor();
  assert.equal(await voice.getAttribute("data-voice-enabled"), "false");
  h.assertNoErrors();
  assert.equal(
    await h.page.locator(".assistant-heading, .speech-controls, .assistant-note").count(),
    0,
  );
  await h.page.getByRole("heading", { name: "Plan", exact: true }).click();
  await h.page.locator("#patch-conversation").waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.locator("#patch-conversation").waitFor();
  await h.page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
  await h.page.locator("#patch-conversation").waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.locator("#patch-conversation").waitFor();
  await h.page.keyboard.press("Escape");
  await h.page.locator("#patch-conversation").waitFor({ state: "detached" });
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.locator("#patch-conversation").waitFor();
  await h.page.screenshot({
    path: await h.outputPath("patch-saved-plan.png"),
    fullPage: false,
  });
  const followUp = h.page.waitForRequest(
    (request) => request.url().endsWith("/api/assistant/chat") && request.method() === "POST",
  );
  await h.page
    .getByRole("textbox", { name: "Ask Patch", exact: true })
    .fill("Explain my Plan again");
  await h.page.getByRole("button", { name: "Send", exact: true }).click();
  const submitted = (await followUp).postDataJSON();
  assert.equal(submitted.input, "Explain my Plan again");
  assert.equal(typeof submitted.requestId, "string");
  // Durable conversations restore history on the server; the browser sends
  // the new input and its receipt, not an independently trusted transcript.
  assert.equal(submitted.history, undefined);
  await h.page.getByText(owner.body.text, { exact: true }).nth(1).waitFor();
  h.assertNoErrors();
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_READ_ONLY_COOKIE);
  const reader = await ask({ intent: "summary" });
  assert.equal(reader.status, 200);
  assert.equal(reader.body.text, owner.body.text);
  assert.equal((await ask({ intent: "summary", householdId: "other-household" })).status, 400);
  assert.equal((await ask({ intent: "sell" })).status, 400);
  const badOrigin = await h.page
    .context()
    .request.post(new URL("/api/assistant/plan", h.url).href, {
      headers: { Origin: "https://unrelated.invalid" },
      data: { intent: "summary" },
    });
  assert.equal(badOrigin.status(), 403);
  await h.page.context().clearCookies();
  const anonymous = await ask({ intent: "summary" });
  assert.equal(anonymous.status, 401);
  assert.equal(anonymous.body.text, undefined);
  console.log(
    "PASS: floating Patch reads exact saved-plan facts; voice defaults on, mute survives reload, and follow-up sends a request receipt; reader allowed; scope injection, unsupported intent, bad origin and anonymous access rejected.",
  );
} finally {
  await h.close();
}
