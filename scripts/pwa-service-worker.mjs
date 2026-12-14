/* Workbox's classic runtime is copied beside this worker by build-pwa.mjs.
 * injectManifest intentionally injects the manifest but does not bundle it. */
importScripts("/workbox-v7.3.0/workbox-sw.js");
workbox.setConfig({ modulePathPrefix: "/workbox-v7.3.0/" });

const { NetworkOnly } = workbox.strategies;
const { NavigationRoute, registerRoute, setCatchHandler } = workbox.routing;
const { precacheAndRoute, matchPrecache, addPlugins } = workbox.precaching;

// The injected manifest is deliberately limited by scripts/build-pwa.mjs. No
// model, API, RSC, financial, or authenticated response enters this cache.
// Keep this check here as a second boundary: a future manifest change must not
// turn precaching into a cross-origin or redirected-response cache.
addPlugins([
  {
    cacheWillUpdate: async ({ request, response }) => {
      const url = new URL(request.url);
      const isPublicStaticPath =
        url.pathname === "/manifest.webmanifest" ||
        url.pathname === "/offline.html" ||
        /^\/offline-runtime\/offline-app\.(?:js|css)$/.test(url.pathname) ||
        url.pathname === "/favicon.svg" ||
        url.pathname.startsWith("/icons/") ||
        url.pathname.startsWith("/fonts/");
      return url.origin === self.location.origin &&
        isPublicStaticPath &&
        response.ok &&
        !response.redirected
        ? response
        : null;
    },
  },
]);
precacheAndRoute(self.__WB_MANIFEST);

registerRoute(
  new NavigationRoute(new NetworkOnly(), {
    denylist: [/^\/api(?:\/|$)/],
  }),
);

setCatchHandler(async ({ request }) => {
  const url = new URL(request.url);
  const isRsc = request.headers.has("RSC") || request.headers.has("Next-Router-State-Tree");
  if (request.mode === "navigate" && !isRsc && !url.pathname.startsWith("/api/")) {
    return (await matchPrecache("/offline.html")) ?? Response.error();
  }
  return Response.error();
});

// Keep an installed app on its current worker until the page explicitly opts
// into an update. This avoids interrupting an active financial workflow.

// This is the only activation path. A page must send the exact versioned
// message, and the source must be a same-origin window client. In particular,
// do not let an arbitrary cross-origin message trigger a worker takeover.
const PWA_ACTIVATE_MESSAGE = "yacht-club:pwa-activate";
function isTrustedPwaActivationMessage(event) {
  const source = event.source;
  if (!source || source.type !== "window" || typeof source.url !== "string") return false;
  try {
    if (new URL(source.url).origin !== self.location.origin) return false;
  } catch {
    return false;
  }
  const data = event.data;
  return (
    data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    data.type === PWA_ACTIVATE_MESSAGE &&
    data.version === 1 &&
    Object.keys(data).length === 2
  );
}

self.addEventListener("message", (event) => {
  if (!isTrustedPwaActivationMessage(event)) return;
  event.waitUntil(self.skipWaiting());
});

// Push is a visible delivery hint. Opening it still goes through the app's
// normal identity and household checks; no action here can change finances.
const pushRoutes = new Set([
  "/paycheck-reviews",
  "/month-end-reviews",
  "/plan-requests",
  "/plan",
  "/investments",
  "/accounts",
]);
function notificationPath(value) {
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    !value.startsWith("/") ||
    value.startsWith("//")
  )
    return "/paycheck-reviews";
  try {
    const url = new URL(value, self.location.origin);
    return url.origin === self.location.origin && pushRoutes.has(url.pathname)
      ? `${url.pathname}${url.search}${url.hash}`
      : "/paycheck-reviews";
  } catch {
    return "/paycheck-reviews";
  }
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    /* A malformed hint still displays a safe notification. */
  }
  const valid =
    payload?.version === 1 &&
    typeof payload.notificationId === "string" &&
    payload.notificationId.length > 0 &&
    payload.notificationId.length <= 128;
  const title =
    valid &&
    typeof payload.title === "string" &&
    payload.title.length > 0 &&
    payload.title.length <= 120
      ? payload.title
      : "Yacht Club";
  const body =
    valid && typeof payload.body === "string" && payload.body.length <= 500
      ? payload.body
      : "Open Yacht Club to review your updates.";
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      ...(valid ? { tag: `yacht-club:${payload.notificationId}` } : {}),
      data: { path: valid ? notificationPath(payload.path) : "/paycheck-reviews" },
      actions: [{ action: "open", title: "Review" }],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  if (event.action && event.action !== "open") return;
  const target = new URL(notificationPath(event.notification.data?.path), self.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const current = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (current) {
        try {
          const navigated = await current.navigate(target.href);
          if (navigated) {
            await navigated.focus();
            return;
          }
        } catch {
          // A stale or closing window should not swallow the user's review action.
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
