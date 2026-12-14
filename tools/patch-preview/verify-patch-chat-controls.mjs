import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";
const h = await openHarness({
  colorScheme: "dark",
  viewport: { width: Number(process.env.YACHT_TEST_WIDTH ?? 1180), height: 820 },
});
try {
  h.page.setDefaultTimeout(25000);
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  // Test-only silent PCM exercises Web Audio transport, never substitutes the product voice.
  await h.page.addInitScript(() => {
    localStorage.setItem("yacht-club.patch.muted", "false");
    window.__speechRequests = [];
    window.__audioContexts = [];
    window.__sourceStarts = 0;
    const AC = window.AudioContext;
    window.AudioContext = class extends AC {
      constructor(...args) {
        super(...args);
        window.__audioContexts.push(this);
      }
      createBufferSource() {
        const s = super.createBufferSource();
        const start = s.start.bind(s);
        s.start = (...a) => {
          window.__sourceStarts++;
          return start(...a);
        };
        return s;
      }
    };
    const Original = window.Worker;
    window.Worker = class extends EventTarget {
      constructor(url, options) {
        super();
        if (!String(url).includes("webgpu-speech.worker")) return new Original(url, options);
        this.timers = new Set();
        this.addEventListener("message", (e) => this.onmessage?.(e));
      }
      postMessage(m) {
        if (m.type === "generate") window.__speechRequests.push(m);
        let timer = setTimeout(
          () => {
            this.timers.delete(timer);
            if (m.type === "load")
              this.dispatchEvent(new MessageEvent("message", { data: { type: "ready" } }));
            if (m.type === "generate")
              this.dispatchEvent(
                new MessageEvent("message", {
                  data: {
                    type: "audio",
                    id: m.id,
                    samples: new Float32Array(24000 * (window.__pcmDuration ?? 4)).buffer,
                    sampleRate: 24000,
                  },
                }),
              );
          },
          m.type === "load" ? 100 : 250,
        );
        this.timers.add(timer);
      }
      terminate() {
        for (const t of this.timers) clearTimeout(t);
        this.timers.clear();
      }
    };
  });
  const answer =
    "START OF FULL RESPONSE " +
    Array.from(
      { length: 3 },
      (_, i) =>
        `Paragraph ${i + 1}: This synthetic budget example describes available spending and the saved budget, with ` +
        "clear independent synthetic details about the planned categories, monthly goals and future reserves, ".repeat(
          5,
        ) +
        `and enough reserves for the next pay period${i === 2 ? ", END OF FULL RESPONSE" : ""}.`,
    ).join("\n\n");
  let release;
  const gate = new Promise((r) => (release = r));
  await h.page.route("**/api/assistant/chat", async (route) => {
    if (route.request().method() === "DELETE") return route.fulfill({ status: 204 });
    await gate;
    await route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body:
        [
          { type: "conversation", conversationId: "1" },
          ...(process.env.YACHT_TEST_REPAIR_PREFIX === "1"
            ? [
                { type: "text-delta", text: "full monthly cost to the plan." },
                { type: "text-replace", text: answer },
              ]
            : [{ type: "text-delta", text: answer }]),
          { type: "done" },
        ]
          .map((x) => JSON.stringify(x))
          .join("\n") + "\n",
    });
  });
  await h.visit("/plan");
  await h.page.getByRole("heading", { name: "Plan", exact: true }).waitFor();
  await h.page.getByRole("button", { name: "Let Patch out", exact: true }).click();
  await h.page.getByRole("button", { name: "Talk to Patch", exact: true }).click();
  const input = h.page.getByRole("textbox", { name: "Ask Patch", exact: true });
  await input.fill("Please explain this synthetic budget example in detail.");
  const focus = await input.evaluate((el) => ({
    inner: getComputedStyle(el).outlineStyle,
    outer: getComputedStyle(el.closest(".assistant-composer")).outlineStyle,
  }));
  assert.equal(focus.inner, "none");
  assert.notEqual(focus.outer, "none");
  await h.page.getByRole("button", { name: "Send", exact: true }).click();
  const response = h.page.locator('.assistant-message[data-role="assistant"]').last();
  await response.getByText("Thinking…", { exact: true }).waitFor();
  assert.equal(await response.locator(".assistant-thinking .assistant-reply-spinner").count(), 1);
  assert.equal(await response.locator(".assistant-reply-actions").count(), 0);
  assert.equal(
    await response.locator(".assistant-thinking").evaluate((el) => getComputedStyle(el).display),
    "flex",
  );
  await h.page.waitForFunction(
    () => document.querySelector(".patch-floating-model")?.dataset.speechPhase === "waiting",
  );
  release();
  await response.getByText("END OF FULL RESPONSE.", { exact: false }).waitFor();
  const body = response.locator(".assistant-reply-body");
  const content = await body.innerText();
  assert(content.startsWith("START OF FULL RESPONSE"));
  assert(content.endsWith("END OF FULL RESPONSE."));
  assert.equal(await body.evaluate((el) => el.scrollTop), 0);
  await response.getByRole("button", { name: "Show full response", exact: true }).waitFor();
  await response.getByRole("button", { name: "Pause speech", exact: true }).click();
  await response.getByRole("button", { name: "Resume speech", exact: true }).waitFor();
  const before = await h.page.evaluate(() => ({
    time: window.__audioContexts[0].currentTime,
    starts: window.__sourceStarts,
  }));
  await new Promise((r) => setTimeout(r, 400));
  const paused = await h.page.evaluate(() => ({
    time: window.__audioContexts[0].currentTime,
    starts: window.__sourceStarts,
  }));
  assert(Math.abs(before.time - paused.time) < 0.1);
  assert.equal(before.starts, paused.starts);
  await response.getByRole("button", { name: "Resume speech", exact: true }).click();
  await response.getByRole("button", { name: "Pause speech", exact: true }).waitFor();
  assert.equal(await h.page.evaluate(() => window.__sourceStarts), before.starts);
  await response.getByRole("button", { name: "Show full response", exact: true }).click();
  assert.equal(await body.getAttribute("data-expanded"), "true");
  await response.getByRole("button", { name: "Collapse full response", exact: true }).click();
  await h.page.getByRole("button", { name: "Stop", exact: true }).click();
  await response.getByRole("button", { name: "Play response", exact: true }).waitFor();
  const n = await h.page.evaluate(() => {
    window.__pcmDuration = 0.08;
    return window.__speechRequests.length;
  });
  await response.getByRole("button", { name: "Play response", exact: true }).click();
  await response.getByRole("button", { name: "Pause speech", exact: true }).waitFor();
  await h.page.waitForFunction(
    (n) => window.__speechRequests.slice(n).some((x) => x.text?.includes("END OF FULL RESPONSE")),
    n,
  );
  assert((await h.page.evaluate(() => window.__speechRequests.length)) > n);
  await response.getByRole("button", { name: "Play response", exact: true }).waitFor();
  await input.focus();
  await h.page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  console.log(
    await h.page.locator(".assistant-transcript").evaluate((el) => ({
      height: el.clientHeight,
      scrollHeight: el.scrollHeight,
      top: el.scrollTop,
      text: el.textContent?.length,
    })),
  );
  await h.page.screenshot({ path: "/tmp/patch-chat-polish-proof.png" });
  h.assertNoErrors();
  console.log(
    "PASS composer focus, same-bubble thinking, full reply retained, top anchored, expand/collapse, audio pause/resume source identity, replay. Synthetic silent PCM only.",
  );
} finally {
  await h.close();
}
