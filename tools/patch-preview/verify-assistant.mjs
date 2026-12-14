import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const widths = [390, 820, 1440];
const harness = await openHarness({
  target: "app",
  viewport: { width: widths[0], height: 1000 },
  colorScheme: "dark",
});
const { page } = harness;
// Observe actual synthesized PCM at playback, rather than accepting a nonzero
// buffer length as proof of audible local speech. No financial text is logged.
await page.addInitScript(() => {
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    if (this.buffer) {
      const samples = this.buffer.getChannelData(0);
      let energy = 0;
      for (const value of samples) energy += value * value;
      window.__patchAudioEvidence = {
        rms: Math.sqrt(energy / samples.length),
        contextState: this.context.state,
        sampleCount: samples.length,
      };
    }
    return start.apply(this, args);
  };
});
const chatStubRequests = [];
const unhandledModelRequests = [];
page.on("request", (request) => {
  const pathname = new URL(request.url()).pathname;
  if (
    pathname.startsWith("/api/assistant/") &&
    pathname !== "/api/assistant/chat" &&
    pathname !== "/api/assistant/plan"
  )
    unhandledModelRequests.push(pathname);
});

const assistant = page.locator(".patch-assistant");
const getRect = (locator) =>
  locator.evaluate((element) => {
    const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
    return { x, y, width, height, right, bottom };
  });
const centerDistance = (first, second) =>
  Math.hypot(
    first.x + first.width / 2 - (second.x + second.width / 2),
    first.y + first.height / 2 - (second.y + second.height / 2),
  );

async function assertVisibleRecommendations(width) {
  const group = page.getByRole("group", { name: "Patch suggestions", exact: true });
  await group.waitFor();
  await page.waitForFunction(() => {
    const element = document.querySelector('.patch-assistant [aria-label="Patch suggestions"]');
    return element && element.dataset.placement !== "pending";
  });
  const suggestions = group.locator(".patch-suggestion");
  await page.waitForFunction(() => {
    const items = Array.from(document.querySelectorAll(".patch-assistant .patch-suggestion"));
    return items.length === 3 && items.every((item) => getComputedStyle(item).opacity === "1");
  });
  const count = await suggestions.count();
  assert.ok(count > 0 && count <= 3, `Expected up to three visible recommendations at ${width}px`);
  const labels = (await suggestions.allTextContents()).map((label) => label.trim());
  assert.deepEqual(
    labels,
    ["My budget", "Investment signals", "Explain my plan"],
    `Expected Budget's three ranked recommendations at ${width}px`,
  );
  for (let index = 0; index < count; index++) {
    const suggestion = suggestions.nth(index);
    await suggestion.waitFor({ state: "visible" });
    const rect = await getRect(suggestion);
    assert.ok(
      rect.x >= 0 && rect.right <= width && rect.y >= 0 && rect.bottom <= 1000,
      `Recommendation ${index + 1} is outside the viewport at ${width}px: ${JSON.stringify(rect)}`,
    );
  }
  return { group, suggestions };
}

async function assertPetInsideViewport(width) {
  const pet = page.locator(".patch-assistant .patch-launcher");
  await pet.waitFor({ state: "visible" });
  const rect = await getRect(pet);
  assert.ok(
    rect.x >= 0 && rect.right <= width && rect.y >= 0 && rect.bottom <= 1000,
    `Patch is outside the viewport at ${width}px: ${JSON.stringify(rect)}`,
  );
  return { pet, rect };
}

