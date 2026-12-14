import assert from "node:assert/strict";
import { openHarness, setAccessCookie } from "./browser-harness.mjs";

const h = await openHarness({ gpu: false });
h.page.setDefaultTimeout(20_000);
try {
  if (process.env.YACHT_PWA_SHELL_ONLY === "1") {
    const production = process.env.YACHT_PWA_PRODUCTION === "1";
    await h.page.addInitScript(() => {
      window.__pwaShellEvents = [];
      window.addEventListener("yacht-club:pwa-update", (event) => {
        window.__pwaShellEvents.push(event.detail);
      });
    });
    const response = await h.page.goto(new URL("/plan", h.url).href);
    const publicAssets = await h.page.evaluate(async () => {
      const [manifest, offline] = await Promise.all([
        fetch("/manifest.webmanifest", { cache: "no-store" }),
        fetch("/offline.html", { cache: "no-store" }),
      ]);
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        manifest: manifest.status,
        offline: offline.status,
        serviceWorker: registration?.active?.state ?? null,
        cacheEntries: (
          await Promise.all(
            (await caches.keys()).map(async (key) =>
              (await (await caches.open(key)).keys()).map((request) => request.url),
            ),
          )
        ).flat(),
      };
    });
    console.log(
      `pwa-shell:document=${response?.status() ?? "unknown"} manifest=${publicAssets.manifest} offline=${publicAssets.offline} serviceWorker=${publicAssets.serviceWorker ?? "none"}`,
    );
    assert.equal(publicAssets.manifest, 200);
    assert.equal(publicAssets.offline, 200);
    if (production) {
      try {
        await h.page.waitForFunction(
          () => window.__pwaShellEvents?.includes("registered"),
          undefined,
          { timeout: 60_000 },
        );
      } catch (error) {
        const probe = await h.page.evaluate(async () => {
          try {
            const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
            return { state: registration.active?.state ?? null, events: window.__pwaShellEvents };
          } catch (reason) {
            return {
              error: String(reason instanceof Error ? reason.message : reason),
              events: window.__pwaShellEvents,
            };
          }
        });
        throw new Error(
          `Production PWA registration event timed out: ${JSON.stringify(probe)}; ${error}`,
        );
      }
      await h.page.waitForFunction(
        async () =>
          (await navigator.serviceWorker.getRegistration())?.active?.state === "activated",
        undefined,
        { timeout: 60_000 },
      );
      await h.page.reload();
      await h.page.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      if (!(await h.page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
        await h.page.reload();
        await h.page.evaluate(async () => {
          await navigator.serviceWorker.ready;
        });
      }
      await h.page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), undefined, {
        timeout: 60_000,
      });
    }
    const registration = await h.page.evaluate(async () => ({
      serviceWorker: (await navigator.serviceWorker.getRegistration())?.active?.state ?? null,
      cacheEntries: (
        await Promise.all(
          (await caches.keys()).map(async (key) =>
            (await (await caches.open(key)).keys()).map((request) => request.url),
          ),
        )
      ).flat(),
    }));
    if (production) {
      assert.equal(registration.serviceWorker, "activated");
      const paths = registration.cacheEntries.map(entry => new URL(entry).pathname);
      assert.ok(paths.includes("/offline-runtime/offline-app.js"));
      assert.ok(paths.includes("/offline-runtime/offline-app.css"));
    }
    for (const entry of registration.cacheEntries) {
      const url = new URL(entry);
      assert.equal(url.origin, new URL(h.url).origin);
      assert.match(
        url.pathname,
        /^\/(?:offline\.html|manifest\.webmanifest|favicon\.svg|offline-runtime\/offline-app\.(?:js|css)|icons\/[^/]+\.(?:png|svg)|fonts\/[^/]+\.(?:woff2|txt))$/,
      );
    }
    if (registration.serviceWorker) {
      await h.page.context().setOffline(true);
      await h.page.goto(new URL("/plan", h.url).href);
      await h.page.getByRole("heading", { name: "Yacht Club is offline." }).waitFor();
      await h.page.getByRole("heading", { name: "Offline plan", exact: true }).waitFor();
      await h.page.getByText("No offline plan on this device", { exact: true }).waitFor();
      console.log("pwa-shell:offline-navigation=pass");
    } else if (production) {
      throw new Error("Production shell did not register a service worker.");
    } else {
      console.log("pwa-shell:offline-navigation=unverified-no-service-worker");
    }
    await h.close();
    process.exit(0);
  }
  const production = process.env.YACHT_PWA_PRODUCTION === "1";
  const checkpoint = (label) => console.log(`pwa-checkpoint:${label}`);
  checkpoint("auth");
  await setAccessCookie(h.page, h.url, process.env.YACHT_TEST_OWNER_COOKIE);
  const pushKey = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url");
  const syntheticPushDevices = new Map();
  await h.page.addInitScript(() => {
    const state = { subscription: null };
    const patchRegistration = (registration) => {
      if (!registration) return registration;
      const pushManager = {
        async getSubscription() {
          return state.subscription;
        },
        async subscribe(options) {
          state.subscription = {
            options: { applicationServerKey: options.applicationServerKey },
            async unsubscribe() {
              state.subscription = null;
              return true;
            },
            toJSON() {
              return {
                endpoint: "https://push.example.test/synthetic-device",
                keys: { p256dh: "synthetic-p256dh", auth: "synthetic-auth" },
              };
            },
          };
          return state.subscription;
        },
      };
      Object.defineProperty(registration, "pushManager", {
        configurable: true,
        value: pushManager,
      });
      return registration;
    };
    Object.defineProperty(window, "PushManager", { value: function PushManager() {} });
    Object.defineProperty(window, "Notification", {
      value: { permission: "default", requestPermission: async () => "granted" },
    });
    const serviceWorker = navigator.serviceWorker;
    const originalGetRegistration = serviceWorker.getRegistration.bind(serviceWorker);
    Object.defineProperty(serviceWorker, "getRegistration", {
      configurable: true,
      value: async (scope) => patchRegistration(await originalGetRegistration(scope)),
    });
    const ready = serviceWorker.ready;
    Object.defineProperty(serviceWorker, "ready", {
      configurable: true,
      get: () => ready.then(patchRegistration),
    });
  });
  await h.page.route("**/api/push/config", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ publicKey: pushKey }),
    });
  });
  await h.page.route("**/api/push", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ subscriptions: [...syntheticPushDevices.values()] }),
      });
      return;
    }
    const body = request.postDataJSON();
    if (request.method() === "POST" || request.method() === "PATCH") {
      const prior = syntheticPushDevices.get(body.deviceId);
      const next = {
        deviceId: body.deviceId,
        enabled: body.enabled ?? prior?.enabled ?? true,
        privacyMode: body.privacyMode ?? prior?.privacyMode ?? "minimal",
      };
      syntheticPushDevices.set(body.deviceId, next);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ subscription: next }),
      });
      return;
    }
    if (request.method() === "DELETE") {
      syntheticPushDevices.delete(body.deviceId);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    await route.fulfill({ status: 405, body: "method not allowed" });
  });
  checkpoint("visit-plan");
  await h.visit("/plan");
  checkpoint("plan-ready");
  await h.page.getByText("Remaining after commitments", { exact: true }).waitFor();
  await h.page.waitForFunction(
    async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return registration?.active?.state === "activated";
    },
    undefined,
    { timeout: 20000 },
  );
  checkpoint("worker-activated");
  await h.page.reload();
  await h.page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
  checkpoint("worker-controlled");
  await h.page.getByText("Remaining after commitments", { exact: true }).waitFor();
  await h.page.getByText("View data", { exact: true }).click();
  await h.page.getByRole("table").waitFor();
  checkpoint("offline-cache-ready");
  h.assertNoErrors();
  const online = await h.page.evaluate(async () => {
    const session = await fetch("/api/session", { cache: "no-store" });
    const workshop = await fetch("/workshop");
    const cacheEntries = (
      await Promise.all(
        (await caches.keys()).map(async (key) =>
          (await (await caches.open(key)).keys()).map((request) => request.url),
        ),
      )
    ).flat();
    return { session: session.status, workshop: workshop.status, cacheEntries };
  });
  assert.equal(online.session, 200);
  assert.equal(online.workshop, production ? 404 : 200);
  assert.ok(online.cacheEntries.length > 0);
  for (const entry of online.cacheEntries) {
    const url = new URL(entry);
    assert.equal(url.origin, new URL(h.url).origin);
    assert.match(
      url.pathname,
      /^\/(?:offline\.html|manifest\.webmanifest|favicon\.svg|offline-runtime\/offline-app\.(?:js|css)|icons\/[^/]+\.(?:png|svg)|fonts\/[^/]+\.(?:woff2|txt))$/,
    );
  }
  assert.ok(h.errors.length <= (production ? 1 : 0), "Only the requested workshop 404 is expected");
  // Expected 404 for the development-only workshop is not a product error.
  assert.deepEqual(
    h.errors.filter((error) => !error.includes("404")),
    [],
  );
  checkpoint("visit-setup");
  await h.visit("/setup");
  await h.page.getByRole("heading", { name: "Review reminders" }).waitFor();
  checkpoint("push-controls-ready");
  await h.page.getByRole("button", { name: "Enable on this device" }).click();
  await h.page.getByText("Push is enabled", { exact: true }).waitFor();
  checkpoint("push-enabled");
  await h.page.getByLabel("Notification detail").selectOption("full");
  await h.page.getByLabel("Delivery").selectOption("disabled");
  await h.page.getByRole("button", { name: "Enable on this device" }).waitFor();
  await h.page.getByLabel("Delivery").selectOption("enabled");
  await h.page.getByRole("button", { name: "Remove this device" }).click();
  await h.page.getByRole("button", { name: "Enable on this device" }).waitFor();
  checkpoint("push-removed");
  assert.equal(syntheticPushDevices.size, 0);
  await h.page.reload();
  await h.page.getByRole("heading", { name: "Review reminders" }).waitFor();
  await h.page.getByRole("button", { name: "Enable on this device" }).waitFor();
  checkpoint("push-reload-empty");
  await h.page.context().setOffline(true);
  const failures = await h.page.evaluate(async () => {
    const result = [];
    for (const [path, headers] of [
      ["/api/session", {}],
      ["/plan", { RSC: "1" }],
    ]) {
      try {
        await fetch(path, { headers, cache: "no-store" });
        result.push(false);
      } catch {
        result.push(true);
      }
    }
    return result;
  });
  assert.deepEqual(
    failures,
    [true, true],
    "API/RSC must not receive cached records or offline HTML",
  );
  await h.page.goto(new URL("/plan", h.url).href);
  await h.page.getByRole("heading", { name: "Yacht Club is offline." }).waitFor();
  assert.equal(await h.page.getByText("Remaining after commitments", { exact: true }).count(), 0);
  console.log(
    `PASS: production worker controls page; ${online.cacheEntries.length} public cache entries; workshop excluded; API/RSC fail offline; public offline document loads.`,
  );
} finally {
  await h.close();
}
