import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

function worker() {
  const handlers = new Map<string, (event: any) => void>();
  const shown: { title: string; options: any }[] = [];
  const opened: string[] = [];
  const windows: any[] = [];
  let activations = 0;
  const noop = () => {};
  runInNewContext(readFileSync(new URL("../pwa-service-worker.mjs", import.meta.url), "utf8"), {
    URL,
    importScripts: noop,
    workbox: {
      setConfig: noop,
      strategies: { NetworkOnly: class {} },
      routing: { NavigationRoute: class {}, registerRoute: noop, setCatchHandler: noop },
      precaching: { precacheAndRoute: noop, matchPrecache: noop, addPlugins: noop },
    },
    self: {
      skipWaiting: async () => {
        activations++;
      },
      location: { origin: "https://app.test" },
      addEventListener: (name: string, callback: (event: any) => void) =>
        handlers.set(name, callback),
      registration: {
        showNotification: async (title: string, options: any) => {
          shown.push({ title, options });
        },
      },
      clients: {
        matchAll: async () => windows,
        openWindow: async (url: string) => {
          opened.push(url);
        },
      },
    },
  });
  async function dispatch(name: string, event: Record<string, unknown>) {
    let work: Promise<unknown> | undefined;
    handlers.get(name)!({
      ...event,
      waitUntil: (promise: Promise<unknown>) => {
        work = promise;
      },
    });
    await work;
  }
  return { shown, opened, windows, dispatch, activations: () => activations };
}

test("push displays bounded visible hints and sends unsafe destinations to authenticated reviews", async () => {
  const w = worker();
  await w.dispatch("push", {
    data: {
      json: () => ({
        version: 1,
        notificationId: "paycheck:1",
        title: "Review ready",
        body: "Your paycheck review is ready.",
        path: "/paycheck-reviews?source=synthetic",
      }),
    },
  });
  assert.equal(w.shown[0].title, "Review ready");
  assert.equal(w.shown[0].options.tag, "yacht-club:paycheck:1");
  assert.equal(w.shown[0].options.data.path, "/paycheck-reviews?source=synthetic");
  for (const path of [
    "https://evil.test",
    "//evil.test",
    "/api/ledger",
    "/\\evil.test",
    "/paycheck-reviews/../api/ledger",
  ]) {
    await w.dispatch("push", {
      data: { json: () => ({ version: 1, notificationId: "safe", title: "Review", path }) },
    });
    assert.equal(w.shown.at(-1)?.options.data.path, "/paycheck-reviews");
  }
  await w.dispatch("push", {
    data: {
      json: () => {
        throw new Error("invalid payload");
      },
    },
  });
  assert.equal(w.shown.at(-1)?.title, "Yacht Club");
  assert.equal(w.shown.at(-1)?.options.body, "Open Yacht Club to review your updates.");
});

test("notification activation only navigates, while dismiss actions do nothing", async () => {
  const w = worker();
  let closed = 0;
  const notification = {
    close: () => {
      closed++;
    },
    data: { path: "/investments?review=synthetic" },
  };
  await w.dispatch("notificationclick", { notification, action: "dismiss" });
  assert.equal(w.opened.length, 0);
  await w.dispatch("notificationclick", { notification, action: "open" });
  assert.equal(w.opened[0], "https://app.test/investments?review=synthetic");
  let focused = false;
  w.windows.push({
    url: "https://app.test/plan",
    navigate: async (url: string) => {
      assert.equal(url, "https://app.test/investments?review=synthetic");
      return {
        focus: async () => {
          focused = true;
        },
      };
    },
  });
  await w.dispatch("notificationclick", { notification, action: "" });
  assert.equal(focused, true);
  assert.equal(w.opened.length, 1);
  assert.equal(closed, 3);
});

test("worker activates only an exact same-origin window update message", async () => {
  const w = worker();
  const data = { type: "yacht-club:pwa-activate", version: 1 };
  const source = { url: "https://app.test/setup", type: "window" };
  for (const event of [
    { data, source: { ...source, url: "https://evil.test/" } },
    { data: { type: data.type }, source },
    { data: { ...data, extra: true }, source },
    { data, source: { ...source, url: "not a URL" } },
    { data, source: { ...source, type: "worker" } },
    { data, source: null },
  ])
    await w.dispatch("message", event);
  assert.equal(w.activations(), 0);
  await w.dispatch("message", { data, source });
  assert.equal(w.activations(), 1);
});

test("month-end notification opens the selected review month", async () => {
  const w = worker();
  await w.dispatch("push", {
    data: {
      json: () => ({
        version: 1,
        notificationId: "month-end-review:synthetic",
        title: "Month-end review ready",
        body: "Review your completed month.",
        path: "/month-end-reviews?month=2026-09",
      }),
    },
  });
  assert.equal(w.shown[0].options.data.path, "/month-end-reviews?month=2026-09");
  await w.dispatch("notificationclick", {
    notification: { close() {}, data: w.shown[0].options.data },
    action: "open",
  });
  assert.equal(w.opened[0], "https://app.test/month-end-reviews?month=2026-09");
});

test("a failed navigation in a stale window falls back to opening the review", async () => {
  const w = worker();
  w.windows.push({
    url: "https://app.test/plan",
    navigate: async () => {
      throw new Error("synthetic closing window");
    },
  });
  await w.dispatch("notificationclick", {
    notification: { close() {}, data: { path: "/plan-requests?proposal=synthetic" } },
    action: "open",
  });
  assert.deepEqual(w.opened, ["https://app.test/plan-requests?proposal=synthetic"]);
});