try {
  await setAccessCookie(page, harness.url, process.env.YACHT_TEST_OWNER_COOKIE);
  await page.route("**/api/assistant/chat", async (route) => {
    chatStubRequests.push(route.request().method());
    await route.fulfill({ status: 204, body: "" });
  });
  await harness.visit("/budget");
  await page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
  const budgetFact = await page.evaluate(async () => {
    const response = await fetch("/api/assistant/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ intent: "budget" }),
    });
    return {
      status: response.status,
      cache: response.headers.get("cache-control"),
      body: await response.json(),
    };
  });
  assert.equal(budgetFact.status, 200);
  assert.equal(budgetFact.cache, "no-store");
  assert.equal(typeof budgetFact.body.text, "string");
  assert.equal(await assistant.getAttribute("data-voice-enabled"), "true", "Voice defaults on");

  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 });
    await harness.settleVisuals();
    const drawer = page.getByRole("button", { name: "Let Patch out", exact: true });
    await drawer.click();
    const { group, suggestions } = await assertVisibleRecommendations(width);
    await harness.settleVisuals();
    if (width === 390) {
      await group.getByRole("button", { name: "More suggestions", exact: true }).click();
      const list = page.locator("#patch-more-suggestions");
      await list.waitFor({ state: "visible" });
      const bounds = await getRect(list);
      assert.ok(
        bounds.x >= 0 && bounds.right <= width && bounds.y >= 0 && bounds.bottom <= 1000,
        "Expanded recommendations must stay in frame",
      );
      assert.ok(
        (await list.getByRole("button").count()) > 3,
        "More must expose the remaining ranked suggestions",
      );
      await group.getByRole("button", { name: "Fewer suggestions", exact: true }).click();
      await assertVisibleRecommendations(width);
    }
    const { pet, rect: tuckedRect } = await assertPetInsideViewport(width);
    const handle = page.getByRole("button", { name: "Send Patch home", exact: true });
    const handleRect = await getRect(handle);
    await page.screenshot({
      path: await harness.outputPath(`patch-suggestions-${width}-dark.png`),
      fullPage: false,
    });

    if (width === 1440) {
      await group.getByRole("button", { name: "My budget", exact: true }).click();
      await page.getByText(budgetFact.body.text, { exact: true }).waitFor();
      await page.locator("#patch-conversation").waitFor();
      await harness.settleVisuals();
      const responseRect = await getRect(pet);
      assert.ok(
        centerDistance(tuckedRect, responseRect) <= 2,
        "The suggestion response must not move Patch away from its resting bounds",
      );
      await page.locator('[data-voice-phase="playing"]').waitFor({ state: "attached" });
      await page.waitForFunction(
        (element) => Number(element.dataset.audioSamples ?? 0) > 0,
        await assistant.elementHandle(),
      );
      const audio = await page.evaluate(() => window.__patchAudioEvidence);
      assert.equal(audio?.contextState, "running", "Web Audio must be running at playback");
      assert.ok(
        audio.rms > 0.001 && audio.sampleCount > 0,
        "Synthesized speech must contain non-silent PCM",
      );
      console.log("Local voice playback", audio);
      assert.deepEqual(
        chatStubRequests,
        ["POST"],
        "The suggestion should take the bounded local path",
      );
      assert.deepEqual(unhandledModelRequests, []);
      await page.getByRole("button", { name: "Stop", exact: true }).click();
      await page.waitForFunction(
        (element) => element.dataset.speaking === "false",
        await assistant.elementHandle(),
      );
      assert.deepEqual(unhandledModelRequests, []);

      await page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
      await page.locator("#patch-conversation").waitFor({ state: "detached" });
      await group.waitFor();
      await harness.settleVisuals();
      const closedRect = await getRect(pet);
      assert.ok(centerDistance(tuckedRect, closedRect) <= 2, "Closing chat moved Patch");
      await page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
      await page.locator("#patch-conversation").waitFor();
      await harness.settleVisuals();
      assert.ok(centerDistance(closedRect, await getRect(pet)) <= 2, "Opening chat moved Patch");
      assert.ok(
        Math.abs(handleRect.y - (await getRect(handle)).y) <= 2,
        "Opening chat moved the home tab",
      );
      await page.getByRole("button", { name: "Mute Patch", exact: true }).click();
      await page.waitForFunction(
        (element) => element.dataset.voiceEnabled === "false",
        await assistant.elementHandle(),
      );
      await page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
      await page.locator("#patch-conversation").waitFor({ state: "detached" });
      await group.waitFor();

      await page.reload();
      await page.getByRole("heading", { name: "Budget", exact: true }).waitFor();
      // The server cannot read device storage. Wait for hydration to restore
      // the persisted preference before asserting its value.
      await page.waitForFunction(
        () =>
          document.querySelector("[data-voice-enabled]")?.getAttribute("data-voice-enabled") ===
          "false",
      );
      assert.equal(
        await assistant.getAttribute("data-voice-enabled"),
        "false",
        "Mute preference survives reload",
      );
      await page.getByRole("button", { name: "Let Patch out", exact: true }).click();
      await assertVisibleRecommendations(width);
      await page.getByRole("button", { name: "My budget", exact: true }).click();
      await page.getByText(budgetFact.body.text, { exact: true }).waitFor();
      assert.equal(Number(await assistant.getAttribute("data-audio-samples")), 0);
      assert.equal(await assistant.getAttribute("data-speaking"), "false");
      assert.deepEqual(chatStubRequests, ["POST", "POST"]);
      assert.deepEqual(unhandledModelRequests, []);
    } else {
      // Opening and closing the empty conversation must leave Patch in place.
      await page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
      await page.locator("#patch-conversation").waitFor();
      await harness.settleVisuals();
      assert.ok(
        centerDistance(tuckedRect, await getRect(pet)) <= 2,
        `Opening chat moved Patch at ${width}px`,
      );
      assert.ok(
        Math.abs(handleRect.y - (await getRect(handle)).y) <= 2,
        `Opening chat moved the home tab at ${width}px`,
      );
      await page.getByRole("button", { name: "Close Patch assistant", exact: true }).click();
      await page.locator("#patch-conversation").waitFor({ state: "detached" });
      await group.waitFor();
      await harness.settleVisuals();
      assert.ok(
        centerDistance(tuckedRect, await getRect(pet)) <= 2,
        `Closing chat moved Patch at ${width}px`,
      );
      await assertVisibleRecommendations(width);
      await page.getByRole("button", { name: "Send Patch home", exact: true }).click();
      await page.getByRole("button", { name: "Let Patch out", exact: true }).waitFor();
    }
  }

  const gpuCharts = page.locator('[data-renderer="typegpu-slug"]');
  assert.ok(
    (await gpuCharts.count()) > 0,
    "Expected the synthetic preview's WebGPU chart renderer",
  );
  const initialDraws = await page
    .locator("[data-draw-count]")
    .evaluateAll((elements) => elements.map((element) => Number(element.dataset.drawCount)));
  assert.ok(
    initialDraws.some((count) => count > 0),
    "Expected the chart to draw before checking idle",
  );
  await page.waitForTimeout(3500);
  const settledDraws = await page
    .locator("[data-draw-count]")
    .evaluateAll((elements) => elements.map((element) => element.dataset.drawCount));
  await page.waitForTimeout(500);
  const finalDraws = await page
    .locator("[data-draw-count]")
    .evaluateAll((elements) => elements.map((element) => element.dataset.drawCount));
  assert.deepEqual(
    finalDraws,
    settledDraws,
    "Chart GPU draws should stop after interaction settles",
  );
  assert.deepEqual(chatStubRequests, ["POST", "POST"]);
  assert.deepEqual(unhandledModelRequests, []);
  harness.assertNoErrors();
  console.log(
    "PASS: Patch suggestions, pet toggle, local voice, mute persistence, and settled chart rendering.",
  );
} catch (error) {
  console.error(await page.locator("body").innerText());
  throw error;
} finally {
  await harness.close();
}
