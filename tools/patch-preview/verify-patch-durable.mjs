import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const mode = process.argv[2] ?? "durable";
if (mode !== "durable" && mode !== "fallback") {
  throw new Error("Usage: verify-patch-durable.mjs <durable|fallback>");
}
if (mode === "durable" && !process.env.YACHT_TEST_MODEL_STATE_URL) {
  throw new Error("Set YACHT_TEST_MODEL_STATE_URL to the local Portless fixture /test-state URL.");
}

const h = await openHarness({ viewport: { width: 1280, height: 900 } });
h.page.setDefaultTimeout(30_000);
const browserRequests = [];
h.page.on("request", (request) =>
  browserRequests.push({ url: request.url(), body: request.postData() ?? "" }),
);

function fixtureState() {
  const raw = execFileSync(
    "curl",
    [
      "--silent",
      "--show-error",
      "--fail",
      "--max-time",
      "5",
      process.env.YACHT_TEST_MODEL_STATE_URL,
    ],
    { encoding: "utf8" },
  );
  return JSON.parse(raw);
}

async function waitForFixture(predicate, message, timeoutMs = 8_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const state = fixtureState();
    if (predicate(state)) return state;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function openSavedPlanChat() {
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  await h.page.getByRole("textbox", { name: "Ask Patch", exact: true }).waitFor();
}

try {
  await h.page.addInitScript(() => localStorage.setItem("yacht-club.patch.muted", "true"));
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await h.page.evaluate(() => localStorage.removeItem("yacht.patch.conversation.v1"));
  const baseline = mode === "durable" ? fixtureState() : undefined;

  if (mode === "fallback") {
    await openSavedPlanChat();
    await h.page
      .getByRole("textbox", { name: "Ask Patch", exact: true })
      .fill("Explain my saved plan");
    await h.page.getByRole("button", { name: "Send", exact: true }).click();
    await h.page
      .getByText(/saved plan|remaining after commitments/i)
      .last()
      .waitFor();
    assert.ok(browserRequests.some(({ url }) => url.endsWith("/api/assistant/chat")));
    assert.ok(
      browserRequests.some(({ url }) => url.endsWith("/api/assistant/plan")),
      "no-config fallback uses bounded plan facts",
    );
    assert.ok(
      !browserRequests.some(({ url }) => /\/v1\/chat\/completions/.test(url)),
      "model calls stay server-side",
    );
    h.assertNoErrors();
    console.log(
      "PASS: without model configuration, Patch falls back to the bounded saved-plan answer and makes no model request.",
    );
  } else {
    await openSavedPlanChat();
    const answer = "Synthetic Patch read the authorized saved-plan context.";
    const textbox = h.page.getByRole("textbox", { name: "Ask Patch", exact: true });
    await textbox.fill("Explain my saved plan");
    const firstSubmit = h.page.waitForRequest(
      (request) => request.url().endsWith("/api/assistant/chat") && request.method() === "POST",
    );
    await h.page.getByRole("button", { name: "Send", exact: true }).click();
    const firstRequest = (await firstSubmit).postDataJSON();
    assert.equal(firstRequest.input, "Explain my saved plan");
    assert.equal(typeof firstRequest.requestId, "string");
    assert.equal(firstRequest.conversationId, undefined);
    await h.page.getByText(answer, { exact: true }).waitFor();
    const conversationId = await h.page.evaluate(() =>
      localStorage.getItem("yacht.patch.conversation.v1"),
    );
    assert.match(conversationId ?? "", /^[1-9]\d{0,15}$/);

    const firstState = fixtureState();
    assert.equal(
      firstState.toolCalls,
      baseline.toolCalls + 1,
      "the shared read_saved_plan tool was called once",
    );
    assert.equal(firstState.completedAnswers, baseline.completedAnswers + 1);

    // Reload exercises authenticated history restoration through the real route.
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
    await openSavedPlanChat();
    await h.page.getByText("Explain my saved plan", { exact: true }).waitFor();
    await h.page.getByText(answer, { exact: true }).waitFor();
    assert.equal(
      await h.page.evaluate(() => localStorage.getItem("yacht.patch.conversation.v1")),
      conversationId,
    );

    const secondSubmit = h.page.waitForRequest(
      (request) => request.url().endsWith("/api/assistant/chat") && request.method() === "POST",
    );
    await textbox.fill("Explain my saved plan again");
    await h.page.getByRole("button", { name: "Send", exact: true }).click();
    const followup = (await secondSubmit).postDataJSON();
    assert.equal(
      followup.conversationId,
      conversationId,
      "follow-up resumes the same durable conversation",
    );
    assert.equal(followup.input, "Explain my saved plan again");
    await h.page.getByText(answer, { exact: true }).last().waitFor();

    await textbox.fill("Tell me a slow story");
    await h.page.getByRole("button", { name: "Send", exact: true }).click();
    await waitForFixture(
      (state) => state.completedAnswers >= firstState.completedAnswers + 2,
      "Synthetic slow response did not reach its stream.",
    );
    await h.page.getByRole("button", { name: "Stop", exact: true }).click();
    const stopDeadline = Date.now() + 8_000;
    let cancelled = 0;
    while (Date.now() < stopDeadline) {
      cancelled = fixtureState().cancelledGenerations;
      if (cancelled > baseline.cancelledGenerations) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(
      cancelled > baseline.cancelledGenerations,
      "Stop cancels the synthetic upstream stream",
    );

    await h.page.waitForTimeout(250);
    await h.page.reload();
    await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
    await openSavedPlanChat();
    await h.page.getByText("Tell me a slow story", { exact: true }).waitFor();
    await h.page.getByText("This reply was stopped before it finished.", { exact: true }).waitFor();

    assert.ok(
      !browserRequests.some(({ url }) => /\/v1\/chat\/completions/.test(url)),
      "model endpoint is never exposed to the browser",
    );
    assert.ok(
      browserRequests.every(({ body }) => !/synthetic-patch-[a-f0-9]{32,}/i.test(body)),
      "provider key never enters browser requests",
    );
    const visible = await h.page.locator("body").innerText();
    assert.doesNotMatch(visible, /synthetic-patch-[a-f0-9]{32,}/i);
    h.assertNoErrors();
    await h.page.screenshot({
      path: await h.outputPath("patch-durable-transcript.png"),
      fullPage: false,
    });
    console.log(
      "PASS: synthetic inference used the authenticated durable route, authorized plan tool, restored conversation history, resumed by conversation ID, kept model credentials server-side, stopped upstream generation, and restored the stop as visibly incomplete.",
    );
  }
} finally {
  await h.close();
}
