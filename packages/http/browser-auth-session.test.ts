import test from "node:test";
import assert from "node:assert/strict";
import {
  createBrowserSessionCheck,
  needsSessionCheck,
  resumeDestination,
  signInDestination,
} from "./browser-auth-session.ts";
const origin = "https://yacht.test";
test("resume destinations preserve local routes and reject external or authentication loops", () => {
  assert.equal(
    resumeDestination("/accounts?view=recent#connections", origin),
    "/accounts?view=recent#connections",
  );
  for (const value of [
    null,
    "https://evil.test",
    "//evil.test",
    "/\\evil.test",
    "/sign-in?returnTo=/plan",
    "/__local/auth",
    "/api/session",
  ])
    assert.equal(resumeDestination(value, origin), "/plan");
  const route = signInDestination({
    origin,
    pathname: "/budget",
    search: "?period=next",
    hash: "#goals",
  });
  assert.equal(new URL(route, origin).searchParams.get("returnTo"), "/budget?period=next#goals");
});
test("API authentication candidates require confirmation of household session expiry", async () => {
  assert.equal(
    needsSessionCheck("/api/provider", new Response(null, { status: 401 }), origin),
    true,
  );
  assert.equal(
    needsSessionCheck(
      "https://provider.test/api/models",
      new Response(null, { status: 401 }),
      origin,
    ),
    false,
  );
  assert.equal(
    needsSessionCheck("/api/session", new Response(null, { status: 401 }), origin),
    false,
  );
  assert.equal(needsSessionCheck("/api/plan", Response.json({}, { status: 403 }), origin), false);
  let redirects = 0;
  let status = 200;
  const boundary = createBrowserSessionCheck({
    eligible: () => true,
    fetchSession: async () => Response.json({}, { status }),
    redirect: () => redirects++,
  });
  await boundary.check();
  assert.equal(
    redirects,
    0,
    "a provider 401 with an active household session must not sign the user out",
  );
  status = 401;
  await boundary.check();
  await boundary.check();
  assert.equal(redirects, 1);
});
test("offline, permission denial and server failures do not become sign-in loops", async () => {
  for (const status of [403, 500, 503]) {
    const boundary = createBrowserSessionCheck({
      eligible: () => true,
      fetchSession: async () => Response.json({}, { status }),
      redirect: () => assert.fail("unexpected redirect"),
    });
    await boundary.check();
  }
  const offline = createBrowserSessionCheck({
    eligible: () => true,
    fetchSession: async () => {
      throw new Error("offline");
    },
    redirect: () => assert.fail("unexpected redirect"),
  });
  await offline.check();
});
test("Access HTML login responses resume sign-in instead of becoming a JSON error", async () => {
  let redirected = false;
  const boundary = createBrowserSessionCheck({
    eligible: () => true,
    fetchSession: async () => new Response("login", { headers: { "content-type": "text/html" } }),
    redirect: () => {
      redirected = true;
    },
  });
  await boundary.check();
  assert.equal(redirected, true);
});
test("concurrent failures share a check; unmount or navigation prevents stale redirects", async () => {
  let finish: (response: Response) => void = () => {};
  let reads = 0;
  let eligible = true;
  const boundary = createBrowserSessionCheck({
    eligible: () => eligible,
    fetchSession: () => {
      reads++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    },
    redirect: () => assert.fail("stale redirect"),
  });
  const first = boundary.check();
  const second = boundary.check();
  assert.equal(reads, 1);
  eligible = false;
  finish(new Response(null, { status: 401 }));
  await Promise.all([first, second]);
  boundary.dispose();
  await boundary.check();
  assert.equal(reads, 1);
});
