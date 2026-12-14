import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ensureBrowserPushSubscription,
  type PushBrowserApi,
  type PushRegistration,
} from "./push-device-browser.ts";

const keyBytes = Uint8Array.from({ length: 65 }, (_, index) => (index === 0 ? 4 : 1));
const key = Buffer.from(keyBytes).toString("base64url");

test("push subscription waits for the active worker and reuses an existing subscription", async () => {
  const calls: string[] = [];
  const existing = {
    options: { applicationServerKey: keyBytes.buffer },
    async unsubscribe() {
      throw new Error("must retain a matching subscription");
    },
    toJSON: () => ({ endpoint: "https://push.invalid/existing", keys: { p256dh: "p", auth: "a" } }),
  };
  const registration: PushRegistration = {
    pushManager: {
      async getSubscription() {
        calls.push("get-subscription");
        return existing;
      },
      async subscribe() {
        throw new Error("must not subscribe when the browser already has one");
      },
    },
  };
  const browser: PushBrowserApi = {
    serviceWorker: {
      async getRegistration() {
        calls.push("get-registration");
        return registration;
      },
      async register() {
        throw new Error("must not register when a worker exists");
      },
      ready: Promise.resolve(registration),
    },
  };
  assert.deepEqual(await ensureBrowserPushSubscription(browser, key), {
    endpoint: "https://push.invalid/existing",
    p256dh: "p",
    auth: "a",
  });
  assert.deepEqual(calls, ["get-registration", "get-subscription"]);
});

test("missing browser subscription registers once and produces stable payload fields", async () => {
  const calls: string[] = [];
  let registration: PushRegistration;
  registration = {
    pushManager: {
      async getSubscription() {
        calls.push("get-subscription");
        return null;
      },
      async subscribe(options) {
        calls.push(`subscribe:${options.userVisibleOnly}`);
        assert.ok(options.applicationServerKey.byteLength > 0);
        return {
          options: { applicationServerKey: keyBytes.buffer },
          async unsubscribe() {
            return true;
          },
          toJSON: () => ({
            endpoint: "https://push.invalid/new",
            keys: { p256dh: "p", auth: "a" },
          }),
        };
      },
    },
  };
  const browser: PushBrowserApi = {
    serviceWorker: {
      async getRegistration() {
        calls.push("get-registration");
        return undefined;
      },
      async register() {
        calls.push("register:/sw.js");
        return registration;
      },
      ready: Promise.resolve(registration),
    },
  };
  assert.deepEqual(await ensureBrowserPushSubscription(browser, key), {
    endpoint: "https://push.invalid/new",
    p256dh: "p",
    auth: "a",
  });
  assert.deepEqual(calls, [
    "get-registration",
    "register:/sw.js",
    "get-subscription",
    "subscribe:true",
  ]);
});

test("enabling after server key rotation replaces the old browser subscription", async () => {
  const calls: string[] = [];
  const replacement = {
    options: { applicationServerKey: keyBytes.buffer },
    async unsubscribe() {
      return true;
    },
    toJSON: () => ({
      endpoint: "https://push.invalid/rotated",
      keys: { p256dh: "new", auth: "new" },
    }),
  };
  const registration: PushRegistration = {
    pushManager: {
      async getSubscription() {
        return {
          ...replacement,
          options: { applicationServerKey: new Uint8Array(65).buffer },
          async unsubscribe() {
            calls.push("unsubscribe");
            return true;
          },
        };
      },
      async subscribe() {
        calls.push("subscribe");
        return replacement;
      },
    },
  };
  const browser: PushBrowserApi = {
    serviceWorker: {
      async getRegistration() {
        return registration;
      },
      async register() {
        throw new Error("already registered");
      },
      ready: Promise.resolve(registration),
    },
  };
  assert.equal(
    (await ensureBrowserPushSubscription(browser, key)).endpoint,
    "https://push.invalid/rotated",
  );
  assert.deepEqual(calls, ["unsubscribe", "subscribe"]);
});

test("invalid server keys fail before touching browser subscriptions", async () => {
  const browser: PushBrowserApi = {
    serviceWorker: {
      async getRegistration() {
        throw new Error("must not touch registration");
      },
      async register() {
        throw new Error("must not touch registration");
      },
      ready: new Promise(() => {}),
    },
  };
  await assert.rejects(
    ensureBrowserPushSubscription(browser, "AQIDBA"),
    /server push key is invalid/,
  );
});
