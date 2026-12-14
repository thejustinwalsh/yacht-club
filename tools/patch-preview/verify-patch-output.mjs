import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

if (!process.env.YACHT_TEST_MODEL_STATE_URL)
  throw new Error("Set YACHT_TEST_MODEL_STATE_URL to the local Portless fixture /test-state URL.");
if (!process.env.YACHT_TEST_OWNER_COOKIE)
  throw new Error("Source the private synthetic browser fixture before running verification.");

const input = "Run the synthetic Patch output integrity check.";
const expectedReply = [
  "PATCH_LONG_REPLY_FIRST_MARKER\n\nFor this synthetic example, the reserve is USD 12,345.67 and the review date is October 12, 2026 (2026-10-12). This is deterministic test text, not household data.\n\n",
  ...Array.from(
    { length: 32 },
    (_, index) =>
      `Checkpoint ${String(index + 1).padStart(2, "0")}: a complete streamed answer should keep every committed sentence in order, including details that arrive after the first several thousand characters.\n\n`,
  ),
  "PATCH_LONG_REPLY_MIDDLE_MARKER\n\nThe middle marker confirms that the stream continues beyond its opening section. The remaining checkpoints are also intentionally visible to the user.\n\n",
  ...Array.from(
    { length: 24 },
    (_, index) =>
      `Final checkpoint ${String(index + 33).padStart(2, "0")}: reload should restore the same complete projected reply without exposing internal reasoning content.\n\n`,
  ),
  "PATCH_LONG_REPLY_LAST_MARKER",
].join("");
const normalizeWhitespace = (value) => value.replace(/\s+/g, " ").trim();
assert.ok(expectedReply.length > 4_000, "fixture reply must exercise the long-output boundary");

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

async function waitFor(predicate, message, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function revealReply(page) {
  const expand = page.getByRole("button", { name: "Show full reply", exact: true });
  if (await expand.count()) await expand.last().click();
  const groups = page.getByRole("group", { name: "Assistant response", exact: true });
  const response = groups.last();
  await response.getByText("PATCH_LONG_REPLY_LAST_MARKER", { exact: false }).waitFor();
  return response;
}

const h = await openHarness({ viewport: { width: 1280, height: 900 }, colorScheme: "light" });
h.page.setDefaultTimeout(30_000);
const providerRequests = [];
h.page.on("request", (request) => {
  if (/\/v1\//.test(request.url())) providerRequests.push(request.url());
});

try {
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await h.page.goto(new URL("/plan", h.url).toString());
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await h.page.evaluate(() => {
    localStorage.removeItem("yacht.patch.conversation.v1");
    localStorage.setItem("yacht-club.patch.muted", "true");
  });
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  const textbox = h.page.getByRole("textbox", { name: "Ask Patch", exact: true });
  await textbox.fill(input);
  const before = fixtureState();
  const submitted = h.page.waitForRequest(
    (request) => request.url().endsWith("/api/assistant/chat") && request.method() === "POST",
  );
  await h.page.getByRole("button", { name: "Send", exact: true }).click();
  const requestBody = (await submitted).postDataJSON();
  assert.equal(requestBody.input, input);
  assert.doesNotMatch(
    JSON.stringify(requestBody),
    /PATCH_PRIVATE_REASONING|tool_calls|sourceRevisions/,
  );

  const response = await revealReply(h.page);
  await waitFor(
    () => fixtureState().outputIntegrity?.requests > before.outputIntegrity.requests,
    "Synthetic model did not report completion of the output-integrity stream.",
  );
  const stream = fixtureState().outputIntegrity;
  assert.equal(stream.characters, expectedReply.length);
  assert.equal(stream.visibleChunks, 12);
  assert.equal(stream.reasoningChunks, 11);

  const actualReply = await response.innerText();
  assert.equal(
    normalizeWhitespace(actualReply),
    normalizeWhitespace(expectedReply),
    "rendered Patch reply must preserve all streamed text exactly, apart from DOM whitespace layout",
  );
  assert.ok(actualReply.includes("PATCH_LONG_REPLY_FIRST_MARKER"));
  assert.ok(actualReply.includes("PATCH_LONG_REPLY_MIDDLE_MARKER"));
  assert.ok(actualReply.endsWith("PATCH_LONG_REPLY_LAST_MARKER"));
  assert.ok(actualReply.includes("USD 12,345.67"));
  assert.ok(actualReply.includes("2026-10-12"));
  assert.doesNotMatch(await h.page.locator("body").innerText(), /PATCH_PRIVATE_REASONING/);

  await h.page.reload();
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  const restored = await revealReply(h.page);
  const restoredReply = await restored.innerText();
  assert.equal(
    restoredReply,
    actualReply,
    "reloaded history must retain the complete projected reply",
  );
  assert.doesNotMatch(await h.page.locator("body").innerText(), /PATCH_PRIVATE_REASONING/);
  assert.deepEqual(
    providerRequests,
    [],
    "browser must use only the app's local synthetic provider route",
  );
  h.assertNoErrors();
  console.log(
    `PASS: synthetic streamed reply retained all ${actualReply.length} visible characters and markers before/after reload; no reasoning text or browser-side provider calls.`,
  );
} finally {
  await h.close();
}
